import "server-only";
import { firebase } from "./firebase";
import { hotelForUser } from "./hotels";
import { AppError, type Hotel } from "./contracts";
import { applyGuestAnswerEdits, guestAnswersAsFaqs, type GuestAnswer } from "./guest-questions";
import { applyItemEdits, type ItemEdit } from "./information-items";
import {
  emptyInformation,
  fieldIds,
  type HotelInformation,
  type Knowledge,
} from "./information";

export function initialKnowledge(hotel: Hotel): Knowledge {
  return {
    hotelId: hotel.id,
    revision: 0,
    values: {
      ...emptyInformation(),
      name: hotel.name,
      receptionEmail: hotel.receptionEmail,
    },
    sources: {},
    manualFields: (["name", "receptionEmail"] as const).filter((id) =>
      Boolean(hotel[id]),
    ),
    items: [],
    conflicts: {},
    published: null,
    updatedAt: null,
  };
}
export function knowledgeRef(hotelId: string) {
  return firebase()
    .db.collection("hotels")
    .doc(hotelId)
    .collection("information")
    .doc("current");
}
export async function readKnowledge(
  uid: string,
  hotelId: string,
): Promise<Knowledge> {
  return readHotelKnowledge(await hotelForUser(uid, hotelId));
}

/** Use a hotel already authorised by hotelForUser or ownedHotels. */
export async function readHotelKnowledge(hotel: Hotel): Promise<Knowledge> {
  const doc = await knowledgeRef(hotel.id).get();
  return doc.exists ? (doc.data() as Knowledge) : initialKnowledge(hotel);
}
export async function saveInformation(
  uid: string,
  hotelId: string,
  revision: number,
  values: HotelInformation,
  items?: ItemEdit[],
  guestAnswerEdits?: GuestAnswer[],
) {
  const hotel = await hotelForUser(uid, hotelId);
  return firebase().db.runTransaction(async (tx) => {
    const ref = knowledgeRef(hotelId);
    const doc = await tx.get(ref);
    const current = doc.exists
      ? (doc.data() as Knowledge)
      : initialKnowledge(hotel);
    if (current.revision !== revision)
      throw new AppError(
        409,
        "La ficha ha cambiado. Recarga para revisar la última versión.",
      );
    const next = structuredClone(current);
    if (items) {
      try {
        next.items = applyItemEdits(current.items ?? [], items);
      } catch {
        throw new AppError(
          400,
          "Revisa los elementos de la ficha: no se pueden guardar esos cambios.",
        );
      }
    }
    if (guestAnswerEdits?.length) {
      try {
        next.guestAnswers = applyGuestAnswerEdits(
          current.guestAnswers ?? [], guestAnswerEdits, next.items ?? [], current.items ?? [],
        );
      } catch {
        throw new AppError(400, "Revisa las respuestas de huéspedes antes de guardar la ficha.");
      }
    }
    const webSuggestions = current.webIdentitySuggestions?.website === hotel.website
      ? current.webIdentitySuggestions.fields
      : undefined;
    for (const id of fieldIds) {
      if (values[id] !== current.values[id]) {
        const fromWeb = webSuggestions?.[id]?.find((candidate) => candidate.value === values[id]);
        if (fromWeb) next.manualFields = next.manualFields.filter((field) => field !== id);
        else if (!next.manualFields.includes(id)) next.manualFields.push(id);
        const chosen = fromWeb ?? current.conflicts[id]?.find((candidate) => candidate.value === values[id]);
        if (chosen) next.sources[id] = chosen.sources;
        else delete next.sources[id];
        delete next.conflicts[id];
        if (next.webIdentitySuggestions) delete next.webIdentitySuggestions.fields[id];
      }
    }
    next.values = values;
    next.revision++;
    next.updatedAt = new Date().toISOString();
    tx.set(ref, next);
    return next;
  });
}
export async function publishInformation(
  uid: string,
  hotelId: string,
  revision: number,
) {
  const hotel = await hotelForUser(uid, hotelId);
  return firebase().db.runTransaction(async (tx) => {
    const ref = knowledgeRef(hotelId);
    const doc = await tx.get(ref);
    const current = doc.exists
      ? (doc.data() as Knowledge)
      : initialKnowledge(hotel);
    if (current.revision !== revision)
      throw new AppError(
        409,
        "La ficha ha cambiado. Recarga y revisa los datos antes de publicar.",
      );
    if (Object.keys(current.conflicts).length)
      throw new AppError(
        400,
        "Resuelve los datos contradictorios antes de publicar.",
      );
    const included = (current.items ?? []).filter((item) => item.enabled);
    const versions = included.map((item) => item.alternativeTo ?? item.id);
    if (new Set(versions).size !== versions.length)
      throw new AppError(400, "Elige una sola versión de cada servicio o pregunta antes de publicar.");
    if (!current.values.name.trim() || !current.values.receptionEmail)
      throw new AppError(
        400,
        "Completa el nombre y el email de recepción antes de publicar.",
      );
    const now = new Date().toISOString();
    const next: Knowledge = {
      ...current,
      revision: current.revision + 1,
      updatedAt: now,
      published: {
        hotelId,
        version: current.revision + 1,
        values: current.values,
        items: [
          ...included,
          ...guestAnswersAsFaqs(current.items ?? [], current.guestAnswers ?? []),
        ],
        sources: current.sources,
        approvedBy: uid,
        approvedAt: now,
      },
    };
    tx.set(ref, next);
    tx.update(firebase().db.collection("hotels").doc(hotelId), {
      name: current.values.name,
      receptionEmail: current.values.receptionEmail,
    });
    return next;
  });
}
