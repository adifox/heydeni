import { describe, expect, it } from "vitest";
import { documentSources, extractDocumentProposals, mergeDocumentItems } from "../../src/lib/importer/document-proposals";
import { readHotelDocument } from "../../src/lib/importer/read-hotel-document";
import { extractFromSources } from "../../src/lib/importer/agent";
import { createKnowledgeItem } from "../../src/lib/importer/content";
import { emptyInformation, mergeImport, type Knowledge } from "../../src/lib/information";
import { guestServiceQuestions } from "../../src/lib/guest-questions";
import { pdfDocument, wordDocument } from "../fixtures/hotel-documents";

const date = "2026-12-08T15:00:00.000Z";
const web = "https://hotel.example.test";
const restaurant = createKnowledgeItem("service", "Restaurante Terra", "Junto al jardín.", web, date);

describe("importación de documentos", () => {
  it("extrae un horario de un PDF, guarda página y cita y resuelve la sugerencia", async () => {
    const pages = await readHotelDocument("bienvenida.pdf", pdfDocument(["Restaurante Terra: de 19:00 a 22:00"]));
    const sources = documentSources("bienvenida.pdf", "digest", pages, date);
    const result = extractDocumentProposals(sources, [restaurant]);
    const { items, alternatives } = mergeDocumentItems([restaurant], result.items);
    expect(alternatives).toBe(0);
    expect(items[0].content).toContain("19:00");
    expect(items[0].sources[0]).toMatchObject({
      excerpt: "Restaurante Terra: de 19:00 a 22:00", document: { name: "bienvenida.pdf", page: 1 },
    });
    expect(guestServiceQuestions(items)[0].questions.map(({ id }) => id)).not.toContain(`${restaurant.id}:hours`);
  });

  it("lee párrafos y tablas de Word y conserva las alternativas de la web", async () => {
    const file = wordDocument('<w:p><w:r><w:t>Desayuno de 07:30 a 10:00.</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Restaurante Terra</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>De 20:00 a 23:00</w:t></w:r></w:p></w:tc></w:tr></w:tbl>');
    const pages = await readHotelDocument("horarios.docx", file);
    const result = extractDocumentProposals(documentSources("horarios.docx", "digest", pages, date), [restaurant]);
    const published = { hotelId: "hotel-a", approvedAt: date, approvedBy: "owner", version: 1, values: emptyInformation(), sources: {} };
    const original: Knowledge = {
      hotelId: "hotel-a", revision: 1, values: { ...emptyInformation(), breakfastStart: "07:00" }, manualFields: [],
      sources: { breakfastStart: [{ url: web, excerpt: "Desayuno de 07:00 a 10:00.", fetchedAt: date }] },
      conflicts: {}, published, updatedAt: date,
    };
    const next = mergeImport(original, result.proposals);
    expect(next.conflicts.breakfastStart?.map(({ value }) => value)).toEqual(["07:30", "07:00"]);
    expect(next.values.breakfastEnd).toBe("10:00");
    expect(next.published).toEqual(published);
    const active = { ...restaurant, content: "De 19:00 a 22:00" };
    const merged = mergeDocumentItems([active], result.items);
    expect(merged.items).toEqual([active, expect.objectContaining({ enabled: false, alternativeTo: active.id, content: "De 20:00 a 23:00" })]);
  });

  it("reconoce un horario escrito en una frase y enlaza el bufé importado en inglés", () => {
    const buffet = createKnowledgeItem("facility", "Buffet restaurant", "Vistas al jardín.", web, date);
    const sources = documentSources("bienvenida.docx", "digest", [{ text: "El restaurante bufé abre de 19:00 a 22:00." }], date);
    const result = extractDocumentProposals(sources, [buffet]);
    const { items } = mergeDocumentItems([buffet], result.items);
    expect(items).toEqual([expect.objectContaining({ id: buffet.id, content: "Vistas al jardín.\n\nHorario: abre de 19:00 a 22:00." })]);
  });

  it("permite que el extractor conteste una pregunta pendiente con una cita del documento", async () => {
    const pages = documentSources("bienvenida.pdf", "digest", [{ page: 2, text: "El bufé abre de 19:00 a 22:00 todos los días." }], date);
    const question = "¿Cuál es el horario del restaurante bufé?";
    const result = await extractFromSources(
      { hotelId: "hotel-a", hotelName: "Hotel A", website: web }, pages,
      async () => ({
        data: { facts: [], items: [
          { category: "faq", title: question, content: "De 19:00 a 22:00 todos los días.", pageId: "d1", quote: "El bufé abre de 19:00 a 22:00 todos los días." },
          { category: "faq", title: "¿Cuánto cuesta el bufé?", content: "Gratis.", pageId: "d1", quote: "El bufé abre de 19:00 a 22:00 todos los días." },
        ] },
        inputTokens: 50, outputTokens: 55,
      }), [], [question],
    );
    expect(result.items).toEqual([expect.objectContaining({ title: question, sources: [
      expect.objectContaining({ document: { name: "bienvenida.pdf", page: 2 } }),
    ] })]);
    expect(result.rejected).toBe(1);
    const wifi = createKnowledgeItem("service", "Wi-Fi", "Disponible en el hotel.", web, date);
    const faq = { ...result.items[0], title: "¿Es gratuito el wifi?", content: "Sí." };
    expect(guestServiceQuestions([wifi, faq])).toEqual([]);
  });

  it("rechaza archivos de otro tipo, PDF dañados y PDF sin texto", async () => {
    await expect(readHotelDocument("archivo.doc", Buffer.from("incorrecto"))).rejects.toMatchObject({ status: 415 });
    await expect(readHotelDocument("mal.pdf", Buffer.from("incorrecto"))).rejects.toMatchObject({ status: 422 });
    await expect(readHotelDocument("pagina-vacia.pdf", pdfDocument([]))).rejects.toMatchObject({ status: 422 });
  });
});
