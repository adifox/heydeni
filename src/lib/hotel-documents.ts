import "server-only";
import { createHash } from "node:crypto";
import { AppError, type Hotel } from "./contracts";
import { firebase } from "./firebase";
import { guestServiceQuestions } from "./guest-questions";
import { membershipIncludesHotel } from "./hotels";
import { mergeKnowledgeItems } from "./information-items";
import { mergeImport, type Knowledge } from "./information";
import { initialKnowledge, knowledgeRef } from "./knowledge";
import { extractFromSources } from "./importer/agent";
import { documentSources, extractDocumentProposals, mergeDocumentItems } from "./importer/document-proposals";
import { aiConfig, openAIModel } from "./importer/openai-model";
import { spendExtractionCall } from "./importer/pipeline";
import { readHotelDocument } from "./importer/read-hotel-document";
import { reconcileAgentProposals } from "./importer/reconcile";

const staleDraft = () => new AppError(409, "La ficha ha cambiado. Recarga el dashboard antes de importar el documento.");

export async function importHotelDocument(uid: string, hotel: Hotel, revision: number, file: File) {
  const hotelId = hotel.id;
  const name = file.name.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!name || name.length > 150) throw new AppError(400, "Usa un nombre de archivo de hasta 150 caracteres.");
  const data = Buffer.from(await file.arrayBuffer());
  const digest = createHash("sha256").update(data).digest("hex");
  const { db } = firebase();
  const hotelRef = db.collection("hotels").doc(hotelId);
  const membership = db.collection("memberships").doc(uid);
  const receipt = hotelRef.collection("documentImports").doc(digest);
  const ref = knowledgeRef(hotelId);
  const [snapshot, previousImport] = await Promise.all([ref.get(), receipt.get()]);
  const before = snapshot.exists ? snapshot.data() as Knowledge : initialKnowledge(hotel);
  if (previousImport.data()?.importedAt) return { knowledge: before, notice: "Este archivo ya está importado en la ficha del hotel." };
  if (before.revision !== revision) throw staleDraft();

  const fetchedAt = new Date().toISOString();
  const pages = documentSources(name, digest, await readHotelDocument(name, data), fetchedAt);
  const knownItems = before.items ?? [];
  const basic = extractDocumentProposals(pages, knownItems);
  let proposals = basic.proposals;
  const items = [...basic.items];
  let warning = "";
  if (pages.length && process.env.DOCUMENT_EXTRACTION_MODE === "openai") {
    try {
      const config = aiConfig({ ...process.env, IMPORT_EXTRACTION_MODE: "openai" })!;
      const reserved = await db.runTransaction(async (tx) => {
        const [current, existing, owner, member] = await Promise.all([
          tx.get(ref), tx.get(receipt), tx.get(hotelRef), tx.get(membership),
        ]);
        if (owner.data()?.ownerId !== uid || !membershipIncludesHotel(member.data(), hotelId))
          throw new AppError(404, "Hotel no disponible.");
        if ((current.data()?.revision ?? 0) !== revision) throw staleDraft();
        if (existing.data()?.importedAt) return false;
        if (existing.data()?.leaseRevision === revision && Number(existing.data()?.leaseUntil) > Date.now())
          throw new AppError(409, "Este documento ya se está analizando. Espera un momento antes de volver a intentarlo.");
        await spendExtractionCall(tx, hotelId, config.dailyLimit);
        tx.set(receipt, { leaseUntil: Date.now() + 60_000, leaseRevision: revision });
        return true;
      });
      if (reserved) {
        const questions = guestServiceQuestions(knownItems, before.guestAnswers, { values: before.values })
          .flatMap(({ questions }) => questions.filter(({ answer }) => !answer).map(({ question }) => question)).slice(0, 60);
        const ai = await extractFromSources(
          { hotelId, hotelName: before.values.name || hotel.name, website: hotel.website },
          pages, openAIModel(config), knownItems, questions,
        );
        proposals = reconcileAgentProposals(proposals, ai.proposals);
        // Preferir los hechos literales extraídos del archivo a una segunda redacción del mismo dato.
        items.push(...ai.items.filter(({ title, content }) =>
          ![title, content].some((text) => /\b(?:contrase[ñn]a|password|passcode|pasaporte|passport)\b/i.test(text))));
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      warning = " La extracción con IA no se ha podido completar. Se ha aplicado la lectura básica.";
    }
  }
  if (!items.length && !Object.keys(proposals).length)
    throw new AppError(422, "Hemos leído el documento, pero no hemos encontrado datos del hotel que podamos añadir a la ficha.");

  return db.runTransaction(async (tx) => {
    const [currentDoc, existing, owner, member] = await Promise.all([
      tx.get(ref), tx.get(receipt), tx.get(hotelRef), tx.get(membership),
    ]);
    if (owner.data()?.ownerId !== uid || !membershipIncludesHotel(member.data(), hotelId))
      throw new AppError(404, "Hotel no disponible.");
    const current = currentDoc.exists ? currentDoc.data() as Knowledge : initialKnowledge(hotel);
    if (existing.data()?.importedAt) return { knowledge: current, notice: "Este archivo ya está importado en la ficha del hotel." };
    if (current.revision !== revision) throw staleDraft();
    const merged = mergeDocumentItems(current.items ?? [], items);
    const next = mergeImport(current, proposals);
    try {
      next.items = mergeKnowledgeItems([], merged.items);
    } catch {
      throw new AppError(413, "El documento aporta más información de la que cabe en la ficha. Divide el archivo o revisa el contenido que quieres conservar.");
    }
    next.revision++;
    next.updatedAt = fetchedAt;
    tx.set(ref, next);
    tx.set(receipt, { name, importedAt: fetchedAt });
    const review = merged.alternatives ? " Compara las versiones de los elementos marcados para revisión." : "";
    return { knowledge: next, notice: `Documento importado. Las propuestas están en el borrador.${review}${warning}` };
  });
}
