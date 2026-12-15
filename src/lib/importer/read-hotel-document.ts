import { load } from "cheerio";
import { fromBufferPromise } from "yauzl";
import { AppError } from "../contracts";
import { MAX_INPUT_CHARACTERS } from "./documents";

export const MAX_HOTEL_DOCUMENT_BYTES = 4 * 1024 * 1024;
const MAX_PDF_PAGES = 30;
const MAX_WORD_XML_BYTES = 2 * 1024 * 1024;

type TextPage = { page?: number; text: string };

async function pdfText(file: Buffer): Promise<TextPage[]> {
  if (file.subarray(0, 5).toString() !== "%PDF-") throw new Error("Firma PDF no válida.");
  const { getDocument, VerbosityLevel } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(file),
    verbosity: VerbosityLevel.ERRORS,
    stopAtErrors: true,
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    enableXfa: false,
  });
  const timer = setTimeout(() => { void task.destroy().catch(() => undefined); }, 12_000);
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PDF_PAGES)
      throw new AppError(413, `El PDF puede tener hasta ${MAX_PDF_PAGES} páginas.`);
    const pages: TextPage[] = [];
    let length = 0;
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const reader = page.streamTextContent().getReader();
      const parts: string[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const item of value.items) {
          if (!("str" in item)) continue;
          length += item.str.length + 1;
          if (length > MAX_INPUT_CHARACTERS)
            throw new AppError(413, "El documento tiene demasiado texto. Divídelo en archivos más pequeños.");
          parts.push(item.str, item.hasEOL ? "\n" : " ");
        }
      }
      page.cleanup();
      pages.push({ page: number, text: parts.join("") });
    }
    return pages;
  } finally {
    clearTimeout(timer);
    await task.destroy();
  }
}

async function wordText(file: Buffer): Promise<TextPage[]> {
  const zip = await fromBufferPromise(file, { validateEntrySizes: true });
  if (zip.entryCount > 3000) throw new AppError(413, "El documento Word contiene demasiados archivos internos.");
  for await (const entry of zip.eachEntry()) {
    if (entry.fileName !== "word/document.xml") continue;
    if (entry.uncompressedSize > MAX_WORD_XML_BYTES)
      throw new AppError(413, "El documento Word tiene demasiado contenido. Divídelo en archivos más pequeños.");
    const stream = await zip.openReadStreamPromise(entry);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > MAX_WORD_XML_BYTES) throw new AppError(413, "El documento Word tiene demasiado contenido.");
      chunks.push(chunk);
    }
    const $ = load(Buffer.concat(chunks).toString("utf8"), { xml: true });
    const body = $("w\\:document > w\\:body");
    if (!body.length) throw new Error("Estructura Word no válida.");
    const paragraph = (node: Parameters<typeof $>[0]) => $(node).find("w\\:t, w\\:tab, w\\:br")
      .toArray().map((part) => part.name === "w:t" ? $(part).text() : part.name === "w:br" ? "\n" : " ").join("");
    const lines: string[] = [];
    for (const node of body.find("w\\:p, w\\:tr").toArray()) {
      if (node.name === "w:tr") {
        const cells = $(node).children("w\\:tc").toArray().map((cell) =>
          $(cell).children("w\\:p").toArray().map(paragraph).join(" ").trim());
        lines.push(cells.filter(Boolean).join(": "));
      } else if (!$(node).closest("w\\:tr").length) {
        lines.push(paragraph(node));
      }
    }
    return [{ text: lines.join("\n") }];
  }
  throw new Error("Falta el documento de Word.");
}

export async function readHotelDocument(name: string, file: Buffer): Promise<TextPage[]> {
  if (!file.length) throw new AppError(400, "El archivo está vacío.");
  if (file.length > MAX_HOTEL_DOCUMENT_BYTES) throw new AppError(413, "El archivo puede pesar hasta 4 MB.");
  if (!/\.(?:pdf|docx)$/i.test(name)) throw new AppError(415, "Sube un archivo PDF o Word (.docx).");
  let pages: TextPage[];
  try {
    pages = await (/\.pdf$/i.test(name) ? pdfText(file) : wordText(file));
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(422, "No se ha podido leer el archivo. Comprueba su formato y que se abra sin contraseña.");
  }
  if (pages.reduce((total, { text }) => total + text.length, 0) > MAX_INPUT_CHARACTERS)
    throw new AppError(413, "El documento tiene demasiado texto. Divídelo en archivos más pequeños.");
  if (!pages.some(({ text }) => /[\p{L}\p{N}]/u.test(text)))
    throw new AppError(422, "El archivo no contiene texto legible. Sube un PDF con texto seleccionable o un Word.");
  return pages;
}
