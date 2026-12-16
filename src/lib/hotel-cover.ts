import "server-only";
import type { Transaction } from "firebase-admin/firestore";
import { firebase } from "./firebase";
import { hotelForUser, membershipIncludesHotel } from "./hotels";
import { AppError } from "./contracts";
import { coverImageUrl, discoverHotelCover } from "./importer/cover";
import { appConfig } from "./app-config";

export type HotelCover = { imageUrl: string | null };
type CoverRecord = HotelCover & {
  website: string;
  manual: boolean;
  expiresAt: number;
};
const pending = new Map<string, Promise<HotelCover>>();
const coverRef = (hotelId: string) =>
  firebase()
    .db.collection("hotels")
    .doc(hotelId)
    .collection("appearance")
    .doc("cover");

// Forma parte de la transacción del importador, que comprueba el hotel y la URL.
export async function saveImportedHotelCover(
  tx: Transaction,
  hotelId: string,
  website: string,
  imageUrl: string,
) {
  const ref = coverRef(hotelId);
  const current = (await tx.get(ref)).data() as CoverRecord | undefined;
  if (current?.manual && current.website === website) return;
  tx.set(ref, { imageUrl, website, manual: false, expiresAt: Date.now() + 86400000 });
}

export async function readHotelCover(
  uid: string,
  hotelId: string,
): Promise<HotelCover> {
  const hotel = await hotelForUser(uid, hotelId);
  const cached = (await coverRef(hotelId).get()).data() as
    CoverRecord | undefined;
  const cloud = appConfig().mode === "cloud";
  if (
    cached?.website === hotel.website &&
    (cached.manual || cloud || cached.expiresAt > Date.now())
  )
    return { imageUrl: cached.imageUrl };
  if (cloud) return { imageUrl: null };
  const key = `${hotelId}:${hotel.website}`;
  const existing = pending.get(key);
  if (existing) return existing;
  const operation = (async () => {
    const imageUrl = await discoverHotelCover(hotel.website);
    return firebase().db.runTransaction(async (tx) => {
      const ref = coverRef(hotelId);
      const [current, profile, membership] = await Promise.all([
        tx.get(ref),
        tx.get(firebase().db.collection("hotels").doc(hotelId)),
        tx.get(firebase().db.collection("memberships").doc(uid)),
      ]);
      if (
        profile.data()?.ownerId !== uid ||
        !membershipIncludesHotel(membership.data(), hotelId)
      )
        throw new AppError(404, "Hotel no disponible.");
      if (profile.data()?.website !== hotel.website) return { imageUrl: null };
      const saved = current.data() as CoverRecord | undefined;
      if (saved?.website === hotel.website && (saved.manual || saved.expiresAt > Date.now()))
        return { imageUrl: saved.imageUrl };
      tx.set(ref, {
        imageUrl,
        website: hotel.website,
        manual: false,
        expiresAt: Date.now() + (imageUrl ? 86400000 : 3600000),
      });
      return { imageUrl };
    });
  })();
  pending.set(key, operation);
  try {
    return await operation;
  } finally {
    pending.delete(key);
  }
}

export async function saveHotelCover(
  uid: string,
  hotelId: string,
  raw: string | null,
): Promise<HotelCover> {
  const hotel = await hotelForUser(uid, hotelId);
  const imageUrl = raw ? coverImageUrl(raw) : null;
  if (raw && !imageUrl)
    throw new AppError(
      400,
      "Introduce una URL pública http o https de una imagen, sin credenciales.",
    );
  await firebase().db.runTransaction(async (tx) => {
    const profileRef = firebase().db.collection("hotels").doc(hotelId);
    const [profile, member] = await Promise.all([
      tx.get(profileRef),
      tx.get(firebase().db.collection("memberships").doc(uid)),
    ]);
    if (
      profile.data()?.ownerId !== uid ||
      !membershipIncludesHotel(member.data(), hotelId)
    )
      throw new AppError(404, "Hotel no disponible.");
    if (profile.data()?.website !== hotel.website)
      throw new AppError(
        409,
        "La web del hotel ha cambiado. Recarga la página.",
      );
    tx.set(coverRef(hotelId), {
      imageUrl,
      website: hotel.website,
      manual: true,
      expiresAt: 0,
    });
  });
  return { imageUrl };
}
