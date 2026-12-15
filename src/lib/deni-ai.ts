import { z } from "zod";
import type { Answer, Hotel } from "./contracts";
import {
  fieldDefinitions,
  fieldIds,
  type PublishedInformation,
} from "./information";

export type ChatLocale = "es" | "en" | "auto";
type Reception = "email" | "in-person";
type Source = {
  id: string;
  label: string;
  text: string;
  citeServiceLabel?: true;
};
export type DeniModel = (input: {
  question: string;
  locale: ChatLocale;
  hotelName: string;
  sources: Source[];
}) => Promise<unknown>;

export const MAX_CHAT_CONTEXT = 32_000;
export const deniOutputSchema = z
  .object({
    status: z.enum(["answered", "unknown"]),
    locale: z.enum(["es", "en"]),
    answer: z.string().trim().max(1000),
    citations: z
      .array(
        z
          .object({ id: z.string(), quote: z.string().trim().min(2).max(1500) })
          .strict(),
      )
      .max(5),
  })
  .strict();

const restricted =
  /\b(?:contraseñas?|passwords?|passcodes?|claves? (?:de |del )?wi-?fi|c[oó]digos? de acceso|wifi (?:key|password))\b/i;

export function approvedForChat(
  hotel: Pick<Hotel, "id" | "ownerId">,
  snapshot: PublishedInformation | null,
) {
  return snapshot?.hotelId === hotel.id && snapshot.approvedBy === hotel.ownerId
    ? snapshot
    : null;
}

function localeForFallback(question: string, locale: ChatLocale): "es" | "en" {
  if (locale !== "auto") return locale;
  return /\b(what|when|where|how|can i|could i|do you|is (the|it|there)|are there|please|breakfast)\b/i.test(
    question,
  )
    ? "en"
    : "es";
}

export function chatFallback(
  snapshot: PublishedInformation | null,
  question: string,
  locale: ChatLocale,
  reception: Reception = "email",
): Answer {
  const email = snapshot?.values.receptionEmail;
  const english = localeForFallback(question, locale) === "en";
  const contact = reception === "in-person"
    ? (english ? "Stop by reception and we'll help you out." : "Puedes acercarte a recepción y te ayudamos.")
    : (english ? `Please contact reception${email ? ` at ${email}` : ""}.` : `Contacta con recepción${email ? ` en ${email}` : ""}.`);
  const opening = english
    ? "I don't have confirmed information about that."
    : reception === "in-person"
      ? "No tengo ese dato confirmado."
      : "No dispongo de información confirmada sobre eso.";
  const text = `${opening} ${contact}`;
  return { text, kind: "fallback", sourceId: null };
}

function terms(text: string) {
  const words =
    text
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .match(/[a-z0-9]{4,}/g) ?? [];
  return words.map((word) =>
    /^(?:alquil(?:ar|o|as|an|er(?:es)?)|rent(?:als?|ing)?|hir(?:e|ing))$/.test(
      word,
    )
      ? "alquiler"
      : word,
  );
}

export function approvedChatSources(
  snapshot: PublishedInformation,
  question: string,
): Source[] {
  const detailed = (snapshot.items ?? []).filter(
    (item) => item.enabled && !restricted.test(`${item.title} ${item.content}`),
  );
  const sources: Source[] = detailed.map((item) => ({
    id: `item:${item.id}`,
    label: item.title,
    text: item.content,
    ...(item.category === "service" || item.category === "facility"
      ? { citeServiceLabel: true }
      : {}),
  }));
  for (const id of fieldIds) {
    // La derivación incorpora el email desde el servidor. La ficha contiene títulos
    // de servicios antiguos que pueden perder condiciones de los elementos detallados.
    if (
      id === "name" ||
      id === "receptionEmail" ||
      id === "phone" ||
      (id === "services" &&
        detailed.some(({ category }) => category === "service")) ||
      (id === "facilities" &&
        detailed.some(({ category }) => category === "facility"))
    )
      continue;
    const text = snapshot.values[id];
    if (!text || restricted.test(text)) continue;
    const definition = fieldDefinitions[id];
    sources.push({
      id: `field:${id}`,
      label: definition.label,
      text:
        definition.type === "availability"
          ? text === "yes"
            ? "Sí"
            : "No"
          : text,
    });
  }
  const keywords = new Set(terms(question));
  const score = (words: string[]) =>
    new Set(words.filter((word) => keywords.has(word))).size;
  const ranked = sources
    .map((entry) => ({
      entry,
      score: 2 * score(terms(entry.label)) + score(terms(entry.text)),
    }))
    .sort((a, b) => b.score - a.score);
  let size = 0;
  return ranked.flatMap(({ entry }) => {
    const bytes = JSON.stringify(entry).length + 1;
    if (size + bytes > MAX_CHAT_CONTEXT) return [];
    size += bytes;
    return [entry];
  });
}

const normalizeQuote = (text: string) => text.replace(/\s+/g, " ").trim();
const numbers = (text: string) =>
  (text.match(/\d+(?:[.,:/]\d+)*/g) ?? []).map((value) =>
    value.replace(/,/g, ".").replace(/^0+(?=\d)/, ""),
  );

export async function answerWithDeniAI(
  hotel: Pick<Hotel, "id" | "ownerId">,
  published: PublishedInformation | null,
  question: string,
  locale: ChatLocale,
  model: DeniModel,
  reception: Reception = "email",
): Promise<Answer> {
  const approved = approvedForChat(hotel, published);
  const fallback = chatFallback(approved, question, locale, reception);
  if (!approved || restricted.test(question)) return fallback;
  const sources = approvedChatSources(approved, question);
  if (!sources.length) return fallback;
  try {
    const parsed = deniOutputSchema.safeParse(
      await model({
        question,
        locale,
        hotelName: approved.values.name,
        sources,
      }),
    );
    if (!parsed.success) return fallback;
    const { status, answer, citations } = parsed.data;
    const responseLocale = locale === "auto" ? parsed.data.locale : locale;
    const derivedFallback = chatFallback(approved, question, responseLocale, reception);
    if (
      status !== "answered" ||
      !answer ||
      !citations.length ||
      restricted.test(answer) ||
      (locale !== "auto" && parsed.data.locale !== locale)
    )
      return derivedFallback;
    const evidence = [];
    const citedNumbers = new Set<string>();
    for (const { id, quote } of citations) {
      const source = sources.find((entry) => entry.id === id);
      const excerpt = normalizeQuote(quote);
      if (!source) return derivedFallback;
      const sourceText = normalizeQuote(source.text);
      // En campos cortos como «Sí» u «07:30» se exige el valor entero.
      const fromText =
        excerpt.length < 12
          ? excerpt === sourceText
          : sourceText.includes(excerpt);
      const fromServiceLabel =
        source.citeServiceLabel && excerpt === normalizeQuote(source.label);
      if (!fromText && !fromServiceLabel) return derivedFallback;
      if (fromText)
        for (const number of numbers(excerpt)) citedNumbers.add(number);
      evidence.push({ label: source.label, excerpt });
    }
    if (numbers(answer).some((number) => !citedNumbers.has(number)))
      return derivedFallback;
    return {
      text: answer,
      kind: "grounded",
      sourceId: `information:${approved.version}:${citations[0].id}`,
      sources: evidence,
    };
  } catch {
    // Los errores pueden incluir fragmentos de la petición. La interfaz solo recibe la derivación.
    return fallback;
  }
}
