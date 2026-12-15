import type { Evidence } from "../information";

export type SourceDocument = {
  id: string;
  url: string;
  text: string;
  fetchedAt: string;
  priority?: number;
  document?: Evidence["document"];
};
export const MAX_INPUT_CHARACTERS = 64000;
export const MAX_SECTION_CHARACTERS = 5000;
export function splitText(
  text: string,
  max = MAX_SECTION_CHARACTERS,
): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const boundary = rest.lastIndexOf(" ", max);
    const end = boundary > max / 2 ? boundary : max;
    parts.push(rest.slice(0, end));
    rest = rest.slice(end).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}
export function selectDocuments(documents: SourceDocument[]) {
  let remaining = MAX_INPUT_CHARACTERS;
  let omittedCharacters = 0;
  const pages: SourceDocument[] = [];
  const seen = new Set<string>();
  for (const document of [...documents].sort(
    (a, b) => (b.priority ?? 0) - (a.priority ?? 0),
  )) {
    const parts = splitText(document.text);
    parts.forEach((text, index) => {
      if (seen.has(text)) return;
      seen.add(text);
      if (text.length > remaining || pages.length >= 100) {
        omittedCharacters += text.length;
        return;
      }
      pages.push({
        ...document,
        id: parts.length === 1 ? document.id : `${document.id}-${index}`,
        text,
      });
      remaining -= text.length;
    });
  }
  return { pages, omittedCharacters };
}
export const boundDocuments = (documents: SourceDocument[]) =>
  selectDocuments(documents).pages;
