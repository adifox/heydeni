import { loadBuffer } from "cheerio";
import robotsParser from "robots-parser";
import {
  createSafeDownloader,
  publicUrl,
  samePropertyPath,
  USER_AGENT,
  type Downloader,
} from "./network";

export function coverImageUrl(raw: string, base?: string): string | null {
  try {
    const url = publicUrl(base ? new URL(raw, base).href : raw);
    if (/\.(?:svg|ico)(?:$|\?)/i.test(url.href)) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function extractCoverImage(
  body: Buffer,
  pageUrl: string,
  propertyUrl = pageUrl,
): string | null {
  const $ = loadBuffer(body);
  const candidates: string[] = [];
  for (const selector of [
    'meta[property="og:image:secure_url"]',
    'meta[property="og:image"]',
    'meta[name="twitter:image"]',
    'meta[property="twitter:image"]',
  ]) {
    $(selector).each((_i, node) => {
      const value = $(node).attr("content");
      if (value) candidates.push(value);
    });
  }
  const visit = (value: unknown, depth = 0) => {
    if (!value || depth > 5) return;
    if (Array.isArray(value)) {
      value.slice(0, 30).forEach((item) => visit(item, depth + 1));
      return;
    }
    if (typeof value !== "object") return;
    const item = value as Record<string, unknown>;
    const declaredUrl = typeof item.url === "string" ? URL.parse(item.url, pageUrl) : undefined;
    if (
      /(?:Hotel|LodgingBusiness|Resort)/i.test(String(item["@type"])) &&
      (declaredUrl === undefined || (declaredUrl && samePropertyPath(declaredUrl, new URL(propertyUrl))))
    ) {
      const images = Array.isArray(item.image) ? item.image : [item.image];
      for (const image of images.slice(0, 10)) {
        if (typeof image === "string") candidates.push(image);
        else if (
          image &&
          typeof image === "object" &&
          "url" in image &&
          typeof image.url === "string"
        )
          candidates.push(image.url);
      }
    }
    visit(item["@graph"], depth + 1);
  };
  $('script[type="application/ld+json"]')
    .slice(0, 10)
    .each((_i, node) => {
      try {
        visit(JSON.parse($(node).text()));
      } catch {
        /* Marcado opcional. */
      }
    });
  $(
    'main img, [class*="hero"] img, [class*="slider"] img, [class*="carousel"] img, [class*="banner"] img',
  )
    .slice(0, 40)
    .each((_i, node) => {
      const image = $(node);
      if (Number(image.attr("width")) > 0 && Number(image.attr("width")) < 300)
        return;
      const value =
        image.attr("data-src") ||
        image.attr("data-lazy-src") ||
        image.attr("src");
      if (value) candidates.push(value);
    });
  for (const candidate of candidates) {
    if (
      /logo|favicon|placeholder|transparent|tracking|\/icons?\//i.test(
        candidate,
      )
    )
      continue;
    const url = coverImageUrl(candidate, pageUrl);
    if (url) return url;
  }
  return null;
}

// Solo la página del establecimiento y robots; sin IA ni descarga de la imagen remota.
export async function discoverHotelCover(
  website: string,
  injected?: Downloader,
): Promise<string | null> {
  if (
    !injected &&
    (process.env.HEYDENI_TEST === "1" || process.env.NODE_ENV === "test")
  )
    return null;
  try {
    const start = publicUrl(website);
    const download = injected ?? createSafeDownloader(website);
    const signal = AbortSignal.timeout(15000);
    const rules = new Map<string, ReturnType<typeof robotsParser>>();
    const allowed = async (target: URL) => {
      if (!samePropertyPath(target, start)) throw new Error("Fuera del hotel.");
      let policy = rules.get(target.origin);
      if (!policy) {
        const location = new URL("/robots.txt", target).href;
        const response = await download(location, signal);
        if (![200, 404, 410].includes(response.status))
          throw new Error("Sin permiso de rastreo.");
        policy = robotsParser(
          location,
          response.status === 200 ? response.body.toString("utf8") : "",
        );
        rules.set(target.origin, policy);
      }
      if (policy.isAllowed(target.href, USER_AGENT) === false)
        throw new Error("Rastreo no permitido.");
    };
    const page = await download(start.href, signal, allowed);
    await allowed(publicUrl(page.url, start.hostname));
    if (
      page.status !== 200 ||
      !/^(text\/html|application\/xhtml\+xml)\b/i.test(page.contentType)
    )
      return null;
    return extractCoverImage(page.body, page.url, start.href);
  } catch {
    return null;
  }
}
