import { describe, expect, it } from "vitest";
import { isAllowedLocalOrigin, localConfig } from "../../src/lib/local-config";
import {
  hotelSchema,
  hotelRegistrationSchema,
  hotelUpdateSchema,
} from "../../src/lib/contracts";
import {
  emptyInformation,
  saveInformationSchema,
} from "../../src/lib/information";

const config = {
  FIREBASE_PROJECT_ID: "demo-heydeni",
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
  FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
  APP_ORIGIN: "http://127.0.0.1:3000",
};
describe("modo local: sin acceso accidental a proveedores reales", () => {
  it("acepta configuración local completa", () =>
    expect(localConfig(config).projectId).toBe("demo-heydeni"));
  it.each([
    {},
    { ...config, FIREBASE_PROJECT_ID: "real-project" },
    { ...config, FIREBASE_AUTH_EMULATOR_HOST: "external.example.test:9099" },
    { ...config, FIRESTORE_EMULATOR_HOST: undefined },
    { ...config, APP_ORIGIN: "https://real.example.test" },
  ])("rechaza configuración incompleta o remota", (env) =>
    expect(() => localConfig(env)).toThrow(),
  );
});
describe("orígenes locales permitidos sin ampliar el acceso externo", () => {
  it.each(["http://127.0.0.1:3000", "http://localhost:3000"])(
    "acepta %s en el puerto configurado",
    (origin) =>
      expect(isAllowedLocalOrigin(origin, config.APP_ORIGIN)).toBe(true),
  );
  it.each([
    null,
    "null",
    "https://other.example.test",
    "http://localhost:3100",
    "http://127.0.0.1:3100",
    "https://localhost:3000",
    "http://localhost.example.test:3000",
    "http://localhost:3000/",
  ])("rechaza el origen %s", (origin) =>
    expect(isAllowedLocalOrigin(origin, config.APP_ORIGIN)).toBe(false),
  );
});
describe("datos del cliente", () => {
  const input = {
    name: "Hotel A",
    website: "https://a.example.test",
    receptionEmail: "recepcion@a.example.test",
  };
  it("permite el alta y el cambio de web sin inventar nombre ni contacto", () => {
    expect(hotelRegistrationSchema.parse({ website: input.website })).toEqual({
      website: input.website,
      name: "",
      receptionEmail: "",
    });
    expect(hotelUpdateSchema.parse({ website: input.website })).toEqual({
      website: input.website,
    });
    expect(
      hotelRegistrationSchema.safeParse({
        website: input.website,
        ownerId: "other",
      }).success,
    ).toBe(false);
    expect(
      hotelUpdateSchema.safeParse({ website: input.website, ownerId: "other" })
        .success,
    ).toBe(false);
    expect(
      hotelRegistrationSchema.safeParse({ ...input, receptionEmail: "invalid" })
        .success,
    ).toBe(false);
  });
  it("no admite propietario ni tenant concedidos por el cliente", () => {
    expect(hotelSchema.safeParse({ ...input, ownerId: "other" }).success).toBe(
      false,
    );
    expect(
      saveInformationSchema.safeParse({
        revision: 0,
        values: emptyInformation(),
        hotelId: "other",
      }).success,
    ).toBe(false);
  });
  it.each([
    "javascript:alert(1)",
    "file:///private/file",
    "https://user:secret@example.test",
  ])("rechaza URL no válida %s", (website) => {
    expect(hotelSchema.safeParse({ ...input, website }).success).toBe(false);
  });
});
