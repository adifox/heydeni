import { createHash } from "node:crypto";
import { normalizeGuestQuestion } from "../guest-questions";
import { limitSources, type Proposals } from "../information";
import { type ItemCategory, type KnowledgeItem } from "../information-items";
import { cleanText, createKnowledgeItem, isContentInstruction } from "./content";
import type { SourceDocument } from "./documents";
import { combineProposals, extractPage } from "./extract";

const privateDetail = /\b(?:password|passcode|contrase[ñn]a|clave (?:del? )?wi[ -]?fi|passport|pasaporte|guest list|lista de huéspedes)\b/i;
const serviceHeading = /\b(?:restaurantes?|restaurants?|buffet|bufé|bar|cafeter[ií]a|piscinas?|pools?|spa|sauna|gimnasio|gym|fitness|parking|aparcamiento|wifi|wi-fi|lavander[ií]a|laundry|traslados?|shuttle|bicicletas?|bicycles?|kids club|club infantil|consigna|luggage storage)\b/i;
const time = "(?:[01]?\\d|2[0-3]):[0-5]\\d";
const timedDetail = new RegExp(`^(?:(?:horario|hours|abre|abierto|open)[: ]+)?(?:(?:de|from) )?${time} *(?:a|hasta|to|[-–—]) *${time}\\.?$`, "i");
const hasHours = new RegExp(`\\b${time}\\b|\\b(?:horario|hours|24\\s*[/ -]?\\s*7|24 horas)\\b`, "i");
const inlineService = /^(?:(?:el|la|los|las|the)\s+)?(.{3,85}?)\s+((?:abre|cierra|opens?|closes?|requires? a reservation|requiere reserva)\b.*)$/i;
const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function headingKey(title: string) {
  const key = normalizeGuestQuestion(title);
  return /^(?:buffet restaurant|restaurant buffet|restaurante (?:bufe|buffet))$/.test(key) ? "restaurante bufe" : key;
}

export function documentSources(
  name: string, digest: string, pages: { page?: number; text: string }[], fetchedAt: string,
): SourceDocument[] {
  return pages.map(({ page, text }, index) => ({
    id: `d${index + 1}`,
    url: `urn:heydeni:document:${digest}:${index + 1}`,
    text: text.split(/\r?\n/).map(cleanText)
      .filter((line) => line && !privateDetail.test(line) && !isContentInstruction(line)).join("\n"),
    fetchedAt,
    document: page ? { name, page } : { name },
  })).filter(({ text }) => text);
}

export function extractDocumentProposals(pages: SourceDocument[], knownItems: KnowledgeItem[]) {
  const proposals: Proposals = {};
  const items: KnowledgeItem[] = [];
  const titles = new Map(knownItems.filter(({ enabled, category }) => enabled && (category === "service" || category === "facility"))
    .map((item) => [headingKey(item.title), item]));
  for (const page of pages) {
    const lines = page.text.split("\n");
    const html = lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("");
    const extracted = extractPage(Buffer.from(html), page.url, page.fetchedAt).proposals;
    for (const candidates of Object.values(extracted)) {
      for (const candidate of candidates) {
        candidate.sources = candidate.sources.map((source) => ({ ...source, document: page.document! }));
      }
    }
    combineProposals(proposals, extracted);
    function add(category: ItemCategory, title: string, detail: string, excerpt: string) {
      if (items.length >= 70 || detail.length < 3 || detail.length > 2000) return;
      const item = createKnowledgeItem(category, title, detail, page.url, page.fetchedAt);
      item.sources[0] = { url: page.url, excerpt: excerpt.slice(0, 800), fetchedAt: page.fetchedAt, document: page.document! };
      items.push(item);
    }
    for (const [index, line] of lines.entries()) {
      const faq = line.match(/^(¿?[^?]{7,175}\?)\s*(.*)$/);
      if (faq) {
        const answer = faq[2] || lines[index + 1] || "";
        if (!answer.includes("?") && (faq[2] || !/^.{3,70}:\s/.test(answer)))
          add("faq", faq[1], answer, `${faq[1]} ${answer}`);
        continue;
      }
      const labelled = line.match(/^([^:]{3,88}):(?:\s+(\S.*))?$/) ?? line.match(inlineService);
      const heading = labelled?.[1] ?? line;
      if (heading.length > 88) continue;
      const known = titles.get(headingKey(heading));
      if (!known && !serviceHeading.test(heading)) continue;
      const next = lines[index + 1] ?? "";
      const detail = labelled?.[2] || (
        !next.includes("?") && !titles.has(headingKey(next)) &&
        (!/^.{3,70}:\s/.test(next) || /^(?:horario|hours)\s*:/i.test(next)) ? next : ""
      );
      if (!detail) continue;
      // Un título conocido identifica el servicio incluso si la web lo clasificó de otra forma.
      if (known || (labelled && !/[.!?]/.test(heading)) || (heading.split(/\s+/).length <= 6 && !/[.!?]|\d:\d/.test(heading))) {
        const category = known?.category ?? (/\b(?:piscinas?|pools?|gimnasio|gym|spa)\b/i.test(heading) ? "facility" : "service");
        add(category, known?.title ?? heading, detail, labelled?.[2] ? line : `${line} ${detail}`);
      }
    }
  }
  return { proposals, items };
}

// Los datos de horarios y otras condiciones distintas del mismo servicio quedan juntos para revisión.
export function mergeDocumentItems(previous: KnowledgeItem[], incoming: KnowledgeItem[]) {
  const result = [...previous];
  let alternatives = 0;
  const sameTitle = (a: KnowledgeItem, b: KnowledgeItem) =>
    (a.category === b.category || [a.category, b.category].every((category) => category === "service" || category === "facility")) &&
    headingKey(a.title) === headingKey(b.title);
  for (const item of incoming) {
    const matches = result.filter((entry) => entry.id === item.id || sameTitle(entry, item));
    const detail = normalizeGuestQuestion(item.content);
    const same = matches.find((entry) => normalizeGuestQuestion(entry.content) === detail);
    if (same) {
      result[result.indexOf(same)] = { ...same, sources: limitSources([...item.sources, ...same.sources]) };
      continue;
    }
    const original = matches.find((entry) => !entry.alternativeTo);
    if (!original) {
      result.push(item);
      continue;
    }
    const originalDetail = normalizeGuestQuestion(original.content);
    if (!original.manual && original.enabled && detail.includes(originalDetail)) {
      result[result.indexOf(original)] = { ...original, content: item.content, sources: limitSources([...item.sources, ...original.sources]) };
      continue;
    }
    if (originalDetail.includes(detail)) {
      result[result.indexOf(original)] = { ...original, sources: limitSources([...item.sources, ...original.sources]) };
      continue;
    }
    if (!original.manual && original.enabled && original.category !== "faq" &&
        timedDetail.test(item.content) && !hasHours.test(original.content) &&
        original.content.length + item.content.length < 3980) {
      result[result.indexOf(original)] = {
        ...original,
        content: `${original.content}\n\nHorario: ${item.content}`,
        sources: limitSources([...item.sources, ...original.sources]),
      };
      continue;
    }
    const variant = createHash("sha256").update(`${original.id}\n${detail}`).digest("hex").slice(0, 24);
    result.push({ ...item, id: variant, category: original.category, enabled: false, alternativeTo: original.id });
    alternatives++;
  }
  return { items: result, alternatives };
}
