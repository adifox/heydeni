import { AppError } from "@/lib/contracts";
import { openAIDeniModel, whatsAppChatAIConfig } from "@/lib/deni-provider";
import { readTextBody } from "@/lib/http";
import {
  readTwilioMessage,
  twimlReply,
  twilioWhatsAppConfig,
  validTwilioSignature,
} from "@/lib/twilio-sandbox";
import { receiveTwilioMessage } from "@/lib/whatsapp-conversation";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const config = twilioWhatsAppConfig();
  if (!config) return new Response(null, { status: 404 });

  const signature = request.headers.get("x-twilio-signature");
  if (!signature) return new Response(null, { status: 403 });
  if (!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(request.headers.get("content-type") ?? ""))
    return new Response(null, { status: 415 });
  if (new URL(request.url).search) return new Response(null, { status: 400 });

  try {
    const form = new URLSearchParams(await readTextBody(request, 16384));
    if (!validTwilioSignature(config, form, signature)) return new Response(null, { status: 403 });
    const message = readTwilioMessage(config, form);
    if (!message) return twimlReply(null);
    const pilotHotelId = config.mode === "pilot" ? config.hotelId : undefined;
    const ai = whatsAppChatAIConfig(process.env, config.mode === "pilot");
    const reply = await receiveTwilioMessage(
      message,
      ai ? (hotelId, signal) => openAIDeniModel(hotelId, ai, fetch, signal) : undefined,
      pilotHotelId,
    );
    return twimlReply(reply);
  } catch (error) {
    const status = error instanceof AppError ? error.status : 503;
    return new Response(null, { status });
  }
}
