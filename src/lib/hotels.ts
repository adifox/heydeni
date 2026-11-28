import "server-only";
import { randomUUID } from "node:crypto";
import { firebase } from "./firebase";
import { AppError, type Hotel, type HotelInput } from "./contracts";

function isHotelId(id: string) {
  return /^[a-zA-Z0-9-]{1,128}$/.test(id);
}

type Membership = { hotelId?: string; hotelIds?: string[] };

function membershipHotelIds(membership: Membership | undefined): string[] {
  if (!membership) return [];
  // Las cuentas anteriores guardaban solo hotelId. Su hotel conserva su ID
  // y sigue siendo el primero de la lista al añadir nuevos establecimientos.
  return [
    ...new Set([membership.hotelId, ...(membership.hotelIds ?? [])]),
  ].filter((id): id is string => typeof id === "string" && isHotelId(id));
}

export function membershipIncludesHotel(
  membership: Membership | undefined,
  hotelId: string,
) {
  return membershipHotelIds(membership).includes(hotelId);
}

export async function hotelForUser(
  uid: string,
  hotelId: string,
): Promise<Hotel> {
  if (!isHotelId(hotelId)) throw new AppError(404, "Hotel no disponible.");
  const { db } = firebase();
  const membership = await db.collection("memberships").doc(uid).get();
  if (!membershipIncludesHotel(membership.data(), hotelId))
    throw new AppError(404, "Hotel no disponible.");
  const hotel = await db.collection("hotels").doc(hotelId).get();
  if (!hotel.exists || hotel.data()?.ownerId !== uid)
    throw new AppError(404, "Hotel no disponible.");
  return { ...hotel.data(), id: hotel.id } as Hotel;
}

export async function ownedHotels(uid: string): Promise<Hotel[]> {
  const { db } = firebase();
  const membership = await db.collection("memberships").doc(uid).get();
  const ids = membershipHotelIds(membership.data());
  if (!ids.length) return [];
  const hotels = await db.getAll(
    ...ids.map((id) => db.collection("hotels").doc(id)),
  );
  return hotels
    .filter((doc) => doc.data()?.ownerId === uid)
    .map((doc) => ({ ...doc.data(), id: doc.id }) as Hotel);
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
    const membership = (await tx.get(member)).data();
    const ids = membershipHotelIds(membership);
    tx.create(db.collection("hotels").doc(id), hotel);
    tx.set(
      member,
      { hotelId: ids[0] ?? id, hotelIds: [...ids, id], role: "owner" },
      { merge: true },
    );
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
