import { hostKey } from "./network";
export type PageKind =
  "general" | "services" | "faq" | "policy" | "contact" | "rooms";
const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[_-]+/g, " ");
const ignored =
  /\b(?:cookies?|privacy|privacidad|politica de privacidad|legal notice|aviso legal|legal|terms of use|terminos de uso|work with us|trabaja con nosotros|careers?|jobs?|empleo|vacantes?|recruitment|newsletter|subscribe|suscri\w*|login|sign in|register|registro|press|prensa|sitemap|accessibility statement|declaracion de accesibilidad)\b/i;
export const pathKey = (url: string | URL) =>
  (typeof url === "string" ? new URL(url) : url).pathname.replace(/\/+$/, "") ||
  "/";
export const isPropertyHome = (url: string, root: string) =>
  hostKey(new URL(url).hostname) === hostKey(new URL(root).hostname) &&
  pathKey(url) === pathKey(root);
export function pagePriority(raw: string, root: string, label = ""): number {
  const target = new URL(raw);
  const base = new URL(root);
  if (isPropertyHome(raw, root)) return 100;
  const relative = target.pathname.slice(
    pathKey(base) === "/" ? 0 : pathKey(base).length,
  );
  const text = normalize(`${decodeURIComponent(relative)} ${label}`);
  if (ignored.test(text)) return -1;
  if (
    /\b(?:services?|servicios?|facilities|instalaciones|amenities|wellness|fitness|gym|gimnasio|spa|restaurants?|restaurantes?|dining|desayuno|breakfast)\b/.test(
      text,
    )
  )
    return 95;
  if (
    /\b(?:faqs?|frequently asked|preguntas frecuentes|informacion practica|useful information)\b/.test(
      text,
    )
  )
    return 90;
  if (
    /\b(?:policies|policy|conditions|condiciones|cancellation|cancelacion|reglas|rules|normas|check in|check out|pets?|mascotas|all inclusive|todo incluido|adults? only|solo adultos)\b/.test(
      text,
    )
  )
    return 85;
  if (
    /\b(?:contact|contacto|location|ubicacion|map|mapa|como llegar)\b/.test(
      text,
    )
  )
    return 80;
  if (/\b(?:accommodation|rooms?|habitaciones|alojamiento)\b/.test(text))
    return 50;
  if (
    /\b(?:offers?|ofertas?|promotions?|promociones|photos?|fotos?|gallery|galeria|reviews?|opiniones|virtual tour|certifications?|certificados?)\b/.test(
      text,
    )
  )
    return 10;
  return 40;
}
export function pageKind(raw: string, root: string): PageKind {
  if (isPropertyHome(raw, root)) return "general";
  const path = normalize(
    decodeURIComponent(new URL(raw).pathname.slice(pathKey(root).length)),
  );
  if (
    /service|servicio|facilit|instal|amenit|restaurant|dining|wellness|fitness|gimnas|spa/.test(
      path,
    )
  )
    return "services";
  if (/faq|frequent|preguntas/.test(path)) return "faq";
  if (
    /polic|condition|condicion|cancel|reglas|rules|normas|check |pets|mascota|inclusive|incluido|adults|adultos/.test(
      path,
    )
  )
    return "policy";
  if (/contact|location|ubicacion|map|como llegar/.test(path)) return "contact";
  if (/accommodation|room|habitacion|alojamiento/.test(path)) return "rooms";
  return "general";
}
