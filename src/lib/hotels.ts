import "server-only";
import { randomUUID } from "node:crypto";
import { firebase } from "./firebase";
import { AppError, type Hotel, type HotelInput } from "./contracts";

function validId(id: string) {
  if (!/^[a-zA-Z0-9-]{1,128}$/.test(id))
    throw new AppError(404, "Hotel no disponible.");
}

export async function hotelForUser(
  uid: string,
  hotelId: string,
): Promise<Hotel> {
  validId(hotelId);
  const { db } = firebase();
  const membership = await db.collection("memberships").doc(uid).get();
  if (membership.data()?.hotelId !== hotelId)
    throw new AppError(404, "Hotel no disponible.");
  const hotel = await db.collection("hotels").doc(hotelId).get();
  if (!hotel.exists || hotel.data()?.ownerId !== uid)
    throw new AppError(404, "Hotel no disponible.");
  return { ...hotel.data(), id: hotel.id } as Hotel;
}

export async function ownHotel(uid: string): Promise<Hotel | null> {
  const membership = await firebase()
    .db.collection("memberships")
    .doc(uid)
    .get();
  const id = membership.data()?.hotelId as string | undefined;
  return id ? hotelForUser(uid, id) : null;
}

export async function createHotel(
  uid: string,
  input: HotelInput,
): Promise<Hotel> {
  const { db } = firebase();
  const id = randomUUID();
  const hotel: Hotel = {
    ...input,
    id,
    ownerId: uid,
    createdAt: new Date().toISOString(),
  };
  await db.runTransaction(async (tx) => {
    const member = db.collection("memberships").doc(uid);
    if ((await tx.get(member)).exists)
      throw new AppError(409, "Tu cuenta ya tiene un hotel.");
    tx.create(db.collection("hotels").doc(id), hotel);
    tx.create(member, { hotelId: id, role: "owner" });
  });
  return hotel;
}

export async function updateHotel(
  uid: string,
  id: string,
  input: HotelInput | Pick<HotelInput, "website">,
) {
  await hotelForUser(uid, id);
  await firebase().db.collection("hotels").doc(id).update(input);
}
