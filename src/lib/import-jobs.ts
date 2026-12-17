import "server-only";
import { randomUUID } from "node:crypto";
import { firebase } from "./firebase";
import { hotelForUser, membershipIncludesHotel } from "./hotels";
import { AppError, type Hotel } from "./contracts";
import { initialKnowledge, knowledgeRef } from "./knowledge";
import { mergeWebImport, type ImportJob, type Knowledge } from "./information";
import { saveImportedHotelCover } from "./hotel-cover";
import { type ImportResult } from "./importer/crawl";
import { extractHotelWebsite } from "./importer/pipeline";
import { ImportError, publicUrl } from "./importer/network";

const CLOUD_IMPORT_TIMEOUT = 15 * 60_000;
const EXPIRED_IMPORT = {
  status: "failed",
  error: "La importación se ha interrumpido. Puedes reintentar o completar la ficha manualmente.",
  leaseUntil: 0,
  leaseToken: null,
} as const;

function isPending(job: ImportJob) {
  return job.status === "queued" || job.status === "running";
}

function isExpired(job: ImportJob, now: number) {
  return job.expiresAt !== undefined && job.expiresAt <= now;
}

export async function latestImport(
  uid: string,
  hotelId: string,
): Promise<ImportJob | null> {
  return readHotelImport(await hotelForUser(uid, hotelId));
}

/** Use a hotel already authorised by hotelForUser or ownedHotels. */
export async function readHotelImport(hotel: Hotel): Promise<ImportJob | null> {
  const jobId = hotel.importJobId;
  if (!jobId) return null;
  const job = (await firebase().db.collection("imports").doc(jobId).get()).data() as ImportJob | undefined;
  if (!job || job.hotelId !== hotel.id) return null;
  return isPending(job) && isExpired(job, Date.now()) ? { ...job, ...EXPIRED_IMPORT } : job;
}
export async function queueImport(
  uid: string,
  hotelId: string,
): Promise<ImportJob> {
  await hotelForUser(uid, hotelId);
  const cloud = process.env.FIREBASE_MODE === "cloud";
  const { db } = firebase();
  return db.runTransaction(async (tx) => {
    const hotelRef = db.collection("hotels").doc(hotelId);
    const snapshot = await tx.get(hotelRef);
    const hotel = snapshot.data();
    if (!hotel || hotel.ownerId !== uid) throw new AppError(404, "Hotel no disponible.");
    const url = publicUrl(hotel.website).href;
    const previousRef = hotel.importJobId ? db.collection("imports").doc(hotel.importJobId) : null;
    const previousJob = previousRef ? (await tx.get(previousRef)).data() as ImportJob | undefined : undefined;
    const previous = previousJob?.hotelId === hotelId ? previousJob : undefined;
    const now = new Date();
    const expired = previous && isPending(previous) && isExpired(previous, now.getTime());
    if (previous && isPending(previous) && !expired)
      throw new AppError(
        409,
        "Ya hay una importación en curso para este hotel.",
      );
    if (previous && now.getTime() - Date.parse(previous.createdAt) < 60_000)
      throw new AppError(
        429,
        "Espera un minuto antes de volver a importar la web.",
      );
    const knowledge = await tx.get(knowledgeRef(hotelId));
    const timestamp = now.toISOString();
    if (cloud) {
      const day = timestamp.slice(0, 10);
      const usage = [
        { ref: db.collection("webImportUsage").doc("global"), cap: 20 },
        { ref: db.collection("webImportUsage").doc(`account-${uid}`), cap: 6 },
      ];
      const counters = await tx.getAll(...usage.map(({ ref }) => ref));
      const counts = counters.map((counter) => counter.get("day") === day ? Number(counter.get("count")) : 0);
      if (counts.some((count, i) => !Number.isSafeInteger(count) || count < 0 || count >= usage[i].cap))
        throw new AppError(429, "Se ha alcanzado el límite de importaciones de hoy. Puedes completar la ficha manualmente o volver mañana.");
      usage.forEach(({ ref }, i) => tx.set(ref, { day, count: counts[i] + 1 }));
    }
    if (expired && previousRef) tx.update(previousRef, { ...EXPIRED_IMPORT, updatedAt: timestamp });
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
      createdAt: timestamp,
      updatedAt: timestamp,
      ...(cloud ? { expiresAt: now.getTime() + CLOUD_IMPORT_TIMEOUT } : {}),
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
  const imports = db.collection("imports");
  const candidates = jobId
    ? [imports.doc(jobId)]
    : (await imports.where("status", "in", ["queued", "running"]).limit(20).get()).docs.map(({ ref }) => ref);
  for (const candidate of candidates) {
    const leaseToken = randomUUID();
    const claimed = await db.runTransaction(async (tx) => {
      const doc = await tx.get(candidate);
      const job = doc.data() as ImportJob | undefined;
      if (!job || job.id !== doc.id || !isPending(job)) return null;
      const now = Date.now();
      if (isExpired(job, now)) {
        tx.update(doc.ref, { ...EXPIRED_IMPORT, updatedAt: new Date(now).toISOString() });
        return null;
      }
      if (job.status === "running" && job.leaseUntil > now)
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
        leaseUntil: now + 120_000,
        updatedAt: new Date(now).toISOString(),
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
        const doc = await tx.get(candidate);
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
        const website = currentHotel.data()!.website as string;
        const normalized = new URL(website);
        normalized.hash = "";
        const canApply = current.revision === claimed.baseRevision && normalized.href === claimed.url;
        const warnings = [...result.warnings];
        if (canApply) {
          if (result.coverImageUrl)
            await saveImportedHotelCover(tx, claimed.hotelId, website, result.coverImageUrl);
          tx.set(info.ref, {
            ...mergeWebImport(current, website, result.proposals, result.items),
            revision: current.revision + 1,
            updatedAt: new Date().toISOString(),
          });
        } else
          warnings.push(
            "La ficha o su URL cambiaron durante la importación. Se han conservado tus cambios; vuelve a importar para revisar nuevas propuestas.",
          );
        tx.update(candidate, {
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
        const doc = await tx.get(candidate);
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
