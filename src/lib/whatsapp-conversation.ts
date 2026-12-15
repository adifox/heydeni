import "server-only";
import { answerWithApprovedInformation } from "./deni";
import {
  answerWithDeniAI,
  approvedForChat,
  chatFallback,
  type DeniModel,
} from "./deni-ai";
import { firebase } from "./firebase";
import { publishedGuestInformation } from "./guest-page";
import { guestServiceOverview } from "./guest-service-overview";
import type { Knowledge, PublishedInformation } from "./information";
import { knowledgeRef } from "./knowledge";
import { openingHotelId, type TwilioMessage } from "./twilio-sandbox";

type Context = {
  hotelId: string | null;
  pendingHotelId: string | null;
  expiresAt: number;
};
type Session = Context & { events: Record<string, number>; contextVersion?: number };
type Reply = { context: Context } & ({ text: string } | { questionFor: PublishedInformation });
type ModelForHotel = (hotelId: string, signal: AbortSignal) => DeniModel;

const day = 24 * 60 * 60 * 1000;
const limit = 100;
const modelTimeoutMs = 7_000;
const emptyContext: Context = { hotelId: null, pendingHotelId: null, expiresAt: 0 };
const openLanding = "Abre la página de tu hotel y envía el mensaje preparado al pulsar «Hablar con Deni por WhatsApp».";

export async function resolveWhatsAppReply(
  context: Context,
  message: TwilioMessage,
  now: number,
  load: (hotelId: string) => Promise<PublishedInformation | null>,
): Promise<Reply> {
  const active = context.expiresAt > now ? context : emptyContext;
  const keep = (text: string) => ({ context: active, text });
  const activate = (hotel: PublishedInformation) => ({
    context: { hotelId: hotel.hotelId, pendingHotelId: null, expiresAt: now + day },
    text: `Hola, soy Deni, el concierge de ${hotel.values.name}. ¿En qué puedo ayudarte?`,
  });
  if (message.isQuote) return keep("Escribe tu pregunta como mensaje nuevo para que pueda usar el contexto actual del hotel.");
  if (message.hasMedia || !message.body) return keep("Envíame tu pregunta por escrito para que pueda ayudarte.");
  if (message.body.length > 500) return keep("Resume tu pregunta en un mensaje de hasta 500 caracteres.");

  const reference = openingHotelId(message.body);
  if (reference) {
    const hotel = await load(reference);
    if (!hotel) return { context: emptyContext, text: `La página de ese hotel no está disponible. ${openLanding}` };
    if (!active.hotelId || active.hotelId === reference) return activate(hotel);
    return {
      context: { ...active, pendingHotelId: reference, expiresAt: now + day },
      text: `¿Quieres cambiar a ${hotel.values.name}? Responde CAMBIAR para confirmar.`,
    };
  }
  if (/\bref\s*:/i.test(message.body)) return keep(openLanding);
  if (active.pendingHotelId) {
    if (!/^cambiar$/i.test(message.body)) return keep("Responde CAMBIAR para confirmar el cambio de hotel o vuelve a abrir la página del hotel que quieras consultar.");
    const hotel = await load(active.pendingHotelId);
    return hotel ? activate(hotel) : { context: emptyContext, text: openLanding };
  }
  if (!active.hotelId) return keep(openLanding);

  const hotel = await load(active.hotelId);
  if (!hotel) return { context: emptyContext, text: openLanding };
  return { context: { ...active, expiresAt: now + day }, questionFor: hotel };
}

export async function receiveTwilioMessage(
  message: TwilioMessage,
  modelForHotel?: ModelForHotel,
) {
  const db = firebase().db;
  const ref = db.collection("whatsappSandboxSessions").doc(message.senderKey);
  const reply = await db.runTransaction(async (tx) => {
    const session = (await tx.get(ref)).data() as Session | undefined;
    const now = Date.now();
    const events = Object.fromEntries(
      Object.entries(session?.events ?? {}).filter(([, timestamp]) => timestamp > now - day),
    );
    if (events[message.sid] || Object.keys(events).length >= limit) return null;

    const context: Context = session
      ? { hotelId: session.hotelId, pendingHotelId: session.pendingHotelId, expiresAt: session.expiresAt }
      : emptyContext;
    const reply = await resolveWhatsAppReply(context, message, now, async (hotelId) => {
      const knowledge = (await tx.get(knowledgeRef(hotelId))).data() as Knowledge | undefined;
      return publishedGuestInformation(hotelId, knowledge);
    });
    const changed =
      context.hotelId !== reply.context.hotelId ||
      context.pendingHotelId !== reply.context.pendingHotelId ||
      context.expiresAt <= now;
    const contextVersion = (session?.contextVersion ?? 0) + Number(changed);
    tx.set(ref, {
      ...reply.context,
      contextVersion,
      events: { ...events, [message.sid]: now },
    });
    return { ...reply, contextVersion };
  });
  if (!reply || "text" in reply) return reply?.text ?? null;

  const snapshot = reply.questionFor;
  const id = snapshot.hotelId;
  const fallbackForGuest = (published: PublishedInformation) =>
    chatFallback(published, message.body, "auto", "in-person");

  const hotelRef = db.collection("hotels").doc(id);
  const hotelKnowledgeRef = knowledgeRef(id);
  const readCurrent = () => db.runTransaction(async (tx) => {
    const [sessionDoc, hotelDoc, knowledgeDoc] = await tx.getAll(
      ref, hotelRef, hotelKnowledgeRef,
    );
    const session = sessionDoc.data() as Session | undefined;
    if (
      session?.contextVersion !== reply.contextVersion ||
      session.hotelId !== id ||
      session.pendingHotelId ||
      session.expiresAt <= Date.now()
    ) return null;

    const ownerId = hotelDoc.data()?.ownerId;
    if (typeof ownerId !== "string") return { published: null, ownerId: null };
    const published = publishedGuestInformation(id, knowledgeDoc.data() as Knowledge | undefined);
    return { published: approvedForChat({ id, ownerId }, published), ownerId };
  });
  const before = await readCurrent();
  if (!before) return null;
  if (!before.published || before.ownerId === null) return openLanding;
  if (before.published.version !== snapshot.version) {
    return fallbackForGuest(before.published).text;
  }

  const overview = guestServiceOverview(before.published, message.body);
  if (overview) return overview;
  if (!modelForHotel) {
    const answer = answerWithApprovedInformation(
      { id, receptionEmail: before.published.values.receptionEmail },
      before.published,
      message.body,
      "es",
    );
    return answer.kind === "fallback" ? fallbackForGuest(before.published).text : answer.text;
  }

  // El SID se registra antes de llamar al modelo. Firestore puede repetir una
  // transacción y Twilio puede reenviar el webhook con el mismo SID.
  const deadline = AbortSignal.timeout(modelTimeoutMs);
  const fallback = fallbackForGuest(before.published);
  const timedOut = new Promise<typeof fallback>((resolve) => {
    deadline.addEventListener("abort", () => resolve(fallback), { once: true });
  });
  const answer = await Promise.race([
    timedOut,
    answerWithDeniAI(
      { id, ownerId: before.ownerId },
      before.published,
      message.body,
      "auto",
      modelForHotel(id, deadline),
      "in-person",
    ),
  ]);
  const after = await readCurrent();
  if (!after) return null;
  if (!after.published) return openLanding;
  if (after.ownerId !== before.ownerId || after.published.version !== snapshot.version) {
    return fallbackForGuest(after.published).text;
  }
  return answer.text;
}
