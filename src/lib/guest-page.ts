import "server-only";
import { AppError } from "./contracts";
import { firebase } from "./firebase";
import { hotelForUser } from "./hotels";
import { knowledgeRef } from "./knowledge";
import { localConfig } from "./local-config";
import type { Knowledge } from "./information";

// El identificador aleatorio del hotel ya es estable. Solo identifica la página pública.
export function guestPageUrl(hotelId: string) {
  return new URL(`/h/${hotelId}`, localConfig().origin).href;
}

function approvedSnapshot(hotelId: string, knowledge: Knowledge | undefined) {
  const snapshot = knowledge?.published;
  if (
    knowledge?.hotelId !== hotelId ||
    snapshot?.hotelId !== hotelId ||
    !snapshot.approvedBy ||
    !snapshot.values.name.trim()
  )
    return null;
  return snapshot;
}

export async function readGuestPage(hotelId: string) {
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(hotelId)) return null;
  const knowledge = (await knowledgeRef(hotelId).get()).data() as
    Knowledge | undefined;
  if (knowledge?.guestPageEnabled !== true) return null;
  const snapshot = approvedSnapshot(hotelId, knowledge);
  if (!snapshot) return null;

  const { name, address, checkIn, checkOut, receptionEmail } = snapshot.values;
  return { name, address, checkIn, checkOut, receptionEmail };
}

export async function setGuestPageVisibility(
  uid: string,
  hotelId: string,
  enabled: boolean,
) {
  await hotelForUser(uid, hotelId);
  await firebase().db.runTransaction(async (tx) => {
    const ref = knowledgeRef(hotelId);
    const doc = await tx.get(ref);
    const knowledge = doc.data() as Knowledge | undefined;
    if (enabled && !approvedSnapshot(hotelId, knowledge)) {
      throw new AppError(409, "Publica primero la información de tu hotel.");
    }
    if (doc.exists) tx.update(ref, { guestPageEnabled: enabled });
  });
}

export function guestWhatsAppLink(hotelId: string) {
  const number = process.env.WHATSAPP_CONTACT_NUMBER?.trim();
  if (!number || !/^[1-9]\d{6,14}$/.test(number)) return null;
  const link = new URL(`https://wa.me/${number}`);
  link.searchParams.set(
    "text",
    `Hola, Deni. Quiero consultar información de mi hotel. Ref: ${hotelId}`,
  );
  return link.href;
}
