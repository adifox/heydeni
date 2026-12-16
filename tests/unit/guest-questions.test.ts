import { describe, expect, it } from "vitest";
import { answerWithApprovedInformation } from "../../src/lib/deni";
import { applyGuestAnswerEdits, guestAnswersAsFaqs, guestServiceQuestions } from "../../src/lib/guest-questions";
import { emptyInformation, mergeImport, type Knowledge } from "../../src/lib/information";
import type { KnowledgeItem } from "../../src/lib/information-items";

const item = (id: string, title: string, content: string, category: KnowledgeItem["category"] = "service"): KnowledgeItem => ({
  id, title, content, category, sources: [], enabled: true, manual: false,
});

describe("preguntas de huéspedes tras la importación", () => {
  it("propone dudas distintas por servicio y usa las FAQ y los campos existentes como evidencia", () => {
    const items = [
      item("rest", "Restaurante Terra", "Un restaurante junto al jardín."),
      item("rest-faq", "¿Qué horario tiene el Restaurante Terra?", "De 19:00 a 22:00.", "faq"),
      item("gym", "Gimnasio exterior", "Acceso solo para adultos."),
      item("bike", "Alquiler de bicicletas", "Recogida en recepción."),
      item("laundry", "Lavandería", "Lavandería autoservicio."),
      item("breakfast", "Desayuno", "Desayuno bufé."),
      { ...item("hidden", "Piscina privada", "Piscina interior."), enabled: false },
    ];
    const groups = guestServiceQuestions(items, [], { values: {
      ...emptyInformation(), breakfastStart: "07:00", breakfastEnd: "10:00",
    } });
    const ids = (id: string) => groups.find((group) => group.id === id)?.questions.map(({ id }) => id);
    expect(ids("rest")).toEqual(["rest:booking", "rest:dietary"]);
    expect(ids("gym")).toEqual(["gym:hours", "gym:price"]);
    expect(ids("bike")).toEqual(["bike:price", "bike:booking"]);
    expect(ids("laundry")).toEqual(["laundry:price"]);
    expect(ids("breakfast")).not.toContain("breakfast:hours");
    expect(ids("hidden")).toBeUndefined();
  });

  it("solo propone dudas prácticas sobre etiquetas importadas en inglés y datos que faltan", () => {
    const services = [
      item("pools", "Pools", "We have a heated pool in winter.", "facility"),
      item("reception", "24-Hour reception", "Available day and night."),
      item("wifi", "Wi-Fi common area", "Free connection in reception, in the rooms and common areas."),
      item("wifi-adults", "Wi-Fi ‘Adults Only’ zone", "Available for guests."),
      item("gardens", "Gardens", "Tropical plants.", "facility"),
      item("pool-bar", "Pool bar", "By the pool.", "facility"),
      item("cars", "Car hire", "Book at reception. Insurance included."),
    ];
    const questions = guestServiceQuestions(services).flatMap(({ questions }) => questions);
    expect(questions).toEqual([
      { id: "pools:hours", question: "¿Cuál es el horario de las piscinas?", answer: "" },
      { id: "wifi-adults:price", question: "¿Es gratuito el wifi de la zona solo para adultos?", answer: "" },
      { id: "pool-bar:hours", question: "¿A qué hora abre el bar de la piscina?", answer: "" },
      { id: "cars:price", question: "¿Cuánto cuesta alquilar un coche a través del hotel?", answer: "" },
    ]);
  });

  it("mantiene las respuestas guardadas de preguntas retiradas y permite borrarlas", () => {
    const services = [item("reception", "24-Hour reception", "Available day and night.")];
    const saved = [{ id: "reception:usage", answer: "Acércate al mostrador de la planta baja." }];
    expect(guestServiceQuestions(services)).toEqual([]);
    expect(guestAnswersAsFaqs(services, saved)).toEqual([
      expect.objectContaining({ id: "guest-question:reception:usage", content: saved[0].answer }),
    ]);
    expect(applyGuestAnswerEdits(saved, [{ ...saved[0], answer: "" }], services)).toEqual([]);
    expect(() => applyGuestAnswerEdits([], saved, services)).toThrow();
  });

  it("deduplica etiquetas equivalentes y conserva restaurantes de nombres distintos", () => {
    const groups = guestServiceQuestions([
      item("gym", "Gimnasio", "Sala de máquinas."),
      item("free", "GIMNASIO (gratis)", "Acceso gratuito."),
      item("a", "Restaurante Terra", "En el jardín."),
      item("b", "Restaurante Mar", "De 12:00 a 15:00."),
    ]);
    expect(groups.map(({ id }) => id)).toEqual(["gym", "a", "b"]);
    expect(groups[0].questions.map(({ id }) => id)).not.toContain("gym:price");
    expect(groups[1].questions.map(({ id }) => id)).toContain("a:hours");
    expect(groups[2].questions.map(({ id }) => id)).not.toContain("b:hours");
  });

  it("agrupa el alquiler de bicicletas bilingüe y recupera las respuestas de ambos nombres", () => {
    const services = [
      item("bikes-es", "Alquiler de bicicletas", "Bicicletas disponibles."),
      item("bikes-en", "Bicycle rental", "Pick-up at reception."),
    ];
    const saved = [{ id: "bikes-es:booking", answer: "No hace falta." }, { id: "bikes-en:price", answer: "Sí." }];
    const groups = guestServiceQuestions(services, saved);
    expect(groups).toHaveLength(1);
    expect(groups[0].title).toBe("Alquiler de bicicletas");
    expect(groups[0].questions.map(({ id, answer }) => [id, answer])).toEqual([
      ["bikes-es:price", "Sí."],
      ["bikes-es:booking", "No hace falta."],
    ]);
    const updated = applyGuestAnswerEdits(saved, [{ id: "bikes-es:price", answer: "10 € al día." }], services);
    expect(guestAnswersAsFaqs(services, updated).map(({ content }) => content)).toEqual(["10 € al día.", "No hace falta."]);
    expect(updated.some(({ id }) => id === "bikes-en:price")).toBe(false);
  });

  it.each([
    ["Lavandería", "Laundry service", "price"],
    ["Aparcamiento", "Hotel parking", "location"],
    ["Gimnasio", "Fitness centre", "hours"],
    ["Piscina cubierta", "Indoor pool", "hours"],
    ["Piscina solo para adultos", "Adults-only pool", "heated"],
    ["Desayuno bufé", "Buffet breakfast", "dietary"],
    ["Servicio de habitaciones", "Room service", "hours"],
    ["Wifi de las zonas comunes", "Wi-Fi common area", "price"],
    ["Consigna de equipaje", "Left luggage", "storage"],
    ["Traslado al aeropuerto", "Airport transfer", "booking"],
    ["Alquiler de coches", "Car hire", "insurance"],
  ])("unifica %s y %s y recupera una respuesta guardada bajo el título inglés", (spanish, english, facet) => {
    const services = [item("es", spanish, ""), item("en", english, "")];
    const saved = [{ id: `en:${facet}`, answer: "Dato del hotel." }];
    const groups = guestServiceQuestions(services, saved);
    expect(groups).toHaveLength(1);
    expect(groups[0].title).toBe(spanish);
    expect(groups[0].questions.find(({ id }) => id === `es:${facet}`)).toMatchObject({ answer: saved[0].answer });
    expect(guestAnswersAsFaqs(services, saved)).toEqual([
      expect.objectContaining({ id: `guest-question:es:${facet}`, content: saved[0].answer }),
    ]);
  });

  it("mantiene separadas las zonas y modalidades con condiciones propias", () => {
    const services = [
      item("wifi", "Wi-Fi common area", ""), item("adults", "Wi-Fi adults-only zone", ""),
      item("indoor", "Indoor pool", ""), item("outdoor", "Outdoor pool", ""),
      item("airport", "Airport transfer", ""), item("shuttle", "Airport shuttle", ""), item("beach", "Beach transfer", ""),
      item("laundry", "Laundry", ""), item("self", "Self-service laundry", ""),
    ];
    const groups = guestServiceQuestions(services);
    expect(groups.map(({ id }) => id)).toEqual(services.map(({ id }) => id));
    const questions = groups.flatMap(({ questions }) => questions.map(({ question }) => question));
    expect(new Set(questions).size).toBe(questions.length);
  });

  it("presenta las dos respuestas si difieren y publica la que el hotel elige", () => {
    const services = [item("es", "Alquiler de bicicletas", ""), item("en", "Bike hire", "")];
    const saved = [{ id: "es:booking", answer: "Sí." }, { id: "en:booking", answer: "No." }];
    const question = guestServiceQuestions(services, saved)[0].questions.find(({ id }) => id === "es:booking");
    expect(question).toMatchObject({ answer: "", alternativeAnswers: ["Sí.", "No."] });
    expect(guestAnswersAsFaqs(services, saved)).toEqual([]);
    const resolved = applyGuestAnswerEdits(saved, [{ id: "es:booking", answer: "No." }], services);
    expect(resolved).toEqual([{ id: "es:booking", answer: "No." }]);
    expect(guestAnswersAsFaqs(services, resolved)).toEqual([expect.objectContaining({ content: "No." })]);
  });

  it("conserva los datos que completa el hotel y publica solo respuestas vinculadas a servicios incluidos", () => {
    const services = [item("rest", "Restaurante Terra", "Junto al jardín.")];
    const edits = [{ id: "rest:hours", answer: "De 18:00 a 22:00." }];
    const guestAnswers = applyGuestAnswerEdits([], edits, services);
    expect(() => applyGuestAnswerEdits([], [{ id: "other:hours", answer: "08:00" }], services)).toThrow();
    expect(applyGuestAnswerEdits(guestAnswers, [{ id: "rest:hours", answer: "" }], services)).toEqual([]);
    const knowledge: Knowledge = {
      hotelId: "hotel-a", values: emptyInformation(), revision: 1, items: services,
      guestAnswers, manualFields: [], conflicts: {}, sources: {}, published: null, updatedAt: null,
    };
    const imported = mergeImport(knowledge, {}, [item("rest", "Restaurante Terra", "Tiene una terraza.")]);
    expect(imported.guestAnswers).toEqual(edits);
    const faq = guestAnswersAsFaqs(imported.items ?? [], imported.guestAnswers ?? []);
    expect(faq).toEqual([expect.objectContaining({ category: "faq", manual: true, content: edits[0].answer })]);
    expect(guestAnswersAsFaqs([{ ...services[0], enabled: false }], guestAnswers)).toEqual([]);

    const hotel = { id: "hotel-a", receptionEmail: "a@example.test" };
    const snapshot = {
      hotelId: hotel.id, version: 2, items: faq, values: emptyInformation(),
      sources: {}, approvedBy: "hotel-owner", approvedAt: "2026-12-08",
    };
    expect(answerWithApprovedInformation(hotel, null, faq[0].title, "es").kind).toBe("fallback");
    expect(answerWithApprovedInformation(hotel, snapshot, faq[0].title, "es").text).toBe(edits[0].answer);
    expect(answerWithApprovedInformation({ ...hotel, id: "hotel-b" }, snapshot, faq[0].title, "es").kind).toBe("fallback");
  });
});
