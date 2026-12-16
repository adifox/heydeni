import robotsParser from "robots-parser";
import { combineProposals, extractPage } from "./extract";
import {
  createSafeDownloader,
  ImportError,
  publicUrl,
  samePropertyPath,
  USER_AGENT,
  type Downloader,
} from "./network";
import type { Proposals } from "../information";
import { setTimeout as sleep } from "node:timers/promises";
import { type SourceDocument } from "./documents";
import { extractHotelContent, combineKnowledgeItems } from "./content";
import { pagePriority } from "./priorities";
import { extractCoverImage } from "./cover";
import type { KnowledgeItem } from "../information-items";

export type ImportResult = {
  proposals: Proposals;
  pagesRead: number;
  warnings: string[];
  coverImageUrl?: string;
  items?: KnowledgeItem[];
  coverage?: {
    itemsFound: number;
    faqFound: number;
    pagesForAI: number;
    pagesRead: number;
    omittedAICharacters: number;
  };
  extraction?: {
    mode: "rules" | "ai" | "rules_fallback";
    inputTokens: number | null;
    outputTokens: number | null;
  };
};
export async function crawlHotel(
  startUrl: string,
  download: Downloader = createSafeDownloader(startUrl),
  onDocument?: (document: SourceDocument) => void,
): Promise<ImportResult> {
  const start = publicUrl(startUrl);
  const deadline = AbortSignal.timeout(45000);
  const result: ImportResult = {
    proposals: {},
    pagesRead: 0,
    warnings: [],
    items: [],
  };
  const robots = new Map<string, ReturnType<typeof robotsParser>>();
  let totalBytes = 0;
  async function rulesFor(url: URL) {
    const cached = robots.get(url.origin);
    if (cached) return cached;
    const location = new URL("/robots.txt", url).href;
    const response = await download(location, deadline);
    totalBytes += response.body.length;
    if (![200, 404, 410].includes(response.status))
      throw new ImportError(
        "No se ha podido comprobar el permiso de rastreo de la web. Puedes completar la ficha manualmente.",
      );
    const rules = robotsParser(
      location,
      response.status === 200 ? response.body.toString("utf8") : "",
    );
    robots.set(url.origin, rules);
    return rules;
  }
  const queue = [{ url: start.href, depth: 0 }];
  const visited = new Set<string>();
  const queued = new Set<string>([start.href]);
  while (queue.length && result.pagesRead < 15 && visited.size < 30) {
    if (deadline.aborted || totalBytes > 6 * 1024 * 1024) {
      result.warnings.push(
        "Se ha alcanzado el límite de tiempo o descarga. Revisa los datos que no se hayan encontrado.",
      );
      break;
    }
    queue.sort(
      (a, b) =>
        pagePriority(b.url, start.href) - pagePriority(a.url, start.href),
    );
    const item = queue.shift()!;
    if (visited.has(item.url)) continue;
    visited.add(item.url);
    try {
      const url = publicUrl(item.url, start.hostname);
      if (!samePropertyPath(url, start)) continue;
      const rules = await rulesFor(url);
      if (rules.isAllowed(url.href, USER_AGENT) === false) {
        if (!result.pagesRead)
          throw new ImportError(
            "La web no permite rastrear esta dirección. Puedes completar la ficha manualmente.",
          );
        continue;
      }
      const delay = Math.max(
        250,
        (rules.getCrawlDelay(USER_AGENT) ?? 0) * 1000,
      );
      if (delay > 10000)
        throw new ImportError(
          "La web requiere un intervalo de rastreo superior al permitido en esta prueba.",
        );
      if (result.pagesRead) await sleep(delay, undefined, { signal: deadline });
      const response = await download(url.href, deadline, async (target) => {
        if (!samePropertyPath(target, start))
          throw new ImportError(
            "La web redirige fuera de la página de este hotel.",
          );
        if (
          (await rulesFor(target)).isAllowed(target.href, USER_AGENT) === false
        )
          throw new ImportError(
            "La web no permite importar la página de destino.",
          );
      });
      const finalUrl = publicUrl(response.url, start.hostname);
      if (!samePropertyPath(finalUrl, start))
        throw new ImportError(
          "La página de destino no corresponde a este hotel.",
        );
      if (
        (await rulesFor(finalUrl)).isAllowed(finalUrl.href, USER_AGENT) ===
        false
      )
        throw new ImportError(
          "La web no permite importar la página de destino.",
        );
      totalBytes += response.body.length;
      if (response.status !== 200) {
        if (!result.pagesRead)
          throw new ImportError(
            "La web no está accesible o está bloqueando la importación. Puedes introducir los datos manualmente.",
          );
        result.warnings.push(
          "No se han podido leer algunas páginas enlazadas.",
        );
        continue;
      }
      if (
        !/^(text\/html|application\/xhtml\+xml)\b/i.test(response.contentType)
      ) {
        if (!result.pagesRead)
          throw new ImportError(
            "Esta dirección no contiene HTML compatible. Los PDF y las webs que requieren navegador pueden completarse manualmente.",
          );
        continue;
      }
      if (visited.has(finalUrl.href) && finalUrl.href !== item.url) continue;
      visited.add(finalUrl.href);
      queued.add(finalUrl.href);
      result.pagesRead++;
      if (item.depth === 0) {
        const image = extractCoverImage(response.body, finalUrl.href, start.href);
        if (image) result.coverImageUrl = image;
      }
      const content = extractHotelContent(
        response.body,
        finalUrl.href,
        start.href,
        result.pagesRead,
      );
      content.documents.forEach((document) => onDocument?.(document));
      const omitted =
        combineKnowledgeItems(result.items!, content.items) +
        content.omittedItems;
      if (omitted)
        result.warnings.push(
          "Parte de la información supera el límite de esta prueba y necesita revisión. No se ha recortado silenciosamente.",
        );
      const page = extractPage(
        response.body,
        finalUrl.href,
        new Date().toISOString(),
        start.href,
      );
      combineProposals(result.proposals, page.proposals);
      if (item.depth < 2) {
        const scored = page.links.filter(
          (link) =>
            samePropertyPath(new URL(link), start) &&
            pagePriority(link, start.href) >= 40 &&
            !queued.has(link),
        );
        queue.push(
          ...scored.slice(0, 30).map((link) => {
            queued.add(link);
            return { url: link, depth: item.depth + 1 };
          }),
        );
      }
    } catch (error) {
      if (!result.pagesRead) throw error;
      result.warnings.push(
        "La importación es parcial: alguna página no se ha podido consultar.",
      );
    }
  }
  if (!result.pagesRead)
    throw new ImportError(
      "No se han podido leer páginas de la web. Completa la información manualmente.",
    );
  if (!Object.keys(result.proposals).length)
    result.warnings.push(
      "No se han encontrado datos explícitos compatibles. Completa los campos manualmente.",
    );
  result.warnings = [...new Set(result.warnings)];
  // Estos campos quedan como índice breve compatible con la ficha antigua.
  // El detalle completo y sus condiciones se conservan en items.
  for (const [field, category] of [
    ["services", "service"],
    ["facilities", "facility"],
  ] as const) {
    const inventory = result.items!.filter(
      (item) => item.category === category,
    );
    if (!inventory.length) continue;
    const names: string[] = [];
    for (const item of inventory)
      if ([...names, item.title].join("; ").length <= 1400)
        names.push(item.title);
    result.proposals[field] = [
      {
        value: names.join("; "),
        sources: inventory.flatMap((item) => item.sources).slice(0, 3),
      },
    ];
  }
  result.coverage = {
    itemsFound: result.items!.length,
    faqFound: result.items!.filter((item) => item.category === "faq").length,
    pagesRead: result.pagesRead,
    pagesForAI: 0,
    omittedAICharacters: 0,
  };
  return result;
}
