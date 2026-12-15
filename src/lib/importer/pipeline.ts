import "server-only";
import type { Transaction } from "firebase-admin/firestore";
import { firebase } from "../firebase";
import { crawlHotel, type ImportResult } from "./crawl";
import { reconcileAgentProposals } from "./reconcile";
import {
  extractWithAgent,
  type SourceDocument,
  type ExtractionContext,
} from "./agent";
import { aiConfig, openAIModel } from "./openai-model";
import { selectDocuments } from "./documents";
import { combineKnowledgeItems } from "./content";

type JobContext = ExtractionContext & {
  jobId: string;
  leaseToken: string;
  allowAI: boolean;
};
// Se reserva antes de llamar al proveedor. Un timeout o crash nunca devuelve la reserva.
export async function reserveAICall(context: JobContext, limit: number | null) {
  const { db } = firebase();
  const jobRef = db.collection("imports").doc(context.jobId);
  await db.runTransaction(async (tx) => {
    const job = await tx.get(jobRef);
    const execution = job.data();
    const leaseUntil = execution?.leaseUntil;
    if (
      execution?.hotelId !== context.hotelId ||
      execution?.status !== "running" ||
      typeof leaseUntil !== "number" ||
      !Number.isSafeInteger(leaseUntil) ||
      leaseUntil <= Date.now() ||
      execution?.leaseToken !== context.leaseToken ||
      execution?.aiReserved
    )
      throw new Error("Reserva IA no disponible.");
    const day = await spendExtractionCall(tx, context.hotelId, limit);
    tx.update(jobRef, { aiReserved: true, aiReservationDate: day });
  });
}

export async function spendExtractionCall(tx: Transaction, hotelId: string, limit: number | null) {
  if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 20))
    throw new Error("Límite de IA no válido.");
  const { db } = firebase();
  const now = new Date().toISOString();
  const day = now.slice(0, 10);
  const globalRef = db.collection("aiDailyUsage").doc(day);
  const hotelRef = db.collection("hotels").doc(hotelId).collection("aiDailyUsage").doc(day);
  const [global, hotel] = await Promise.all([tx.get(globalRef), tx.get(hotelRef)]);
  const total = Number(global.data()?.calls ?? 0);
  const perHotel = Number(hotel.data()?.calls ?? 0);
  if (
    !Number.isSafeInteger(total) || total < 0 ||
    !Number.isSafeInteger(perHotel) || perHotel < 0 ||
    (limit !== null && (total >= limit || perHotel >= Math.min(3, limit)))
  ) throw new Error("Límite de IA alcanzado.");
  tx.set(globalRef, { calls: total + 1, updatedAt: now });
  tx.set(hotelRef, { hotelId, calls: perHotel + 1, updatedAt: now });
  return day;
}

export async function extractHotelWebsite(
  url: string,
  context: JobContext,
): Promise<ImportResult> {
  const documents: SourceDocument[] = [];
  const result = await crawlHotel(url, undefined, (document) =>
    documents.push(document),
  );
  const selected = selectDocuments(documents);
  const coverage = () => ({
    itemsFound: result.items?.length ?? 0,
    faqFound:
      result.items?.filter((item) => item.category === "faq").length ?? 0,
    pagesRead: result.pagesRead,
    pagesForAI: new Set(selected.pages.map((page) => page.url)).size,
    omittedAICharacters: selected.omittedCharacters,
  });
  result.coverage = { ...coverage(), pagesForAI: 0 };
  result.extraction = { mode: "rules", inputTokens: 0, outputTokens: 0 };
  let reserved = false;
  try {
    if (!context.allowAI) return result;
    const config = aiConfig();
    if (!config) return result;
    if (!documents.some((document) => document.text.trim()))
      throw new Error("Sin texto para extraer.");
    await reserveAICall(context, config.dailyLimit);
    reserved = true;
    const ai = await extractWithAgent(
      context,
      selected.pages,
      openAIModel(config),
      result.items ?? [],
    );
    result.proposals = reconcileAgentProposals(result.proposals, ai.proposals);
    result.items ??= [];
    const omittedItems = combineKnowledgeItems(result.items, ai.items);
    result.coverage = coverage();
    if (selected.omittedCharacters || omittedItems)
      result.warnings.push(
        "La IA no ha podido analizar todo el contenido dentro del límite de esta prueba. Los elementos recuperados del HTML se conservan para revisión.",
      );
    result.extraction = {
      mode: "ai",
      inputTokens: ai.inputTokens,
      outputTokens: ai.outputTokens,
    };
    if (ai.rejected)
      result.warnings.push(
        "Se han descartado propuestas de IA sin fuente válida o con formato incorrecto.",
      );
  } catch {
    // No incluir errores del proveedor: podrían contener texto de la web, credenciales o peticiones.
    result.extraction = {
      mode: "rules_fallback",
      inputTokens: reserved ? null : 0,
      outputTokens: reserved ? null : 0,
    };
    result.warnings.push(
      "La extracción con IA no se ha podido completar o está desactivada por configuración o límites. Se conserva la extracción básica para revisar.",
    );
  }
  return result;
}
