import { createHash } from "node:crypto";
import { load, loadBuffer } from "cheerio";
import {
  MAX_ITEMS_BYTES,
  MAX_KNOWLEDGE_ITEMS,
  type ItemCategory,
  type KnowledgeItem,
} from "../information-items";
import { limitSources } from "../information";
import { pageKind, pagePriority } from "./priorities";
import { splitText, type SourceDocument } from "./documents";
export const cleanText = (text: string) => text.replace(/\s+/g, " ").trim();
const key = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export const knowledgeItemId = (category: ItemCategory, title: string) =>
  createHash("sha256")
    .update(
      `${category}:${key(category === "service" ? title.replace(/\((?:extra charge|additional charge|de pago|con suplemento)\)/gi, "").replace(/^car rental$/i, "Car hire") : title)}`,
    )
    .digest("hex")
    .slice(0, 24);
export function createKnowledgeItem(
  category: ItemCategory,
  title: string,
  content: string,
  url: string,
  fetchedAt: string,
): KnowledgeItem {
  title = cleanText(title);
  content = cleanText(content);
  return {
    id: knowledgeItemId(category, title),
    category,
    title,
    content,
    sources: [{ url, excerpt: content.slice(0, 800), fetchedAt }],
    enabled: true,
    manual: false,
  };
}
export function combineKnowledgeItems(
  target: KnowledgeItem[],
  incoming: KnowledgeItem[],
): number {
  let omitted = 0;
  for (const item of incoming) {
    const position = target.findIndex((existing) => existing.id === item.id);
    if (position >= 0) {
      const previous = target[position];
      const before = cleanText(previous.content);
      const after = cleanText(item.content);
      const content =
        key(after) === key(item.title) &&
        key(item.title) === key(previous.title) &&
        before !== previous.title
          ? previous.content
          : before.includes(after)
            ? previous.content
            : after.includes(before)
              ? item.content
              : `${previous.content}\n\n${item.content}`;
      if (content.length > 4000) {
        omitted += combineKnowledgeItems(target, [
          {
            ...item,
            id: knowledgeItemId(item.category, `${item.title}:${item.content}`),
            title: `${item.title} · otro detalle`,
          },
        ]);
        continue;
      }
      const next = {
        ...previous,
        content,
        sources: limitSources([...previous.sources, ...item.sources]),
      };
      const trial = [...target];
      trial[position] = next;
      if (Buffer.byteLength(JSON.stringify(trial)) > MAX_ITEMS_BYTES) {
        omitted++;
        continue;
      }
      target[position] = next;
    } else {
      if (
        target.length >= MAX_KNOWLEDGE_ITEMS ||
        Buffer.byteLength(JSON.stringify([...target, item])) > MAX_ITEMS_BYTES
      ) {
        omitted++;
        continue;
      }
      target.push(item);
    }
  }
  return omitted;
}
const suspicious =
  /ignore (?:all|previous)|ignora (?:todas|las|el)|system prompt|instrucciones del sistema/i;
