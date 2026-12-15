import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  applicationDefault: vi.fn(),
  cert: vi.fn(),
  initializeApp: vi.fn(),
  createSessionCookie: vi.fn(),
  setCookie: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("firebase-admin/app", () => ({
  applicationDefault: mocks.applicationDefault,
  cert: mocks.cert,
  getApps: () => [],
  initializeApp: mocks.initializeApp,
}));
vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({ createSessionCookie: mocks.createSessionCookie }),
}));
vi.mock("firebase-admin/firestore", () => ({ getFirestore: () => ({}) }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ set: mocks.setCookie }),
}));

import { authRequest, startSession } from "../../src/lib/auth";
import { firebase, importWorkerConfig } from "../../src/lib/firebase";

const projectId = "heydeni-staging-example";
const account = {
  type: "service_account",
  project_id: projectId,
  client_email: "backend@example.test",
  private_key: "fixture-without-real-credential",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("HEYDENI_TEST", undefined);
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("FIREBASE_MODE", "cloud");
  vi.stubEnv("FIREBASE_PROJECT_ID", projectId);
  vi.stubEnv("FIREBASE_WEB_API_KEY", "fixture-key");
  vi.stubEnv("FIREBASE_SERVICE_ACCOUNT_JSON", JSON.stringify(account));
  vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", undefined);
  vi.stubEnv("FIRESTORE_EMULATOR_HOST", undefined);
  vi.stubEnv("APP_ORIGIN", "https://preview.example.test");
  mocks.createSessionCookie.mockResolvedValue("fixture-cookie");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("sesiones de Firebase en la preview", () => {
  it("usa las credenciales del proyecto para iniciar una sesión HTTPS", async () => {
    mocks.fetch.mockResolvedValue(Response.json({ idToken: "fixture-token", localId: "uid" }));
    const result = await authRequest("signInWithPassword", {});
    await startSession(result.idToken);
    expect(mocks.cert).toHaveBeenCalledWith(
      { projectId, clientEmail: account.client_email, privateKey: account.private_key },
    );
    expect(mocks.fetch).toHaveBeenCalledWith(
      "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fixture-key",
      expect.objectContaining({ method: "POST" }),
    );
    expect(mocks.setCookie).toHaveBeenCalledWith("heydeni_session", "fixture-cookie",
      expect.objectContaining({ httpOnly: true, secure: true, sameSite: "strict", path: "/" }),
    );
  });

  it("rechaza credenciales de otro proyecto antes de crear cuentas", async () => {
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT_JSON", JSON.stringify({ ...account, project_id: "another-project" }));
    await expect(authRequest("signUp", {})).rejects.toThrow("FIREBASE_SERVICE_ACCOUNT_JSON");
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.cert).not.toHaveBeenCalled();
  });

  it("conserva la sesión en HTTP de loopback para los emuladores", async () => {
    vi.stubEnv("FIREBASE_MODE", "emulator");
    vi.stubEnv("FIREBASE_PROJECT_ID", "demo-heydeni");
    vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099");
    vi.stubEnv("FIRESTORE_EMULATOR_HOST", "127.0.0.1:8080");
    vi.stubEnv("APP_ORIGIN", "http://127.0.0.1:3000");
    await startSession("fixture-token");
    expect(mocks.setCookie).toHaveBeenCalledWith("heydeni_session", "fixture-cookie",
      expect.objectContaining({ httpOnly: true, secure: false, sameSite: "strict" }),
    );
    expect(mocks.cert).not.toHaveBeenCalled();
  });
});

describe("identidad de servicio del importador cloud", () => {
  it("conecta a Firestore sin usar la clave web ni el JSON de Vercel", () => {
    vi.stubEnv("FIREBASE_MODE", "import-worker");
    vi.stubEnv("K_SERVICE", "heydeni-imports");
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT_JSON", undefined);
    vi.stubEnv("GOOGLE_APPLICATION_CREDENTIALS", undefined);
    vi.stubEnv("FIREBASE_WEB_API_KEY", undefined);
    vi.stubEnv("APP_ORIGIN", undefined);
    firebase();
    expect(mocks.applicationDefault).toHaveBeenCalledOnce();
    expect(mocks.cert).not.toHaveBeenCalled();
  });

  it.each([
    { K_SERVICE: undefined },
    { VERCEL: "1" },
    { FIREBASE_PROJECT_ID: "demo-heydeni" },
    { FIREBASE_SERVICE_ACCOUNT_JSON: "{}" },
    { FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080" },
    { NODE_ENV: "test" },
  ])("rechaza el modo worker fuera de su entorno", (overrides) => {
    expect(() => importWorkerConfig({
      FIREBASE_MODE: "import-worker",
      FIREBASE_PROJECT_ID: projectId,
      K_SERVICE: "heydeni-imports",
      ...overrides,
    })).toThrow();
  });
});
