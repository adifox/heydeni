import { describe, expect, it } from "vitest";
import { isAllowedLocalOrigin, localConfig } from "../../src/lib/local-config";
import { appConfig, firebaseAuthEndpoint, isAllowedAppOrigin, webImportEnabled } from "../../src/lib/app-config";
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
    { ...config, FIREBASE_MODE: "cloud" },
    { ...config, VERCEL: "1" },
  ])("rechaza configuración incompleta o remota", (env) =>
    expect(() => localConfig(env)).toThrow(),
  );
});
describe("conexión de la preview con Firebase cloud", () => {
  const cloud = {
    FIREBASE_MODE: "cloud",
    FIREBASE_PROJECT_ID: "heydeni-staging-example",
    FIREBASE_WEB_API_KEY: "test-key-not-a-credential",
    APP_ORIGIN: "https://preview.example.test",
  };
  it("activa la importación cloud solo con el interruptor explícito", () => {
    expect(webImportEnabled(config)).toBe(true);
    expect(webImportEnabled(cloud)).toBe(false);
    expect(webImportEnabled({ ...cloud, CLOUD_WEB_IMPORT_ENABLED: "true" })).toBe(true);
  });
  it("usa el endpoint HTTPS de Firebase y limita los cambios al origen configurado", () => {
    const settings = appConfig(cloud);
    expect(settings.mode).toBe("cloud");
    const endpoint = new URL(firebaseAuthEndpoint(settings, "signInWithPassword"));
    expect(endpoint.origin).toBe("https://identitytoolkit.googleapis.com");
    expect(endpoint.pathname).toBe("/v1/accounts:signInWithPassword");
    expect(endpoint.searchParams.get("key")).toBe(cloud.FIREBASE_WEB_API_KEY);
    expect(isAllowedAppOrigin(cloud.APP_ORIGIN, settings)).toBe(true);
    expect(isAllowedAppOrigin("https://unrelated.example.test", settings)).toBe(false);
    expect(isAllowedAppOrigin("http://localhost:3000", settings)).toBe(false);
    expect(firebaseAuthEndpoint(appConfig(config), "signUp"))
      .toBe("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=local-demo-key");
  });
  it.each([
    { FIREBASE_MODE: undefined },
    { FIREBASE_AUTH_EMULATOR_HOST: config.FIREBASE_AUTH_EMULATOR_HOST },
    { FIRESTORE_EMULATOR_HOST: config.FIRESTORE_EMULATOR_HOST },
    { FIREBASE_PROJECT_ID: "demo-heydeni" },
    { FIREBASE_WEB_API_KEY: undefined },
    { APP_ORIGIN: "http://preview.example.test" },
    { APP_ORIGIN: "https://preview.example.test/onboarding" },
    { APP_ORIGIN: "https://localhost" },
    { HEYDENI_TEST: "1" },
    { NODE_ENV: "test" },
  ])("rechaza opciones que mezclarían entornos o dejarían una configuración incompleta", (variables) => {
    expect(() => appConfig({ ...cloud, ...variables })).toThrow();
  });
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
