import { isAllowedLocalOrigin, localConfig } from "./local-config";

type Env = Record<string, string | undefined>;

export function cloudFirebaseProjectId(env: Env) {
  const projectId = env.FIREBASE_PROJECT_ID;
  if (
    !projectId || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) ||
    projectId.startsWith("demo-") ||
    env.HEYDENI_TEST === "1" ||
    env.NODE_ENV === "test" ||
    env.FIREBASE_AUTH_EMULATOR_HOST ||
    env.FIRESTORE_EMULATOR_HOST
  ) throw new Error("Configuración de Firebase incompatible con el modo cloud.");
  return projectId;
}

export function appConfig(env: Env = process.env) {
  if (!env.FIREBASE_MODE || env.FIREBASE_MODE === "emulator") {
    return { mode: "emulator" as const, ...localConfig(env) };
  }
  if (env.FIREBASE_MODE !== "cloud")
    throw new Error("Configuración de Firebase incompatible con la app web.");
  const projectId = cloudFirebaseProjectId(env);
  const apiKey = env.FIREBASE_WEB_API_KEY?.trim();
  const origin = env.APP_ORIGIN;
  const url = URL.parse(origin ?? "");
  if (
    !apiKey || !url || url.protocol !== "https:" || url.origin !== origin ||
    url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]"
  ) throw new Error("El modo cloud requiere un proyecto Firebase real, su clave web y un origen HTTPS.");

  return { mode: "cloud" as const, projectId, apiKey, origin: url.origin };
}

export function webImportEnabled(env: Env = process.env) {
  return appConfig(env).mode === "emulator" || env.CLOUD_WEB_IMPORT_ENABLED === "true";
}

export function isAllowedAppOrigin(origin: string | null, config: ReturnType<typeof appConfig>) {
  return config.mode === "emulator"
    ? isAllowedLocalOrigin(origin, config.origin)
    : origin === config.origin;
}

export function firebaseAuthEndpoint(
  config: ReturnType<typeof appConfig>,
  method: "signUp" | "signInWithPassword" | "sendOobCode",
) {
  const identityToolkit = "identitytoolkit.googleapis.com";
  const base = config.mode === "emulator"
    ? `http://${config.authHost}/${identityToolkit}`
    : `https://${identityToolkit}`;
  const url = new URL(`${base}/v1/accounts:${method}`);
  url.searchParams.set("key", config.mode === "emulator" ? "local-demo-key" : config.apiKey);
  return url.href;
}