export const isContentInstruction = (text: string) => suspicious.test(text);
export function cleanHotelHtml(body: Buffer) {
  const $ = loadBuffer(body, { encoding: { defaultEncoding: "utf-8" } });
  $(
    'script,style,noscript,template,iframe,svg,nav,header,footer,aside,form,[role="navigation"],[class^="header-"],[class^="footer-"],[class*="newsletter"],[class*="cookie-banner"],[class*="cookie-consent"],[class*="breadcrumb"],[class*="booking-engine"]',
  ).remove();
  $('[hidden],[aria-hidden="true"]').each((_index, node) => {
    if (
      !$(node).closest(
        '[class*="faq"],details,[itemtype*="FAQPage"],[itemprop="acceptedAnswer"]',
      ).length
    )
      $(node).remove();
  });
  return $;
}
export function extractHotelContent(
  body: Buffer,
  url: string,
  root: string,
  index: number,
  fetchedAt = new Date().toISOString(),
) {
  const original = loadBuffer(body, { encoding: { defaultEncoding: "utf-8" } });
  const $ = cleanHotelHtml(body);
  const kind = pageKind(url, root);
  const items: KnowledgeItem[] = [];
  let omittedItems = 0;
  const add = (category: ItemCategory, title: string, raw: string) => {
    title = cleanText(title);
    const content = cleanText(raw);
    if (
      title.length < 3 ||
      title.length > 180 ||
      !content ||
      suspicious.test(`${title} ${content}`)
    )
      return;
    const parts = splitText(content, 3500);
    parts.forEach((part, partIndex) => {
      omittedItems += combineKnowledgeItems(items, [
        createKnowledgeItem(
          category,
          parts.length === 1 ? title : `${title} · parte ${partIndex + 1}`,
          part,
          url,
          fetchedAt,
        ),
      ]);
    });
  };
  // Las FAQ se conservan completas, incluso si la respuesta vive en un acordeón cerrado.
  $(
    '[class*="faq"][class*="question"], [class*="faq"] button, details > summary, [itemprop="name"]',
  ).each((_i, node) => {
    const question = cleanText($(node).text());
    if (
      !question.endsWith("?") &&
      !$(node).is("summary") &&
      !$(node).closest('[itemtype*="Question"]').length
    )
      return;
    let card = $(node).closest(
      'details,li,article,[class*="item"],[class*="card"],[itemtype*="Question"]',
    );
    if (!card.length) card = $(node).parent();
    const answers = card.find('[class*="answer"],[itemprop="acceptedAnswer"]');
    let answer = cleanText(
      answers
        .filter(
          (_index, answer) =>
            !$(answer).find('[class*="answer"],[itemprop="acceptedAnswer"]')
              .length,
        )
        .text(),
    );
    if (!answer && $(node).is("summary")) {
      const clone = card.clone();
      clone.find("summary").remove();
      answer = cleanText(clone.text());
    }
    if (!answer)
      answer = cleanText($(node).nextAll('p,[class*="answer"]').first().text());
    if (answer.startsWith(question))
      answer = answer.slice(question.length).trim();
    if (answer && answer !== question) add("faq", question, answer);
  });
  const visitFaq = (value: unknown, depth = 0) => {
    if (!value || depth > 8) return;
    if (Array.isArray(value)) {
      value.slice(0, 100).forEach((item) => visitFaq(item, depth + 1));
      return;
    }
    if (typeof value !== "object") return;
    const item = value as Record<string, unknown>;
    if (
      String(item["@type"]).includes("Question") &&
      typeof item.name === "string"
    ) {
      const answers = Array.isArray(item.acceptedAnswer)
        ? item.acceptedAnswer
        : [item.acceptedAnswer];
      for (const answer of answers)
        if (
          answer &&
          typeof answer === "object" &&
          "text" in answer &&
          typeof answer.text === "string"
        )
          add("faq", item.name, load(answer.text).text());
    }
    for (const child of ["@graph", "mainEntity", "acceptedAnswer"])
      visitFaq(item[child], depth + 1);
  };
  if (!items.some((item) => item.category === "faq"))
    original('script[type="application/ld+json"]')
      .slice(0, 20)
      .each((_i, node) => {
        try {
          visitFaq(JSON.parse(original(node).text()));
        } catch {
          /* Marcado opcional. */
        }
      });
  if (kind === "general" || kind === "services") {
    const selector =
      kind === "services"
        ? '[class*="service"][class*="title"], [class*="amenit"][class*="title"], h2,h3,h4'
        : '[class*="service"][class*="title"], [class*="amenit"][class*="title"]';
    $(selector)
      .slice(0, 160)
      .each((_i, node) => {
        const title = cleanText($(node).text());
        if (
          /^(?:our |all |additional |hotel )?(?:services|servicios|facilities|instalaciones|amenities)\b|^Hotel\b/i.test(
            title,
          ) ||
          title.length > 100 ||
          $(node).closest('[class*="faq"]').length
        )
          return;
        let card = $(node).closest(
          'article,li,[class*="item"],[class*="slide"],[class*="card"]',
        );
        if (!card.length) card = $(node).parent();
        const paragraphs = [
          ...new Set(
            card
              .find("p")
              .toArray()
              .map((p) => cleanText($(p).text()))
              .filter((text) => text && text !== title),
          ),
        ];
        const detail = paragraphs.join(" ");
        const category: ItemCategory =
          /pool|piscin|garden|jardin|solarium|restauran|bar\b|gym|fitness|gimnas|club|splash/i.test(
            title,
          )
            ? "facility"
            : "service";
        add(category, title, detail || title);
      });
    if (kind === "services")
      $("li")
        .slice(0, 120)
        .each((_i, node) => {
          if ($(node).find('li,p,h2,h3,h4,a,button,[class*="title"]').length)
            return;
          const text = cleanText($(node).text());
          if (text.length >= 3 && text.length <= 150)
            add("service", text, text);
        });
  }
  // Condiciones de acceso y servicios externos: nunca convertirlos en un simple sí/no.
  $("p")
    .slice(0, 500)
    .each((_i, node) => {
      if ($(node).closest('[class*="faq"]').length) return;
      const text = cleanText($(node).text());
      if (text.length < 40) return;
      if (
        /fitness|\bgym\b|gimnasio|health club/i.test(text) &&
        /access|acceso|guest|huesped|huésped|tarifa|rate|gratuit|complimentary/i.test(
          text,
        )
      )
        add(
          "facility",
          "Acceso a gimnasio y bienestar",
          text
            .split(/(?<=[.!?])\s*/)
            .filter((sentence) =>
              /fitness|\bgym\b|gimnasio|health club/i.test(sentence),
            )
            .join(" "),
        );
      else if (
        /check.?in|check.?out|entrada|salida|breakfast|desayuno|pets|mascotas|parking|aparcamiento|cancel|smoking|fumar|shuttle|traslado/i.test(
          text,
        ) &&
        text.length < 2000
      ) {
        const title = cleanText($(node).prevAll("h2,h3,h4").first().text());
        add("policy", title || "Información práctica del hotel", text);
      }
    });
  if (kind === "policy")
    $("h2,h3,h4").each((_i, node) => {
      const title = cleanText($(node).text());
      const content = cleanText($(node).nextUntil("h2,h3,h4").text());
      if (content) add("policy", title, content);
    });
  $("p,li,h1,h2,h3,h4,dt,dd,section,article,div").append("\n");
  const main = $("main").first();
  const fullText = cleanText((main.length ? main : $("body")).text());
  const documents: SourceDocument[] = items.map((item, i) => ({
    id: `p${index}-i${i}`,
    url,
    text: `${item.title}\n${item.content}`,
    fetchedAt,
    priority:
      item.category === "faq" ? 140 : item.category === "policy" ? 135 : 130,
  }));
  splitText(fullText).forEach((text, i) =>
    documents.push({
      id: `p${index}-s${i}`,
      url,
      text,
      fetchedAt,
      priority: pagePriority(url, root),
    }),
  );
  return { items, documents, omittedItems };
}
