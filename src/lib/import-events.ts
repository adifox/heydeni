import "server-only";
import type { IncomingHttpHeaders } from "node:http";
import { firebase } from "./firebase";
import { processOneImport } from "./import-jobs";

export async function importEventStatus(headers: IncomingHttpHeaders, projectId: string) {
  if (
    headers["ce-specversion"] !== "1.0" ||
    headers["ce-type"] !== "google.cloud.firestore.document.v1.created" ||
    headers["ce-source"] !== `//firestore.googleapis.com/projects/${projectId}/databases/(default)`
  ) return 204;

  const document = headers["ce-document"];
  const subject = headers["ce-subject"];
  const path = typeof document === "string" ? document
    : typeof subject === "string" ? subject.replace(/^documents\//, "") : "";
  const jobId = /^imports\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(path)?.[1];
  if (!jobId) return 204;

  try {
    if (await processOneImport(undefined, jobId)) return 204;
    const snapshot = await firebase().db.collection("imports").doc(jobId).get();
    // Keep the event eligible for redelivery while a different invocation has the lease.
    const status = snapshot.get("status");
    return status === "queued" || status === "running" ? 503 : 204;
  } catch {
    // An infrastructure failure must be retried without logging source data.
    return 503;
  }
}
