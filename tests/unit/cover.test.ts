import { describe, expect, it, vi } from "vitest";
import {
  coverImageUrl,
  discoverHotelCover,
  extractCoverImage,
} from "../../src/lib/importer/cover";
import type { Downloader } from "../../src/lib/importer/network";
const website = "https://hotel.example.com/hotel-a/";
const extract = (html: string) => extractCoverImage(Buffer.from(html), website);
describe("foto de portada desde metadatos", () => {
  it("prefiere Open Graph y resuelve rutas relativas", () => {
    expect(
      extract(
        '<meta property="og:image" content="/photos/pool.jpg"><main><img src="other.jpg"></main>',
      ),
    ).toBe("https://hotel.example.com/photos/pool.jpg");
  });
  it("descarta logos, imágenes internas y esquemas no permitidos", () => {
    expect(
      extract(
        '<meta property="og:image" content="https://127.0.0.1/private.jpg"><meta property="og:image" content="/logo.png"><meta name="twitter:image" content="https://cdn.example.com/cover.webp">',
      ),
    ).toBe("https://cdn.example.com/cover.webp");
    for (const value of [
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "file:///tmp/a.jpg",
      "https://user:password@example.com/photo.jpg",
      "http://169.254.169.254/photo.jpg",
    ])
      expect(coverImageUrl(value)).toBeNull();
  });
  it("reconoce la imagen Hotel JSON-LD sin elegir imágenes de otras entidades", () => {
    expect(
      extract(
        '<script type="application/ld+json">{"@graph":[{"@type":"Organization","image":"/company.jpg"},{"@type":"Hotel","image":{"url":"/hotel.jpg"}}]}</script>',
      ),
    ).toBe("https://hotel.example.com/hotel.jpg");
  });
  it("utiliza fotos grandes de la cabecera y omite iconos", () => {
    expect(
      extract(
        '<main><img width="24" src="/small.png"><img data-src="/pool.jpg" src="/placeholder.png"></main>',
      ),
    ).toBe("https://hotel.example.com/pool.jpg");
  });
  it("devuelve vacío cuando no encuentra una foto apropiada", () => {
    expect(
      extract(
        '<script type="application/ld+json">malformed</script><img src="/company-logo.svg">',
      ),
    ).toBeNull();
  });
});
describe("descubrimiento acotado sin IA", () => {
  const fixture = (
    robots = "User-agent: *\nAllow: /",
    html = '<meta property="og:image" content="/hotel.jpg">',
  ) =>
    vi.fn<Downloader>(async (url, _signal, before) => {
      if (before) await before(new URL(url));
      return {
        url,
        status: 200,
        body: Buffer.from(url.endsWith("/robots.txt") ? robots : html),
        contentType: url.endsWith("/robots.txt") ? "text/plain" : "text/html",
      };
    });
  it("consulta robots y solo la página del establecimiento", async () => {
    const download = fixture();
    expect(await discoverHotelCover(website, download)).toBe(
      "https://hotel.example.com/hotel.jpg",
    );
    expect(download.mock.calls.map((args) => args[0])).toEqual([
      website,
      "https://hotel.example.com/robots.txt",
    ]);
  });
  it("respeta un bloqueo de robots sin leer la página", async () => {
    const download = fixture("User-agent: *\nDisallow: /hotel-a/");
    expect(await discoverHotelCover(website, download)).toBeNull();
    expect(download).toHaveBeenCalledTimes(2);
  });
  it("rechaza una redirección a la página de otro hotel", async () => {
    const download = fixture();
    const redirect: Downloader = async (url, signal, before) => {
      if (url === website && before)
        await before(new URL("https://hotel.example.com/hotel-b/"));
      return download(url, signal, before);
    };
    expect(await discoverHotelCover(website, redirect)).toBeNull();
    expect(download).not.toHaveBeenCalled();
  });
  it("no convierte un fallo de red en un fallo del dashboard", async () => {
    expect(
      await discoverHotelCover(website, async () => {
        throw new Error("unavailable");
      }),
    ).toBeNull();
  });
  it("no hace descargas reales por defecto en los tests", async () => {
    expect(await discoverHotelCover(website)).toBeNull();
  });
});
