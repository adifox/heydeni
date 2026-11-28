import "server-only";
import { randomUUID } from "node:crypto";
import { firebase } from "./firebase";
import { hotelForUser, membershipIncludesHotel } from "./hotels";
import { AppError } from "./contracts";
import { initialKnowledge, knowledgeRef } from "./knowledge";
import { mergeImport, type ImportJob, type Knowledge } from "./information";
import { type ImportResult } from "./importer/crawl";
import { extractHotelWebsite } from "./importer/pipeline";
import { ImportError, publicUrl } from "./importer/network";

export async function latestImport(
  uid: string,
  hotelId: string,
): Promise<ImportJob | null> {
  const hotel = await hotelForUser(uid, hotelId);
  const jobId = (hotel as typeof hotel & { importJobId?: string }).importJobId;
  if (!jobId) return null;
  const job = await firebase().db.collection("imports").doc(jobId).get();
  if (job.data()?.hotelId !== hotelId) return null;
  return job.data() as ImportJob;
}
export async function queueImport(
  uid: string,
  hotelId: string,
): Promise<ImportJob> {
  const hotel = await hotelForUser(uid, hotelId);
  const url = publicUrl(hotel.website).href;
  const { db } = firebase();
  return db.runTransaction(async (tx) => {
    const hotelRef = db.collection("hotels").doc(hotelId);
    const snapshot = await tx.get(hotelRef);
    const previousId = snapshot.data()?.importJobId as string | undefined;
    const previous = previousId
      ? ((await tx.get(db.collection("imports").doc(previousId))).data() as
          ImportJob | undefined)
      : undefined;
    if (previous && ["queued", "running"].includes(previous.status))
      throw new AppError(
        409,
        "Ya hay una importación en curso para este hotel.",
      );
    if (previous && Date.now() - Date.parse(previous.createdAt) < 60000)
      throw new AppError(
        429,
        "Espera un minuto antes de volver a importar la web.",
      );
    const knowledge = await tx.get(knowledgeRef(hotelId));
    const now = new Date().toISOString();
    const job: ImportJob = {
      aiRequested:
        process.env.IMPORT_EXTRACTION_MODE === "openai" &&
        process.env.ALLOW_PAID_AI_CALLS === "true" &&
        process.env.HEYDENI_TEST !== "1" &&
        process.env.NODE_ENV !== "test",
      id: randomUUID(),
      hotelId,
      requestedBy: uid,
      url,
      baseRevision: knowledge.data()?.revision ?? 0,
      status: "queued",
      attempts: 0,
      createdAt: now,
      updatedAt: now,
      leaseUntil: 0,
      leaseToken: null,
      pagesRead: 0,
      warnings: [],
      error: null,
      applied: false,
      proposals: {},
    };
    tx.create(db.collection("imports").doc(job.id), job);
    tx.update(hotelRef, { importJobId: job.id });
    return job;
  });
}
export async function processOneImport(
  run?: (url: string) => Promise<ImportResult>,
  jobId?: string,
): Promise<boolean> {
  const { db } = firebase();
  const query = jobId
    ? db.collection("imports").where("id", "==", jobId)
    : db.collection("imports").where("status", "in", ["queued", "running"]);
  const candidates = await query.limit(20).get();
  for (const candidate of candidates.docs) {
    const leaseToken = randomUUID();
    const claimed = await db.runTransaction(async (tx) => {
      const doc = await tx.get(candidate.ref);
      const job = doc.data() as ImportJob;
      if (
        !job ||
        !["queued", "running"].includes(job.status) ||
        (job.status === "running" && job.leaseUntil > Date.now())
      )
        return null;
      if (job.attempts >= 3) {
        tx.update(doc.ref, {
          status: "failed",
          error:
            "La importación se ha interrumpido varias veces. Puedes volver a intentarlo o completar la ficha manualmente.",
          leaseToken: null,
          updatedAt: new Date().toISOString(),
        });
        return null;
      }
      const next: ImportJob = {
        ...job,
        status: "running",
        attempts: job.attempts + 1,
        leaseToken,
        leaseUntil: Date.now() + 120000,
        updatedAt: new Date().toISOString(),
      };
      tx.update(doc.ref, next);
      return next;
    });
    if (!claimed) continue;
    try {
      const hotel = await hotelForUser(claimed.requestedBy, claimed.hotelId);
      const result = run
        ? await run(claimed.url)
        : await extractHotelWebsite(claimed.url, {
            hotelId: claimed.hotelId,
            hotelName: hotel.name,
            website: claimed.url,
            jobId: claimed.id,
            leaseToken,
            allowAI: claimed.aiRequested === true,
          });
      await db.runTransaction(async (tx) => {
        const doc = await tx.get(candidate.ref);
        if (
          doc.data()?.leaseToken !== leaseToken ||
          doc.data()?.hotelId !== claimed.hotelId
        )
          return;
        const info = await tx.get(knowledgeRef(claimed.hotelId));
        const currentHotel = await tx.get(
          db.collection("hotels").doc(claimed.hotelId),
        );
        const membership = await tx.get(
          db.collection("memberships").doc(claimed.requestedBy),
        );
        if (
          currentHotel.data()?.ownerId !== claimed.requestedBy ||
          !membershipIncludesHotel(membership.data(), claimed.hotelId)
        )
          throw new AppError(403, "Hotel no disponible.");
        const current = info.exists
          ? (info.data() as Knowledge)
          : initialKnowledge(hotel);
        const canApply =
          current.revision === claimed.baseRevision &&
          new URL(currentHotel.data()?.website as string).href === claimed.url;
        const warnings = [...result.warnings];
        if (canApply)
          tx.set(info.ref, {
            ...mergeImport(current, result.proposals, result.items),
            revision: current.revision + 1,
            updatedAt: new Date().toISOString(),
          });
        else
          warnings.push(
            "La ficha o su URL cambiaron durante la importación. Se han conservado tus cambios; vuelve a importar para revisar nuevas propuestas.",
          );
        tx.update(candidate.ref, {
          status: "completed",
          proposals: result.proposals,
          ...(result.items ? { items: result.items } : {}),
          ...(result.coverage ? { coverage: result.coverage } : {}),
          pagesRead: result.pagesRead,
          warnings,
          applied: canApply,
          ...(result.extraction ? { extraction: result.extraction } : {}),
          leaseToken: null,
          leaseUntil: 0,
          updatedAt: new Date().toISOString(),
        });
      });
    } catch (error) {
      const message =
        error instanceof ImportError
          ? error.message
          : "No se ha podido importar la web. Puedes volver a intentarlo o completar los campos manualmente.";
      await db.runTransaction(async (tx) => {
        const doc = await tx.get(candidate.ref);
        if (doc.data()?.leaseToken === leaseToken)
          tx.update(doc.ref, {
            status: "failed",
            error: message,
            leaseToken: null,
            leaseUntil: 0,
            updatedAt: new Date().toISOString(),
          });
      });
    }
    return true;
  }
  return false;
}
