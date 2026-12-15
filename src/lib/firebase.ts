import "server-only";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { appConfig } from "./app-config";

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
  const { mode, projectId } = appConfig();
  const name = `heydeni-${mode}-${projectId}`;
  const app = getApps().find((candidate) => candidate.name === name) ??
    initializeApp({
      projectId,
      ...(mode === "cloud" ? { credential: cloudCredential(projectId) } : {}),
    }, name);
  return { auth: getAuth(app), db: getFirestore(app) };
}
