import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { loadEnvFile } from "node:process";

if (existsSync(".env.local")) loadEnvFile(".env.local");

// El script define destinos locales, no carga configuración de una cuenta cloud.
const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error("Puerto local no válido.");
const env = {
  ...process.env,
  FIREBASE_MODE: "emulator",
  FIREBASE_PROJECT_ID: "demo-heydeni",
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
  FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
  FIREBASE_EMULATORS_PATH: resolve(".local/emulators"),
  APP_ORIGIN: `http://127.0.0.1:${port}`,
  NEXT_TELEMETRY_DISABLED: "1",
  FIREBASE_CLI_DISABLE_TELEMETRY: "1",
};
if (existsSync(".local/java/Contents/Home"))
  env.JAVA_HOME = resolve(".local/java/Contents/Home");
if (env.JAVA_HOME) env.PATH = `${env.JAVA_HOME}/bin:${env.PATH}`;
const java = spawnSync("java", ["-version"], { env, encoding: "utf8" });
const version = `${java.stdout}${java.stderr}`.match(/version "(\d+)/)?.[1];
if (!version || Number(version) < 21) {
  console.error(
    "Firebase requiere Java 21+. Instala un JDK 21 y configura JAVA_HOME. Consulta README.md.",
  );
  process.exit(1);
}
mkdirSync(".local", { recursive: true });
const firebaseArgs = [
  "node_modules/firebase-tools/lib/bin/firebase.js",
  "emulators:start",
  "--only",
  "auth,firestore",
  "--project",
  "demo-heydeni",
];
if (process.env.HEYDENI_TEST !== "1") {
  firebaseArgs.push("--export-on-exit", ".local/data");
  if (existsSync(".local/data/firebase-export-metadata.json"))
    firebaseArgs.push("--import", ".local/data");
}
const children = [];
let stopping = false;
function signalTree(child, signal) {
  try {
    process.kill(process.platform === "win32" ? child.pid : -child.pid, signal);
  } catch {
    /* El grupo ya ha terminado. */
  }
}
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) signalTree(child, "SIGINT");
  const timer = setTimeout(() => {
    for (const child of children) signalTree(child, "SIGKILL");
    process.exit(code);
  }, 15000);
  Promise.all(
    children.map((child) =>
      child.exitCode !== null
        ? Promise.resolve()
        : new Promise((done) => child.once("exit", done)),
    ),
  ).then(() => {
    clearTimeout(timer);
    // Algunos hijos de Java sobreviven a la salida del CLI; cerrar solo nuestros grupos.
    for (const child of children) signalTree(child, "SIGTERM");
    setTimeout(() => {
      for (const child of children) signalTree(child, "SIGKILL");
      process.exit(code);
    }, 300);
  });
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop());
function launch(args) {
  const child = spawn(process.execPath, args, {
    env,
    stdio: "inherit",
    detached: process.platform !== "win32",
  });
  children.push(child);
  child.on("error", () => {
    console.error("No se ha podido iniciar un servicio local.");
    stop(1);
  });
  child.on("exit", (code) => {
    if (!stopping) stop(code ?? 1);
  });
  return child;
}
// Nunca reutilizar silenciosamente emuladores de otro proceso/proyecto.
for (const endpoint of ["http://127.0.0.1:9099", "http://127.0.0.1:8080"]) {
  try {
    await fetch(endpoint, { signal: AbortSignal.timeout(500) });
    console.error(
      `Ya hay un servicio en ${endpoint}. Detén el otro entorno antes de continuar.`,
    );
    process.exit(1);
  } catch {
    /* Puerto libre. */
  }
}
launch(firebaseArgs);
let ready = false;
for (let attempt = 0; attempt < 180 && !stopping; attempt++) {
  try {
    const response = await fetch("http://127.0.0.1:4400/emulators", {
      signal: AbortSignal.timeout(700),
    });
    const running = await response.json();
    if (running.auth && running.firestore) {
      // La API de Firestore debe aceptar peticiones, no basta con el registro del hub.
      await fetch("http://127.0.0.1:8080/", {
        signal: AbortSignal.timeout(700),
      });
      ready = true;
      break;
    }
  } catch {
    /* Esperar al arranque o la descarga inicial. */
  }
  await new Promise((done) => setTimeout(done, 1000));
}
if (!ready) {
  console.error("Los emuladores no han arrancado a tiempo.");
  stop(1);
} else {
  // En tests se inyectan descargas ficticias; nunca rastrear webs reales por defecto.
  if (process.env.HEYDENI_TEST !== "1") {
    launch([
      "--conditions=react-server",
      "--import",
      "tsx",
      "scripts/import-worker.ts",
    ]);
  }
  console.log(
    `\nHeyDeni local: ${env.APP_ORIGIN}\nSolo emuladores. Extracción IA: ${env.IMPORT_EXTRACTION_MODE === "openai" && env.ALLOW_PAID_AI_CALLS === "true" ? (env.IMPORT_AI_DAILY_CALL_LIMIT === "unlimited" ? "sin cupo diario (pruebas locales)" : "configurada con límites") : "desactivada"}.\n`,
  );
  launch([
    "node_modules/next/dist/bin/next",
    process.argv.includes("--production") ? "start" : "dev",
    "--hostname",
    "127.0.0.1",
    "--port",
    String(port),
  ]);
}
