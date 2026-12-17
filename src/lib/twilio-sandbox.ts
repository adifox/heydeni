import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

export const twilioSandboxNumber = "14155238886";
export const twilioWebhookPath = "/api/whatsapp/twilio";
const whatsappNumber = /^whatsapp:\+[1-9]\d{6,14}$/;
const accountSid = /^AC[\da-f]{32}$/i;
const messageSid = /^(SM|MM)[\da-f]{32}$/i;
const hotelIdPattern = "[\\da-f]{8}(?:-[\\da-f]{4}){3}-[\\da-f]{12}";
const greeting = "Hola, Deni. Quiero consultar información de mi hotel.";

export function hotelReference(hotelId: string) {
  return `${greeting} Ref: ${hotelId}`;
}

const hotelOpening = new RegExp(
  `^${greeting.replaceAll(".", "\\.")}\\s+Ref:\\s*(${hotelIdPattern})$`,
  "i",
);

export function openingHotelId(body: string) {
  return hotelOpening.exec(body)?.[1].toLowerCase() ?? null;
}

function twilioWebhookConfig(env: Record<string, string | undefined>) {
  const authToken = env.TWILIO_AUTH_TOKEN?.trim();
  const sid = env.TWILIO_ACCOUNT_SID?.trim();
  const url = URL.parse(env.TWILIO_WHATSAPP_WEBHOOK_URL?.trim() ?? "");
  if (
    !authToken ||
    !sid || !accountSid.test(sid) ||
    !url || url.protocol !== "https:" || url.port || url.username || url.password ||
    url.href !== `${url.origin}${twilioWebhookPath}`
  ) return null;

  return { authToken, accountSid: sid, url: url.href };
}

export function twilioSandboxConfig(env: Record<string, string | undefined> = process.env) {
  const config = twilioWebhookConfig(env);
  const phone = env.TWILIO_WHATSAPP_TEST_PHONE?.trim();
  if (!config || !phone || !whatsappNumber.test(`whatsapp:${phone}`)) return null;
  return {
    ...config,
    mode: "sandbox" as const,
    senderNumber: twilioSandboxNumber,
    testSender: `whatsapp:${phone}`,
  };
}

const pilotHotelPattern = new RegExp(`^${hotelIdPattern}$`, "i");

export function twilioWhatsAppConfig(env: Record<string, string | undefined> = process.env) {
  const phone = env.TWILIO_WHATSAPP_SENDER_NUMBER?.trim();
  const hotelId = env.TWILIO_WHATSAPP_PILOT_HOTEL_ID?.trim().toLowerCase();
  const participantSecret = env.TWILIO_WHATSAPP_PILOT_SECRET?.trim();
  if (!phone && !hotelId && !participantSecret) return twilioSandboxConfig(env);

  const config = twilioWebhookConfig(env);
  if (
    !config || !phone || !whatsappNumber.test(`whatsapp:${phone}`) ||
    phone === `+${twilioSandboxNumber}` ||
    !hotelId || !pilotHotelPattern.test(hotelId) ||
    !participantSecret || participantSecret.length < 32
  ) return null;
  return {
    ...config,
    mode: "pilot" as const,
    hotelId,
    senderNumber: phone.slice(1),
    participantSecret,
  };
}

export function validTwilioSignature(
  config: { url: string; authToken: string },
  form: URLSearchParams,
  signature: string,
) {
  const keys = [...form.keys()].sort();
  // WhatsApp's form-encoded webhook provides one value per field.
  if (new Set(keys).size !== keys.length) return false;
  const signed = keys.reduce((data, key) => data + key + form.get(key), config.url);
  const expected = createHmac("sha1", config.authToken).update(signed).digest("base64");
  const supplied = Buffer.from(signature);
  const digest = Buffer.from(expected);
  return supplied.length === digest.length && timingSafeEqual(supplied, digest);
}

export function readTwilioMessage(
  config: NonNullable<ReturnType<typeof twilioWhatsAppConfig>>,
  form: URLSearchParams,
) {
  const sid = form.get("MessageSid");
  const mediaCount = form.get("NumMedia");
  const from = form.get("From");
  if (
    form.get("AccountSid") !== config.accountSid ||
    form.get("To") !== `whatsapp:+${config.senderNumber}` ||
    !from || !whatsappNumber.test(from) ||
    (config.mode === "sandbox" && from !== config.testSender) ||
    !sid || !messageSid.test(sid) ||
    !mediaCount || !/^\d+$/.test(mediaCount)
  ) return null;

  // Usar un HMAC para que el número del participante no se guarde en Firestore.
  const senderKey = createHmac(
    "sha256", config.mode === "pilot" ? config.participantSecret : config.authToken,
  )
    .update(`${config.accountSid}:${from}`)
    .digest("hex");
  return {
    sid,
    senderKey,
    body: (form.get("Body") ?? "").trim(),
    hasMedia: Number(mediaCount) > 0,
    isQuote: Boolean(form.get("OriginalRepliedMessageSid")),
  };
}

export type TwilioMessage = NonNullable<ReturnType<typeof readTwilioMessage>>;

export function twimlReply(message: string | null) {
  const escaped = message?.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
  })[character]!);
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><Response>${escaped ? `<Message>${escaped}</Message>` : ""}</Response>`,
    { headers: { "Content-Type": "text/xml; charset=utf-8", "Cache-Control": "no-store" } },
  );
}
