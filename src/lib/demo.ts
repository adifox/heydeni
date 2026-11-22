import "server-only";
import { randomBytes } from "node:crypto";
import { authRequest } from "./auth";
import { createHotel } from "./hotels";
import { emptyInformation } from "./information";
import { saveInformation, publishInformation } from "./knowledge";

export async function createDemo(variant: "brisa" | "sierra") {
  const email = `demo-${randomBytes(12).toString("hex")}@example.test`;
  const credentials = await authRequest("signUp", {
    email,
    password: randomBytes(32).toString("base64url"),
    returnSecureToken: true,
  });
  const hotel = await createHotel(credentials.localId, {
    name: variant === "brisa" ? "Hotel Brisa" : "Hotel Sierra",
    website: `https://${variant}.example.test`,
    receptionEmail: `recepcion@${variant}.example.test`,
  });
  const values = {
    ...emptyInformation(),
    name: hotel.name,
    receptionEmail: hotel.receptionEmail,
    breakfastStart: variant === "brisa" ? "07:30" : "08:00",
    breakfastEnd: variant === "brisa" ? "10:30" : "11:00",
    breakfastLocation:
      variant === "brisa"
        ? "la planta baja"
        : "el comedor de la primera planta",
  };
  const draft = await saveInformation(credentials.localId, hotel.id, 0, values);
  const published = await publishInformation(
    credentials.localId,
    hotel.id,
    draft.revision,
  );
  await saveInformation(credentials.localId, hotel.id, published.revision, {
    ...values,
    checkOut: "12:00",
  });
  return { credentials, hotel };
}
