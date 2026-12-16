import { z } from "zod";
import type { KnowledgeItem } from "./information-items";
import type { HotelInformation } from "./information";

export const MAX_GUEST_ANSWER_LENGTH = 500;
const MAX_GUEST_ANSWERS = 300;
const MAX_GUEST_ANSWER_BYTES = 60_000;
const guestFaqPrefix = "guest-question:";

export const guestAnswerEditsSchema = z
  .array(z.object({
    id: z.string().min(1).max(100),
    answer: z.string().trim().max(MAX_GUEST_ANSWER_LENGTH),
  }).strict())
  .max(MAX_GUEST_ANSWERS)
  .refine((edits) => new Set(edits.map(({ id }) => id)).size === edits.length);

export type GuestAnswer = z.infer<typeof guestAnswerEditsSchema>[number];
type GuestQuestion = GuestAnswer & { question: string; aliasIds?: string[]; alternativeAnswers?: string[] };
type ServiceQuestions = { id: string; title: string; questions: GuestQuestion[] };

export function normalizeGuestQuestion(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const facets = {
  hours: {
    question: (service: string) => `¿Qué horario tiene «${service}»?`,
    covered: /\b(?:[01]?\d|2[0-3])[:.][0-5]\d\b|\b24\s*[- ]?\s*(?:h|horas|hours?)\b|\b24\s*\/\s*7\b|\b\d{1,2}\s*(?:am|pm)\b/,
  },
  price: {
    question: (service: string) => `¿Tiene coste adicional «${service}»?`,
    covered: /€|\b\d+(?:[.,]\d+)?\s*(?:eur|euros|gbp|usd)\b|\b(?:gratis|gratuit[oa]s?|de pago|suplemento|sin coste|sin cargo|free of charge|complimentary|additional charge|extra charge|free)\b/,
  },
  booking: {
    question: (service: string) => `¿Hace falta reservar «${service}» con antelación?`,
    covered: /\b(?:reserva(?:cion)? previa|requiere reserva|sin reserva|se recomienda reservar|reservar (?:en|por|con)|reserva (?:en|por|con)|book (?:via|at|online|in advance)|(?:booking|reservation) (?:required|recommended|not required)|walk[- ]ins welcome)\b/,
  },
  access: {
    question: (service: string) => `¿Qué condiciones de acceso tiene «${service}»?`,
    covered: /\b(?:solo para|solo adultos|exclusiv[oa] para|mayores de \d+|edad minima|acceso (?:para|incluido)|(?:adult|adults) only|over \d+|minimum age|guests only)\b/,
  },
  dietary: {
    question: (service: string) => `¿Ofrece «${service}» opciones para dietas especiales?`,
    covered: /\b(?:sin gluten|gluten free|vegan\w*|vegetarian\w*|alergias?|allerg\w+|celiac\w+|dietas? especiales|dietary requirements)\b/,
  },
  location: {
    question: (service: string) => `¿Dónde está «${service}»?`,
    covered: /\b(?:junto a|al lado de|planta (?:baja|\d+)|recepcion|azotea|situad[oa] en|sale desde|recogida en|located (?:in|on|at)|ground floor|next to|rooftop|departs from|pick[- ]?up (?:is )?(?:in|at|from))\b/,
  },
  heated: {
    question: (service: string) => `¿Está climatizada ${service}?`,
    covered: /\b(?:climatizad[oa]s?|calefaccionad[oa]s?|(?:un)?heated|se calientan?)\b/,
  },
  insurance: {
    question: () => "¿El alquiler de coches incluye seguro?",
    covered: /\b(?:seguro|insurance)\b/,
  },
  storage: {
    question: () => "¿Puedo dejar las maletas en el hotel después de hacer el check-out?",
    covered: /\b(?:check[- ]?out|despues de (?:la salida|dejar la habitacion)|after (?:departure|leaving))\b/,
  },
  usage: {
    question: (service: string) => `¿Cómo puedo utilizar «${service}»?`,
    covered: /\b(?:solicita|solicitar|pregunta en|contacta con|dirigete a|avisa a|pulsa|ask at|contact reception|request at|available on request|scan the)\b/,
  },
};
type Facet = keyof typeof facets;
type QuestionWording = Partial<Record<Facet, string>>;

function practicalQuestions(key: string, title: string): QuestionWording {
  const { hours, price, booking, access, dietary, location, heated, insurance, storage } = facets;
  if (/\b(?:wifi|wi fi|internet)\b/.test(key)) {
    if (/\b(?:adult|adults) only\b|\bsolo (?:para )?adultos\b/.test(key)) {
      return { price: "¿Es gratuito el wifi de la zona solo para adultos?" };
    }
    if (/\b(?:common areas?|zonas? comunes?|areas? comunes?)\b/.test(key)) {
      return { price: "¿Es gratuito el wifi de las zonas comunes?" };
    }
    return { price: "¿Es gratuito el wifi?" };
  }
  if (/\b(?:desayuno|breakfast)\b/.test(key)) {
    const breakfast = /\b(?:bufe|buffet)\b/.test(key) ? "desayuno bufé" : "desayuno";
    return { hours: `¿Cuál es el horario del ${breakfast}?`, dietary: `¿Hay opciones de ${breakfast} para dietas especiales?` };
  }
  if (/\b(?:restaurantes?|restaurants?|buffet|bufe)\b/.test(key)) {
    if (/^(?:buffet restaurant|restaurant buffet|restaurante (?:bufe|buffet))$/.test(key)) {
      return {
        hours: "¿Cuál es el horario del restaurante bufé?",
        booking: "¿Hace falta reservar para comer en el restaurante bufé?",
        dietary: "¿Hay opciones para dietas especiales en el restaurante bufé?",
      };
    }
    return { hours: hours.question(title), booking: booking.question(title), dietary: dietary.question(title) };
  }
  if (/^(?:pool bar|bar de la piscina)$/.test(key)) return { hours: "¿A qué hora abre el bar de la piscina?" };
  if (/\b(?:bar|cafeteria|bodega|room service|servicio de habitaciones)\b/.test(key)) {
    return { hours: hours.question(title) };
  }
  if (/\b(?:piscinas?|pools?|splash zone)\b/.test(key)) {
    if (/\b(?:splash zone|infantil|toboganes?|water slides?)\b/.test(key)) {
      return { hours: "¿En qué horario abre la zona de juegos acuáticos?" };
    }
    if (/\b(?:adults? only|solo (?:para )?adultos)\b/.test(key)) {
      return { hours: "¿Cuál es el horario de la piscina solo para adultos?", heated: heated.question("la piscina solo para adultos") };
    }
    if (/^(?:piscinas?|pools?|swimming pools?)$/.test(key)) {
      return { hours: "¿Cuál es el horario de las piscinas?", heated: "¿Hay alguna piscina climatizada?" };
    }
    return { hours: hours.question(title), heated: `¿El agua de «${title}» está climatizada?` };
  }
  if (/\b(?:spa|sauna|jacuzzi)\b/.test(key)) {
    return { hours: hours.question(title), booking: booking.question(title), access: access.question(title), price: price.question(title) };
  }
  if (/\b(?:gimnasio|gym|fitness|tenis|tennis|golf)\b/.test(key)) {
    return { hours: hours.question(title), access: access.question(title), price: price.question(title) };
  }
  if (/\b(?:aparcamiento|parking)\b/.test(key)) {
    return { price: price.question(title), booking: booking.question(title), location: location.question(title) };
  }
  if (/\b(?:transfers?|traslados?|shuttle|lanzadera)\b/.test(key)) {
    const beachTransfer = /\b(?:beach|playa)\b/.test(key) && !/\b(?:shuttle|lanzadera)\b/.test(key);
    const transport = beachTransfer ? "el transporte a la playa" : `el servicio «${title}»`;
    return {
      price: `¿Tiene coste adicional ${transport}?`,
      booking: `¿Hay que reservar ${transport}?`,
      location: `¿De dónde sale ${transport}?`,
    };
  }
  if (/\b(?:bikes?|bicycles?|bicicletas?)\b/.test(key)) {
    return {
      price: "¿Tiene coste adicional alquilar una bicicleta?",
      booking: "¿Hay que reservar las bicicletas de alquiler con antelación?",
      location: "¿Dónde se recogen las bicicletas de alquiler?",
    };
  }
  if (/\b(?:alquiler de coches?|car hire|car rentals?|rent a car)\b/.test(key)) {
    return { price: "¿Cuánto cuesta alquilar un coche a través del hotel?", booking: "¿Tengo que reservar el coche con antelación?", insurance: insurance.question() };
  }
  if (/\b(?:alquiler|rentals?)\b/.test(key)) {
    return { price: price.question(title), booking: booking.question(title) };
  }
  if (/\b(?:lavanderia|laundry)\b/.test(key)) {
    return { price: key === "lavanderia autoservicio"
      ? "¿Usar la lavandería de autoservicio tiene coste adicional?"
      : "¿Usar la lavandería tiene coste adicional?" };
  }
  if (/\b(?:consigna|luggage storage|left luggage|guardar maletas)\b/.test(key)) {
    return { storage: storage.question() };
  }
  return {};
}

function serviceName(title: string) {
  return title.replace(/\s*\((?:gratis|gratuito|free|de pago|extra charge|con suplemento)\)\s*$/i, "").trim();
}

const genericTitle = /^(?:(?:nuestros )?servicios(?: a su completa disposicion.*)?|instalaciones|amenities|facilities|(?:tour|visita) virtual(?: del hotel)?)$/;
const privateDetail = /\b(?:contrasenas?|passwords?|passcodes?|claves? (?:de |del )?wi ?fi|codigos? de acceso)\b/;
const bicycleRental = "Alquiler de bicicletas";
const serviceTranslations: [title: string, aliases: string[]][] = [
  [bicycleRental, [
    "Alquiler de bicicleta", "Alquiler de bici", "Alquiler de bicis",
    ...["bike", "bikes", "bicycle", "bicycles"].flatMap((vehicle) => [
      `${vehicle} rental`, `${vehicle} rentals`, `${vehicle} hire`,
      `rental of ${vehicle}`, `rentals of ${vehicle}`, `hire of ${vehicle}`,
    ]),
  ]],
  ["Lavandería", ["Laundry", "Laundry service", "Servicio de lavandería"]],
  ["Lavandería autoservicio", ["Self-service laundry", "Self-service laundry room", "Lavandería de autoservicio"]],
  ["Aparcamiento", ["Parking", "Hotel parking", "Aparcamiento del hotel"]],
  ["Gimnasio", ["Gym", "Fitness centre", "Fitness center"]],
  ["Gimnasio exterior", ["Outdoor gym", "Gimnasio al aire libre"]],
  ["Piscinas", ["Piscina", "Pool", "Pools", "Swimming pool", "Swimming pools"]],
  ["Piscina exterior", ["Outdoor pool", "Outdoor swimming pool", "Piscina al aire libre"]],
  ["Piscina cubierta", ["Indoor pool", "Indoor swimming pool", "Piscina interior"]],
  ["Piscina solo para adultos", ["Adults-only pool", "Pool for adults only", "Piscina solo adultos"]],
  ["Desayuno", ["Breakfast"]],
  ["Desayuno bufé", ["Breakfast buffet", "Buffet breakfast", "Desayuno buffet"]],
  ["Restaurante bufé", ["Buffet restaurant", "Restaurant buffet", "Restaurante buffet"]],
  ["Bar de la piscina", ["Pool bar", "Poolside bar", "Bar piscina"]],
  ["Servicio de habitaciones", ["Room service"]],
  ["Wifi", ["Wi-Fi", "Wireless internet"]],
  ["Wifi de las zonas comunes", ["Wi-Fi common area", "Wi-Fi common areas", "Wi-Fi in common areas", "Wifi en zonas comunes", "Wi-Fi en zonas comunes"]],
  ["Wifi de la zona solo para adultos", ["Wi-Fi adults-only zone", "Wi-Fi adults-only area", "Wi-Fi in the adults-only area", "Wifi zona solo adultos", "Wifi de la zona solo adultos"]],
  ["Consigna de equipaje", ["Consigna", "Luggage storage", "Baggage storage", "Left luggage", "Guardar maletas"]],
  ["Alquiler de coches", ["Alquiler de coche", "Car rental", "Car rentals", "Car hire", "Rent a car"]],
  ["Traslados", ["Transfer", "Transfers", "Servicio de traslados"]],
  ["Traslado al aeropuerto", ["Airport transfer", "Airport transfers", "Traslados al aeropuerto"]],
  ["Traslado a la playa", ["Beach transfer", "Beach transfers", "Traslados a la playa"]],
  ["Lanzadera", ["Shuttle service", "Servicio de lanzadera"]],
  ["Lanzadera al aeropuerto", ["Airport shuttle", "Airport shuttle service"]],
  ["Lanzadera a la playa", ["Beach shuttle", "Beach shuttle service"]],
  ["Recepción 24 horas", ["24-hour reception", "24-hour front desk", "Recepción 24 h"]],
];
const translatedServiceNames = new Map(serviceTranslations.flatMap(([title, aliases]) =>
  [title, ...aliases].map((name) => [normalizeGuestQuestion(name), title] as const),
));

type ReviewFields = Pick<HotelInformation, "breakfastStart" | "breakfastEnd" | "parkingLocation" | "parkingConditions">;

function coveredByField(service: string, facet: Facet, fields?: ReviewFields) {
  if (!fields) return false;
  if (/^(?:desayuno|breakfast)(?: (?:buffet|bufe))?$/.test(service)) {
    return facet === "hours" && Boolean(fields.breakfastStart && fields.breakfastEnd);
  }
  if (/^(?:parking|aparcamiento)(?: del hotel)?$/.test(service)) {
    if (facet === "location") return Boolean(fields.parkingLocation);
    return facets[facet].covered.test(fields.parkingConditions.toLowerCase());
  }
  return false;
}

export function guestServiceQuestions(
  items: KnowledgeItem[],
  answers: GuestAnswer[] = [],
  options: { includeCovered?: boolean; values?: ReviewFields } = {},
): ServiceQuestions[] {
  const groups = new Map<string, KnowledgeItem[]>();
  const faqs = items.filter((item) => item.enabled && item.category === "faq");
  const answeredFaqTitles = new Set(faqs.filter(({ content }) => content.trim())
    .map(({ title }) => normalizeGuestQuestion(title)));
  for (const item of items) {
    if (!item.enabled || (item.category !== "service" && item.category !== "facility")) continue;
    const name = normalizeGuestQuestion(serviceName(item.title));
    const translated = translatedServiceNames.get(name);
    const key = translated ? normalizeGuestQuestion(translated) : name;
    if (key.length < 3 || genericTitle.test(key) || privateDetail.test(key)) continue;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  const byId = new Map(answers.map(({ id, answer }) => [id, answer]));
  return [...groups].flatMap(([key, entries]) => {
    const service = entries[0];
    const serviceIds = [...new Set(entries.map(({ alternativeTo, id }) => alternativeTo ?? id))];
    const names = new Set(entries.map(({ title }) => normalizeGuestQuestion(serviceName(title))));
    const translated = translatedServiceNames.get(key);
    const title = translated && (names.size > 1 || translated === bicycleRental)
      ? translated
      : serviceName(service.title);
    const wording = practicalQuestions(key, title);
    const questionKeys = new Set(Object.values(wording).map(normalizeGuestQuestion));
    const related = faqs.filter(({ title }) => {
      const question = normalizeGuestQuestion(title);
      return [...names].some((name) => ` ${question} `.includes(` ${name} `)) || questionKeys.has(question);
    });
    const details = [
      ...entries.map(({ title, content }) => `${title}\n${content}`),
      ...related.map(({ content }) => content),
    ].join("\n").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
    // Keep saved answers editable and publishable when a suggestion is retired.
    const questions = (Object.keys(facets) as Facet[]).flatMap((facet): GuestQuestion[] => {
      const [id, ...aliasIds] = serviceIds.map((serviceId) => `${serviceId}:${facet}`);
      const saved = [...new Set([id, ...aliasIds].map((key) => byId.get(key)?.trim()).filter((value): value is string => Boolean(value)))];
      const answer = saved.length === 1 ? saved[0] : "";
      const question = wording[facet] ?? (saved.length ? facets[facet].question(title) : undefined);
      if (!question) return [];
      if (
        !options.includeCovered && !saved.length &&
        (answeredFaqTitles.has(normalizeGuestQuestion(question)) ||
          facets[facet].covered.test(details) || coveredByField(key, facet, options.values))
      ) return [];
      return [{
        id, question, answer,
        ...(aliasIds.length ? { aliasIds } : {}),
        ...(saved.length > 1 ? { alternativeAnswers: saved } : {}),
      }];
    });
    return questions.length ? [{ id: service.id, title, questions }] : [];
  });
}

export function applyGuestAnswerEdits(
  previous: GuestAnswer[],
  edits: GuestAnswer[],
  items: KnowledgeItem[],
  previousItems: KnowledgeItem[] = items,
) {
  const allowed = new Map<string, GuestQuestion>();
  for (const scope of [previousItems, items]) {
    for (const { questions } of guestServiceQuestions(scope, previous, { includeCovered: true })) {
      for (const question of questions) {
        for (const id of [question.id, ...(question.aliasIds ?? [])]) allowed.set(id, question);
      }
    }
  }
  const answers = new Map(previous.map(({ id, answer }) => [id, answer]));
  const updated = new Set<string>();
  for (const { id, answer } of edits) {
    const question = allowed.get(id);
    if (!question || updated.has(question.id) || privateDetail.test(normalizeGuestQuestion(answer))) {
      throw new Error("Respuesta de huésped no válida para esta ficha.");
    }
    updated.add(question.id);
    for (const related of [question.id, ...(question.aliasIds ?? [])]) answers.delete(related);
    if (answer) answers.set(question.id, answer);
  }
  const result = [...answers].map(([id, answer]) => ({ id, answer }));
  if (result.length > MAX_GUEST_ANSWERS || new TextEncoder().encode(JSON.stringify(result)).length > MAX_GUEST_ANSWER_BYTES) {
    throw new Error("Las respuestas superan el espacio de la ficha.");
  }
  return result;
}

export function guestAnswersAsFaqs(items: KnowledgeItem[], answers: GuestAnswer[]): KnowledgeItem[] {
  if (!answers.length) return [];
  return guestServiceQuestions(items, answers, { includeCovered: true })
    .flatMap(({ questions }) => questions)
    .filter(({ answer }) => Boolean(answer))
    .map(({ id, question, answer }) => ({
      id: `${guestFaqPrefix}${id}`, category: "faq", title: question,
      content: answer, sources: [], enabled: true, manual: true,
    }));
}

export function approvedGuestAnswer(items: KnowledgeItem[], question: string) {
  const normalized = normalizeGuestQuestion(question);
  return items.find((item) =>
    item.enabled && item.category === "faq" &&
    ((item.manual && item.id.startsWith(guestFaqPrefix)) || item.sources.some((source) => source.document)) &&
    normalizeGuestQuestion(item.title) === normalized,
  );
}
