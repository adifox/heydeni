import { approvedChatSources } from "./deni-ai";
import type { PublishedInformation } from "./information";

const spanishOverview = /\b(?:(?:hablame|cuentame|resumen|sobre|del) (?:sobre |de |del )?(?:el |este )?hotel(?: y (?:sus |los |las )?(?:servicios|instalaciones))?|(?:que|cuales son (?:los|las)) (?:principales )?(?:servicios|instalaciones)(?: (?:ofrece|tiene) (?:el |este )?hotel| hay(?: en el hotel)?)?)$/;
const englishOverview = /\b(?:(?:about|overview of) (?:the |this )?hotel(?: and (?:its |the )?(?:services|amenities|facilities))?|what (?:services|amenities|facilities)(?: (?:does (?:the |this )?hotel (?:have|offer)|are available))?)$/;
const unavailable = /\b(?:no disponible|no (?:esta|estan) disponible[s]?|fuera de servicio|cerrad[oa]s? por|temporarily closed|out of service|not available)\b/;

const servicePriorities = [
  /^(?:piscinas?|swimming pools?|pools?)\b/,
  /^(?:spa|sauna|wellness)\b/,
  /^(?:restaurantes?|restaurants?|buffet|desayuno|breakfast)\b/,
  /^(?:gimnasios?|gyms?|fitness)\b/,
  /\b(?:solarium|terraza|azotea|rooftop|jacuzzis?)\b/,
  /\b(?:wifi|wi fi|aparcamiento|parking)\b/,
  /\b(?:bici(?:cletas?)?|bicycles?|bikes?|traslados?|transfers?|consigna|luggage storage)\b/,
];

function normalized(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
}

export function guestServiceOverview(snapshot: PublishedInformation, question: string) {
  const prompt = normalized(question);
  const english = englishOverview.test(prompt);
  if (!english && !spanishOverview.test(prompt)) return null;

  const services = approvedChatSources(snapshot, question)
    .filter((source) =>
      source.citeServiceLabel && source.label.length <= 90 &&
      !unavailable.test(normalized(`${source.label} ${source.text}`)),
    )
    .map((source) => ({
      label: source.label.replace(/\s+/g, " ").trim(),
      topic: normalized(source.label),
    }));
  const highlights = new Set<string>();
  for (const priority of servicePriorities) {
    const service = services.find(({ topic, label }) => priority.test(topic) && !highlights.has(label));
    if (service) highlights.add(service.label);
    if (highlights.size === 4) break;
  }
  if (!highlights.size) return null;

  const intro = english
    ? "Here are a few of our main amenities."
    : "Estos son algunos de nuestros servicios e instalaciones.";
  const followup = english
    ? "Which one would you like to know more about?"
    : "¿Sobre cuál te gustaría saber más?";
  return [intro, ...[...highlights].map((label) => `• ${label}`), followup].join("\n");
}
