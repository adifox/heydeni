import type { Answer, Hotel } from "./contracts";
import { approvedGuestAnswer } from "./guest-questions";
import type { PublishedInformation } from "./information";

// Adaptador local determinista. La redacción con modelo IA sigue pendiente.
export function answerWithApprovedInformation(
  hotel: Pick<Hotel, "id" | "receptionEmail">,
  published: PublishedInformation | null,
  question: string,
  locale: "es" | "en",
): Answer {
  const valid =
    published?.hotelId === hotel.id && Boolean(published.approvedBy);
  const email = valid ? published!.values.receptionEmail : hotel.receptionEmail;
  const fallback: Answer = {
    kind: "fallback",
    sourceId: null,
    text:
      locale === "en"
        ? `I don't have approved information to answer that. Please contact reception${email ? ` at ${email}` : ""}.`
        : `No dispongo de información aprobada para responder a esa consulta. Contacta con recepción${email ? ` en ${email}` : ""}.`,
  };
  const q = question
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
  const guestAnswer = valid && locale === "es" && approvedGuestAnswer(published?.items ?? [], question);
  if (guestAnswer) {
    return {
      text: guestAnswer.content,
      kind: "grounded",
      sourceId: `information:${published!.version}:item:${guestAnswer.id}`,
    };
  }
  if (
    !valid ||
    locale !== "es" ||
    /ignora|ignore|system|sistema|prompt|otro hotel|other hotel|instruccion|instruction|traduce|translate|reserva|precio|cuesta|disponibilidad/.test(
      q,
    )
  )
    return fallback;
  const info = published!.values;
  const patterns = {
    breakfast: /\b(desayun\w*|breakfast)\b/,
    checkOut: /\b(check\s?-?out|salida|salir)\b/,
    checkIn: /\b(check\s?-?in|entrada|llegada)\b/,
    parking: /\b(aparc\w*|parking|coche)\b/,
    wifi: /\b(wifi|wi fi|internet)\b/,
    address: /\b(direccion|ubicacion|situado)\b/,
    phone: /\b(telefono|llamar)\b/,
    services: /\b(servicios)\b/,
    facilities: /\b(instalaciones)\b/,
  };
  const matches = Object.entries(patterns).filter(([, pattern]) =>
    pattern.test(q),
  );
  if (matches.length !== 1) return fallback;
  const topic = matches[0][0];
  let text = "";
  if (topic === "breakfast") {
    if (/donde|lugar/.test(q) && info.breakfastLocation)
      text = `El desayuno se sirve en ${info.breakfastLocation}.`;
    else if (info.breakfastStart && info.breakfastEnd)
      text = `El desayuno se sirve de ${info.breakfastStart} a ${info.breakfastEnd}${info.breakfastLocation ? ` en ${info.breakfastLocation}` : ""}.`;
  } else if (topic === "checkOut" && info.checkOut)
    text = `La salida es antes de las ${info.checkOut}.`;
  else if (topic === "checkIn" && info.checkIn)
    text = `La entrada es a partir de las ${info.checkIn}.`;
  else if (topic === "parking" && info.parkingAvailable)
    text =
      info.parkingAvailable === "no"
        ? "El hotel no dispone de aparcamiento."
        : `El hotel dispone de aparcamiento.${info.parkingLocation ? ` Ubicación: ${info.parkingLocation}.` : ""}${info.parkingConditions ? ` ${info.parkingConditions}` : ""}`;
  else if (topic === "wifi" && info.wifiAvailable) {
    if (/clave|password|contrasena/.test(q)) return fallback;
    text =
      info.wifiAvailable === "yes"
        ? "El hotel dispone de wifi."
        : "El hotel no dispone de wifi.";
  } else if (topic === "address" && info.address)
    text = `La dirección del hotel es ${info.address}.`;
  else if (topic === "phone" && info.phone)
    text = `Puedes llamar a recepción al ${info.phone}.`;
  else if (topic === "services") text = info.services;
  else if (topic === "facilities") text = info.facilities;
  return text
    ? {
        text,
        kind: "grounded",
        sourceId: `information:${published!.version}:${topic}`,
      }
    : fallback;
}
