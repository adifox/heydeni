// El modo local solo admite proyectos demo y emuladores en loopback.
export function localConfig(
  env: Record<string, string | undefined> = process.env,
) {
  const projectId = env.FIREBASE_PROJECT_ID;
  const authHost = env.FIREBASE_AUTH_EMULATOR_HOST;
  const firestoreHost = env.FIRESTORE_EMULATOR_HOST;
  const origin = env.APP_ORIGIN;
  const loopback = /^127\.0\.0\.1:\d{2,5}$/;
  if (
    (env.FIREBASE_MODE && env.FIREBASE_MODE !== "emulator") ||
    env.VERCEL === "1" ||
    !projectId?.startsWith("demo-") ||
    !authHost ||
    !loopback.test(authHost) ||
    !firestoreHost ||
    !loopback.test(firestoreHost) ||
    !origin ||
    !/^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(origin)
  ) {
    throw new Error(
      "Configuración local incompleta. Inicia la app con npm run dev. Solo se admiten emuladores en 127.0.0.1 y proyectos demo-.",
    );
  }
  return { projectId, authHost, firestoreHost, origin };
}

// El servidor solo escucha en loopback. Admitir los dos nombres locales habituales,
// siempre con el protocolo y puerto configurados, sin confiar en Host/forwarded headers.
export function isAllowedLocalOrigin(
  origin: string | null,
  configuredOrigin: string,
) {
  const alias = new URL(configuredOrigin);
  alias.hostname = "localhost";
  return origin === configuredOrigin || origin === alias.origin;
}
