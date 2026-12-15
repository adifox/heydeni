import "server-only";
import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { appConfig, cloudFirebaseProjectId } from "./app-config";

function cloudCredential(projectId: string) {
  try {
    const account = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON ?? "");
    if (
      account?.type !== "service_account" || account.project_id !== projectId ||
      typeof account.client_email !== "string" ||
      typeof account.private_key !== "string"
    ) throw new Error();
    return cert({ projectId, clientEmail: account.client_email, privateKey: account.private_key });
  } catch {
    throw new Error("Configura una cuenta de servicio del proyecto Firebase en FIREBASE_SERVICE_ACCOUNT_JSON.");
  }
}

export function firebase() {
  const { mode, projectId } = process.env.FIREBASE_MODE === "import-worker"
    ? importWorkerConfig()
    : appConfig();
  const name = `heydeni-${mode}-${projectId}`;
  const app = getApps().find((candidate) => candidate.name === name) ??
    initializeApp({
      projectId,
      ...(mode === "cloud" ? { credential: cloudCredential(projectId) } : {}),
      ...(mode === "import-worker" ? { credential: applicationDefault() } : {}),
    }, name);
  return { auth: getAuth(app), db: getFirestore(app) };
}

export function importWorkerConfig(env: Record<string, string | undefined> = process.env) {
  if (
    env.FIREBASE_MODE !== "import-worker" || !env.K_SERVICE || env.VERCEL ||
    env.FIREBASE_SERVICE_ACCOUNT_JSON || env.GOOGLE_APPLICATION_CREDENTIALS
  ) throw new Error("El importador cloud requiere la identidad de servicio de Cloud Run.");
  return { mode: "import-worker" as const, projectId: cloudFirebaseProjectId(env) };
}
