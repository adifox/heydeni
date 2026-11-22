import { loadBuffer } from "cheerio";
import {
  emptyInformation,
  informationSchema,
  limitSources,
  type FieldId,
  type Proposals,
} from "../information";
import { hostKey, samePropertyPath } from "./network";
import { isPropertyHome, pageKind, pagePriority } from "./priorities";

const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const candidateKey = (id: FieldId, text: string) =>
  id === "phone" ? text.replace(/[^\d+]/g, "") : text.toLocaleLowerCase("es");
const suspicious =
  /ignore (?:all|previous)|ignora (?:las|todas)|system prompt|system message|instrucciones del sistema|<\/?(?:script|iframe)/i;
const clock = "([0-2]?\\d)(?:[:.]([0-5]\\d))?";
const formatTime = (hour: string, minute = "00") =>
  `${hour.padStart(2, "0")}:${minute}`;

export function extractPage(
  body: Buffer,
  url: string,
  fetchedAt: string,
  propertyUrl = url,
): { proposals: Proposals; links: string[] } {
  const $ = loadBuffer(body);
  const proposals: Proposals = {};
  const documents: unknown[] = [];
  $('script[type="application/ld+json"]').each((_index, element) => {
    try {
      documents.push(JSON.parse($(element).text()));
    } catch {
      /* JSON-LD defectuoso. */
    }
  });
  function countHotels(value: unknown, depth = 0): number {
    if (depth > 8 || !value || typeof value !== "object") return 0;
    if (Array.isArray(value))
      return value
        .slice(0, 100)
        .reduce((count, item) => count + countHotels(item, depth + 1), 0);
    const item = value as Record<string, unknown>;
    const types = Array.isArray(item["@type"])
      ? item["@type"]
      : [item["@type"]];
    return (
      Number(
        types.some((type) =>
          [
            "Hotel",
            "LodgingBusiness",
            "Resort",
            "BedAndBreakfast",
            "Motel",
            "Hostel",
          ].includes(String(type)),
        ),
      ) +
      countHotels(item["@graph"], depth + 1) +
      countHotels(item.mainEntity, depth + 1)
    );
  }
  const hotelCount = documents.reduce<number>(
    (count, item) => count + countHotels(item),
    0,
  );
  function add(id: FieldId, raw: unknown, excerpt?: string) {
    if (typeof raw !== "string") return;
    const value = clean(raw);
    if (
      !value ||
      suspicious.test(value) ||
      !informationSchema.safeParse({ ...emptyInformation(), [id]: value })
        .success
    )
      return;
    const candidates = (proposals[id] ??= []);
    const existing = candidates.find(
      (candidate) =>
        candidateKey(id, candidate.value) === candidateKey(id, value),
    );
    const evidence = {
      url,
      fetchedAt,
      excerpt: clean(excerpt ?? value).slice(0, 260),
    };
    if (existing) {
      if (!existing.sources.some((source) => source.url === url))
        existing.sources.push(evidence);
    } else if (candidates.length < 5)
      candidates.push({ value, sources: [evidence] });
  }
  function jsonHotel(value: unknown, depth = 0) {
    if (depth > 8 || !value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      value.slice(0, 100).forEach((item) => jsonHotel(item, depth + 1));
      return;
    }
    const item = value as Record<string, unknown>;
    const types = Array.isArray(item["@type"])
      ? item["@type"]
      : [item["@type"]];
    if (
      types.some((type) =>
        [
          "Hotel",
          "LodgingBusiness",
          "Resort",
          "BedAndBreakfast",
          "Motel",
          "Hostel",
        ].includes(String(type)),
      )
    ) {
      // Evitar entidades de hoteles externos incluidas en directorios o widgets.
      if (hotelCount > 1 && typeof item.url !== "string") return;
      if (typeof item.url === "string") {
        try {
          if (!samePropertyPath(new URL(item.url, url), new URL(propertyUrl)))
            return;
        } catch {
          return;
        }
      }
      add("name", item.name);
      add("description", item.description);
      add("receptionEmail", item.email);
      add("phone", item.telephone);
      if (typeof item.address === "string") add("address", item.address);
      else if (item.address && typeof item.address === "object") {
        const address = item.address as Record<string, unknown>;
        add(
          "address",
          [
            address.streetAddress,
            address.postalCode,
            address.addressLocality,
            address.addressRegion,
          ]
            .filter((part) => typeof part === "string")
            .join(", "),
        );
      }
      for (const [id, key] of [
        ["checkIn", "checkinTime"],
        ["checkOut", "checkoutTime"],
      ] as const) {
        if (typeof item[key] === "string") {
          const match = item[key].match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
          if (match)
            add(id, formatTime(match[1], match[2]), `${key}: ${item[key]}`);
        }
      }
      const amenities = Array.isArray(item.amenityFeature)
        ? item.amenityFeature
        : [];
      const names: string[] = [];
      for (const amenity of amenities.slice(0, 30)) {
        if (!amenity || typeof amenity !== "object") continue;
        const { name, value: available } = amenity as Record<string, unknown>;
        if (typeof name !== "string" || typeof available !== "boolean")
          continue;
        if (/wi[ -]?fi|internet/i.test(name))
          add(
            "wifiAvailable",
            available ? "yes" : "no",
            `${name}: ${available}`,
          );
        else if (/parking|aparcamiento/i.test(name))
          add(
            "parkingAvailable",
            available ? "yes" : "no",
            `${name}: ${available}`,
          );
        else if (available) names.push(name);
      }
      if (names.length) add("facilities", names.join(", "));
    }
    if (item["@graph"]) jsonHotel(item["@graph"], depth + 1);
    if (item.mainEntity) jsonHotel(item.mainEntity, depth + 1);
  }
  documents.forEach((document) => jsonHotel(document));
  $(
    "script,style,noscript,template,iframe,svg,[hidden],[aria-hidden='true']",
  ).remove();
  const title = clean($("h1").first().text());
  if (
    !proposals.name &&
    isPropertyHome(url, propertyUrl) &&
    /hotel|hostal|resort|alojamiento/i.test(title) &&
    title.length <= 100
  )
    add("name", title);
  const serviceNames = new Set<string>();
  const facilityNames = new Set<string>();
  $('[class*="service"][class*="title"], [class*="amenit"][class*="title"]')
    .slice(0, 100)
    .each((_index, element) => {
      const label = clean($(element).text());
      if (
        label.length < 3 ||
        label.length > 85 ||
        /^(?:our\s+)?(?:services|servicios|facilities|instalaciones)\b/i.test(
          label,
        ) ||
        suspicious.test(label)
      )
        return;
      const card = $(element).closest(
        '[class*="item"], [class*="slide"], article, li',
      );
      const context = [
        ...new Set(
          card
            .find("p")
            .toArray()
            .map((element) => clean($(element).text()))
            .filter((text) => text && text !== label),
        ),
      ].join(" ");
      // Conservar calificadores de servicios que se prestan en un hotel vecino.
      const elsewhere =
        /adjoining|adjacent|another hotel|otro hotel|hotel contiguo|hotel vecino/i.test(
          context,
        );
      if (elsewhere && context.length > 500) return;
      const qualified =
        /adjoining|adjacent|another hotel|otro hotel|hotel contiguo|hotel vecino/i.test(
          context,
        )
          ? `${label}: ${context}`
          : label;
      if (
        /pool|piscin|garden|jardin|solarium|restauran|bar\b|gym|gimnas|club|splash/i.test(
          label,
        )
      )
        facilityNames.add(qualified);
      else serviceNames.add(qualified);
    });
  for (const [id, names] of [
    ["services", serviceNames],
    ["facilities", facilityNames],
  ] as const) {
    // Las páginas de habitaciones pueden describir instalaciones privadas de una suite.
    // Solo proponer el inventario general desde la página principal del establecimiento.
    if (
      !isPropertyHome(url, propertyUrl) &&
      pageKind(url, propertyUrl) !== "services"
    )
      continue;
    const list: string[] = [];
    for (const name of names) {
      if ([...list, name].join("; ").length <= 1400) list.push(name);
    }
    if (list.length) add(id, list.join("; "));
  }
  const emails = new Set<string>();
  $('a[href^="mailto:"]').each((_index, element) => {
    const email = $(element).attr("href")?.slice(7).split("?")[0];
    if (email) emails.add(email);
  });
  for (const email of [...emails].slice(0, 5)) add("receptionEmail", email);
  $('a[href^="tel:"]')
    .slice(0, 5)
    .each((_index, element) => add("phone", $(element).attr("href")?.slice(4)));
  $("p,li,dd,tr")
    .slice(0, 2500)
    .each((_index, element) => {
      const text = clean($(element).text());
      if (text.length > 600 || suspicious.test(text)) return;
      // Solo extraer horarios explícitos y simples, sin excepciones de días o temporadas.
      if (
        /lunes|martes|miercoles|miércoles|jueves|viernes|sabado|sábado|domingo|weekend|monday|tuesday|temporada|festivo/i.test(
          text,
        )
      )
        return;
      if (/desayuno|breakfast/i.test(text)) {
        const range = text.match(
          new RegExp(
            `(?:de|from|entre)\\s*${clock}\\s*(?:h(?:oras?)?\\s*)?(?:a|hasta|to|and|[-–])\\s*${clock}`,
            "i",
          ),
        );
        if (range) {
          add("breakfastStart", formatTime(range[1], range[2]), text);
          add("breakfastEnd", formatTime(range[3], range[4]), text);
        }
        const location = text.match(
          /(?:se sirve|servido|served)\s+(?:en|in)\s+([^.;]{3,120})/i,
        );
        if (location) add("breakfastLocation", location[1], text);
      }
      for (const [id, pattern] of [
        [
          "checkIn",
          /(?:check[ -]?in|entrada)\s*(?::|a partir de|desde|from|after)\s*(\d{1,2}):(\d{2})/i,
        ],
        [
          "checkOut",
          /(?:check[ -]?out|salida)\s*(?::|hasta|antes de(?: las)?|before|until)\s*(\d{1,2}):(\d{2})/i,
        ],
      ] as const) {
        const match = text.match(pattern);
        if (match) add(id, formatTime(match[1], match[2]), text);
      }
      if (text.length <= 200) {
        if (
          /no (?:disponemos|disponible|hay|ofrecemos).{0,20}(?:parking|aparcamiento)|no (?:parking|car park)/i.test(
            text,
          )
        )
          add("parkingAvailable", "no", text);
        else if (
          /(?:disponemos de|contamos con|hay|ofrecemos)\s+(?:un\s+)?(?:parking|aparcamiento)|(?:parking|aparcamiento)\s+(?:privado|propio|disponible)/i.test(
            text,
          )
        )
          add("parkingAvailable", "yes", text);
        if (
          /no (?:hay|disponemos de|ofrecemos)\s+wi[ -]?fi|no wi[ -]?fi/i.test(
            text,
          )
        )
          add("wifiAvailable", "no", text);
        else if (
          /wi[ -]?fi\s+(?:gratis|gratuit[oa]|disponible|free)|(?:ofrecemos|hay)\s+wi[ -]?fi|free wi[ -]?fi/i.test(
            text,
          )
        )
          add("wifiAvailable", "yes", text);
      }
    });
  const links = new Set<string>();
  if (!/nofollow/i.test($('meta[name="robots"]').attr("content") ?? "")) {
    $("a[href]").each((_index, element) => {
      if (/nofollow/i.test($(element).attr("rel") ?? "")) return;
      try {
        const target = new URL($(element).attr("href")!, url);
        target.hash = "";
        if (
          ["http:", "https:"].includes(target.protocol) &&
          hostKey(target.hostname) === hostKey(new URL(url).hostname) &&
          samePropertyPath(target, new URL(propertyUrl)) &&
          pagePriority(target.href, propertyUrl, $(element).text()) >= 40 &&
          !target.search &&
          !/\.(?:pdf|jpg|jpeg|png|gif|webp|svg|zip|mp4|css|js|xml)$/i.test(
            target.pathname,
          )
        )
          links.add(target.href);
      } catch {
        /* Enlace no válido. */
      }
    });
  }
  return { proposals, links: [...links].slice(0, 150) };
}

export function combineProposals(
  target: Proposals,
  addition: Proposals,
): Proposals {
  for (const [id, candidates] of Object.entries(addition) as [
    FieldId,
    Proposals[FieldId],
  ][]) {
    const list = (target[id] ??= []);
    for (const candidate of candidates ?? []) {
      const existing = list.find(
        (item) =>
          candidateKey(id, item.value) === candidateKey(id, candidate.value),
      );
      if (existing)
        existing.sources = limitSources([
          ...existing.sources,
          ...candidate.sources,
        ]);
      else if (list.length < 5) list.push(candidate);
    }
  }
  return target;
}
