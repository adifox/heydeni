import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import ipaddr from "ipaddr.js";

export const USER_AGENT = "HeyDeniBot/0.1";
export class ImportError extends Error {}
export type Address = { address: string; family: number };
export type PageResponse = {
  url: string;
  status: number;
  contentType: string;
  body: Buffer;
  location?: string;
};
export type Downloader = (
  url: string,
  signal: AbortSignal,
  beforeRequest?: (url: URL) => Promise<void>,
) => Promise<PageResponse>;

export function isPublicAddress(address: string) {
  try {
    const parsed = ipaddr.parse(address);
    // Rechazar también IPv4 mapeadas, NAT64, multicast, reservadas y redes especiales.
    return parsed.range() === "unicast";
  } catch {
    return false;
  }
}
export function hostKey(host: string) {
  return host
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^www\./, "");
}
export function samePropertyPath(target: URL, property: URL) {
  const root = property.pathname.replace(/\/+$/, "") || "/";
  return (
    hostKey(target.hostname) === hostKey(property.hostname) &&
    (root === "/" ||
      target.pathname.replace(/\/+$/, "") === root ||
      target.pathname.startsWith(`${root}/`))
  );
}
export function publicUrl(raw: string, allowedHost?: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ImportError("La dirección de la web no es válida.");
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (
    raw.length > 2048 ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    (url.port && !["80", "443"].includes(url.port)) ||
    hostname === "localhost" ||
    /\.(local|localhost|internal|test|invalid)$/.test(hostname) ||
    (isIP(hostname) && !isPublicAddress(hostname)) ||
    (allowedHost && hostKey(hostname) !== hostKey(allowedHost))
  ) {
    throw new ImportError(
      "Solo se puede importar la web pública del hotel, sin credenciales ni destinos internos.",
    );
  }
  url.hash = "";
  return url;
}
export async function resolvePublicAddress(
  hostname: string,
  resolver: (hostname: string) => Promise<Address[]> = (host) =>
    lookup(host, { all: true, verbatim: true }),
): Promise<Address> {
  const host = hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host)
    ? [{ address: host, family: isIP(host) }]
    : await resolver(host);
  if (
    !addresses.length ||
    addresses.some((address) => !isPublicAddress(address.address))
  ) {
    throw new ImportError(
      "La web resuelve a una dirección de red no permitida.",
    );
  }
  return addresses[0];
}

function requestPinned(
  url: URL,
  pinned: Address,
  signal: AbortSignal,
): Promise<PageResponse> {
  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      {
        method: "GET",
        agent: false,
        signal,
        family: pinned.family,
        // Conectar a la IP ya validada. El hostname original sigue usándose en Host y TLS/SNI.
        lookup: (_host, _options, callback) =>
          callback(null, pinned.address, pinned.family),
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.8",
          "Accept-Encoding": "identity",
        },
        maxHeaderSize: 16384,
      },
      (response) => {
        let wireBytes = 0;
        response.on("data", (part: Buffer) => {
          wireBytes += part.length;
          if (wireBytes > 2 * 1024 * 1024)
            request.destroy(
              new ImportError("Una página supera el límite de descarga."),
            );
        });
        const encoding = response.headers["content-encoding"]?.toLowerCase();
        const decoder =
          encoding === "gzip"
            ? createGunzip()
            : encoding === "br"
              ? createBrotliDecompress()
              : encoding === "deflate"
                ? createInflate()
                : null;
        if (
          encoding &&
          !["identity", "gzip", "br", "deflate"].includes(encoding)
        ) {
          response.destroy();
          reject(
            new ImportError("La web utiliza una codificación no compatible."),
          );
          return;
        }
        const stream = decoder ? response.pipe(decoder) : response;
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on("data", (part: Buffer) => {
          size += part.length;
          if (size > 2 * 1024 * 1024) {
            stream.destroy(
              new ImportError("Una página supera el límite de contenido."),
            );
            request.destroy();
            return;
          }
          chunks.push(part);
        });
        stream.once("error", reject);
        response.once("error", reject);
        stream.once("end", () =>
          resolve({
            url: url.href,
            status: response.statusCode ?? 0,
            contentType: response.headers["content-type"] ?? "",
            body: Buffer.concat(chunks),
            location: response.headers.location,
          }),
        );
      },
    );
    request.once("error", reject);
    request.end();
  });
}

export function createSafeDownloader(
  startUrl: string,
  dependencies = { resolve: resolvePublicAddress, request: requestPinned },
): Downloader {
  const allowedHost = publicUrl(startUrl).hostname;
  return async (raw, parentSignal, beforeRequest) => {
    let url = publicUrl(raw, allowedHost);
    const signal = AbortSignal.any([parentSignal, AbortSignal.timeout(8000)]);
    for (let redirects = 0; redirects <= 3; redirects++) {
      signal.throwIfAborted();
      if (beforeRequest) await beforeRequest(url);
      const pinned = await Promise.race([
        dependencies.resolve(url.hostname),
        new Promise<never>((_resolve, reject) => {
          signal.addEventListener(
            "abort",
            () =>
              reject(
                new ImportError("La web ha tardado demasiado en responder."),
              ),
            { once: true },
          );
        }),
      ]);
      signal.throwIfAborted();
      const response = await dependencies.request(url, pinned, signal);
      if (![301, 302, 303, 307, 308].includes(response.status)) return response;
      if (!response.location || redirects === 3)
        throw new ImportError("La web contiene demasiadas redirecciones.");
      const next = publicUrl(new URL(response.location, url).href, allowedHost);
      if (url.protocol === "https:" && next.protocol !== "https:")
        throw new ImportError("La web redirige a una conexión no segura.");
      url = next;
    }
    throw new ImportError("No se ha podido descargar la página.");
  };
}
