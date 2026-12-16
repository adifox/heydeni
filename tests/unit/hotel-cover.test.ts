import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  documents: new Map<string, Record<string, unknown>>(),
  discover: vi.fn(),
  hotel: vi.fn(),
  appConfig: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/app-config", () => ({ appConfig: mocks.appConfig }));
vi.mock("../../src/lib/hotels", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/hotels")>()),
  hotelForUser: mocks.hotel,
}));
vi.mock("../../src/lib/importer/cover", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/importer/cover")>()),
  discoverHotelCover: mocks.discover,
}));
vi.mock("../../src/lib/firebase", () => {
  type Reference = {
    path: string;
    get: () => Promise<{ data: () => Record<string, unknown> | undefined }>;
    collection: (name: string) => { doc: (id: string) => Reference };
  };
  const ref = (path: string): Reference => ({
    path,
    get: async () => ({ data: () => mocks.documents.get(path) }),
    collection: (name) => ({ doc: (id) => ref(`${path}/${name}/${id}`) }),
  });
  return {
    firebase: () => ({
      db: {
        collection: (name: string) => ({
          doc: (id: string) => ref(`${name}/${id}`),
        }),
        runTransaction: async (body: (tx: unknown) => unknown) =>
          body({
            get: (target: Reference) => target.get(),
            set: (target: Reference, data: Record<string, unknown>) =>
              mocks.documents.set(target.path, data),
          }),
      },
    }),
  };
});
import { firebase } from "../../src/lib/firebase";
import { readHotelCover, saveHotelCover, saveImportedHotelCover } from "../../src/lib/hotel-cover";
const website = "https://hotel.example.com/hotel-a/";
const path = "hotels/hotel-a/appearance/cover";
beforeEach(() => {
  mocks.documents.clear();
  mocks.discover.mockReset();
  mocks.hotel.mockReset();
  mocks.appConfig.mockReturnValue({ mode: "emulator" });
  mocks.hotel.mockImplementation(async (uid, id) => {
    if (uid !== "owner-a" || id !== "hotel-a") throw new Error("FORBIDDEN");
    return { id, name: "Hotel A", website, ownerId: uid };
  });
  mocks.documents.set("hotels/hotel-a", { ownerId: "owner-a", website });
  mocks.documents.set("memberships/owner-a", { hotelId: "hotel-a" });
  mocks.discover.mockResolvedValue("https://cdn.example.com/a.jpg");
});
describe("foto aislada por hotel", () => {
  it("autoriza antes de leer, descargar o escribir para otro hotel", async () => {
    await expect(readHotelCover("owner-b", "hotel-a")).rejects.toThrow();
    await expect(
      saveHotelCover("owner-a", "hotel-b", "https://cdn.example.com/a.jpg"),
    ).rejects.toThrow();
    expect(mocks.discover).not.toHaveBeenCalled();
    expect(mocks.documents.has(path)).toBe(false);
  });
  it("descubre con la web del perfil autorizado y reutiliza la caché", async () => {
    const cover = await readHotelCover("owner-a", "hotel-a");
    expect(cover.imageUrl).toBe("https://cdn.example.com/a.jpg");
    await readHotelCover("owner-a", "hotel-a");
    expect(mocks.discover).toHaveBeenCalledExactlyOnceWith(website);
  });
  it("conserva una elección manual y permite quitarla", async () => {
    await saveHotelCover(
      "owner-a",
      "hotel-a",
      "https://cdn.example.com/manual.jpg",
    );
    expect((await readHotelCover("owner-a", "hotel-a")).imageUrl).toContain(
      "manual.jpg",
    );
    await saveHotelCover("owner-a", "hotel-a", null);
    expect((await readHotelCover("owner-a", "hotel-a")).imageUrl).toBeNull();
    expect(mocks.discover).not.toHaveBeenCalled();
  });
  it("en cloud permite una foto manual y omite el descubrimiento de la web", async () => {
    mocks.appConfig.mockReturnValue({ mode: "cloud" });
    expect(await readHotelCover("owner-a", "hotel-a")).toEqual({ imageUrl: null });
    await saveHotelCover("owner-a", "hotel-a", "https://cdn.example.com/manual.jpg");
    expect(await readHotelCover("owner-a", "hotel-a")).toEqual({
      imageUrl: "https://cdn.example.com/manual.jpg",
    });
    expect(mocks.discover).not.toHaveBeenCalled();
  });
  it("refresca una portada automática en cloud y respeta una portada manual", async () => {
    mocks.appConfig.mockReturnValue({ mode: "cloud" });
    mocks.documents.set(path, { imageUrl: "https://cdn.example.com/old.jpg", website, manual: false, expiresAt: 0 });
    expect(await readHotelCover("owner-a", "hotel-a")).toEqual({ imageUrl: "https://cdn.example.com/old.jpg" });
    const newImage = "https://cdn.example.com/new.jpg";
    const importCover = () => firebase().db.runTransaction((tx) => saveImportedHotelCover(tx, "hotel-a", website, newImage));
    await importCover();
    expect(await readHotelCover("owner-a", "hotel-a")).toEqual({ imageUrl: newImage });
    await saveHotelCover("owner-a", "hotel-a", null);
    await importCover();
    expect(await readHotelCover("owner-a", "hotel-a")).toEqual({ imageUrl: null });
    expect(mocks.discover).not.toHaveBeenCalled();
  });
  it("rechaza URL internas sin sobrescribir la foto guardada", async () => {
    await expect(
      saveHotelCover("owner-a", "hotel-a", "http://127.0.0.1/photo.jpg"),
    ).rejects.toThrow();
    expect(mocks.documents.has(path)).toBe(false);
  });
  it("no pisa una selección manual realizada durante la descarga", async () => {
    mocks.discover.mockImplementation(async () => {
      await saveHotelCover(
        "owner-a",
        "hotel-a",
        "https://cdn.example.com/manual.jpg",
      );
      return "https://cdn.example.com/automatic.jpg";
    });
    expect((await readHotelCover("owner-a", "hotel-a")).imageUrl).toContain(
      "manual.jpg",
    );
  });
  it("no guarda resultados si el hotel cambia de propietario durante la descarga", async () => {
    mocks.discover.mockImplementation(async () => {
      mocks.documents.set("hotels/hotel-a", { ownerId: "owner-b", website });
      return "https://cdn.example.com/a.jpg";
    });
    await expect(readHotelCover("owner-a", "hotel-a")).rejects.toThrow();
    expect(mocks.documents.has(path)).toBe(false);
  });
});
