import "server-only";
import { AppError } from "./contracts";
import { firebase } from "./firebase";
import { hotelForUser } from "./hotels";
import { knowledgeRef } from "./knowledge";
import { appConfig } from "./app-config";
import type { Knowledge } from "./information";
import { hotelReference, twilioWhatsAppConfig } from "./twilio-sandbox";

// El identificador aleatorio del hotel ya es estable. Solo identifica la página pública.
export function guestPageUrl(hotelId: string) {
  return new URL(`/h/${hotelId}`, appConfig().origin).href;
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

export function publishedGuestInformation(hotelId: string, knowledge: Knowledge | undefined) {
  return knowledge?.guestPageEnabled === true ? approvedSnapshot(hotelId, knowledge) : null;
}

export async function readGuestPage(hotelId: string) {
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(hotelId)) return null;
  const knowledge = (await knowledgeRef(hotelId).get()).data() as
    Knowledge | undefined;
  const snapshot = publishedGuestInformation(hotelId, knowledge);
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

export async function guestWhatsAppLink(hotelId: string) {
  const config = twilioWhatsAppConfig();
  if (config?.mode === "pilot") {
    const { db } = firebase();
    const hotels = db.collection("hotels");
    const pilot = hotels.doc(config.hotelId);
    const refs = config.hotelId === hotelId ? [pilot] : [pilot, hotels.doc(hotelId)];
    const [pilotDoc, hotelDoc = pilotDoc] = await db.getAll(...refs);
    const ownerId = pilotDoc.data()?.ownerId;
    if (typeof ownerId !== "string" || !ownerId || hotelDoc.data()?.ownerId !== ownerId) return null;
  }
  const number = config?.senderNumber ?? process.env.WHATSAPP_CONTACT_NUMBER?.trim();
  if (!number || !/^[1-9]\d{6,14}$/.test(number)) return null;
  const link = new URL(`https://wa.me/${number}`);
  link.searchParams.set("text", hotelReference(hotelId));
  return link.href;
}
