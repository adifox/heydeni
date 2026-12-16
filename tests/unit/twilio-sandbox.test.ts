import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  hotelReference,
  openingHotelId,
  twilioSandboxConfig,
  twimlReply,
  validTwilioSignature,
} from "../../src/lib/twilio-sandbox";

vi.mock("server-only", () => ({}));

describe("Sandbox de WhatsApp", () => {
  it("verifica el ejemplo oficial de firma y rechaza el cuerpo modificado", () => {
    const form = new URLSearchParams({
      To: "+18005551212",
      Digits: "1234",
      CallSid: "CA1234567890ABCDE",
      From: "+14158675310",
      Caller: "+14158675310",
    });
    const config = { url: "https://example.com/myapp.php?foo=1&bar=2", authToken: "12345" };
    const signature = "L/OH5YylLD5NRKLltdqwSvS0BnU=";
    expect(validTwilioSignature(config, form, signature)).toBe(true);
    expect(validTwilioSignature({ ...config, url: "https://example.org/" }, form, signature)).toBe(false);
    form.set("Digits", "5678");
    expect(validTwilioSignature(config, form, signature)).toBe(false);
    form.set("Digits", "1234");
    form.append("Digits", "1234");
    expect(validTwilioSignature(config, form, signature)).toBe(false);
  });

  it("desactiva el webhook con configuración incompleta o una URL distinta", () => {
    const env = {
      TWILIO_ACCOUNT_SID: `AC${"a".repeat(32)}`,
      TWILIO_AUTH_TOKEN: "token-de-prueba",
      TWILIO_WHATSAPP_TEST_PHONE: "+12025550123",
      TWILIO_WHATSAPP_WEBHOOK_URL: "https://webhook.example.test/api/whatsapp/twilio",
    };
    expect(twilioSandboxConfig(env)?.url).toBe(env.TWILIO_WHATSAPP_WEBHOOK_URL);
    expect(twilioSandboxConfig({ ...env, TWILIO_AUTH_TOKEN: "" })).toBeNull();
    expect(twilioSandboxConfig({ ...env, TWILIO_WHATSAPP_WEBHOOK_URL: "https://webhook.example.test/" })).toBeNull();
  });

  it("valida la firma con la URL de automatización solo en Preview", () => {
    const env = {
      TWILIO_ACCOUNT_SID: `AC${"a".repeat(32)}`,
      TWILIO_AUTH_TOKEN: "token-de-prueba",
      TWILIO_WHATSAPP_TEST_PHONE: "+12025550123",
      TWILIO_WHATSAPP_WEBHOOK_URL: "https://webhook.example.test/api/whatsapp/twilio",
      VERCEL_AUTOMATION_BYPASS_SECRET: "secreto-ficticio",
    };
    const preview = twilioSandboxConfig({ ...env, VERCEL_ENV: "preview" })!;
    const production = twilioSandboxConfig({ ...env, VERCEL_ENV: "production" })!;
    const form = new URLSearchParams({ Body: "Hola" });
    const suffix = "?x-vercel-protection-bypass=secreto-ficticio";
    const signature = createHmac("sha1", env.TWILIO_AUTH_TOKEN)
      .update(env.TWILIO_WHATSAPP_WEBHOOK_URL + suffix + "BodyHola")
      .digest("base64");

    expect(preview.search).toBe(suffix);
    expect(production.search).toBe("");
    expect(validTwilioSignature(preview, form, signature)).toBe(true);
    expect(validTwilioSignature(production, form, signature)).toBe(false);
  });

  it("distingue el mensaje preparado de referencias sueltas o múltiples", () => {
    const id = "aacc006b-e582-4b89-a2d8-d70e780f4a32";
    const opening = hotelReference(id);
    expect(openingHotelId(opening)).toBe(id);
    expect(openingHotelId(`Ref: ${id}`)).toBeNull();
    expect(openingHotelId(`${opening} Ref: ${id}`)).toBeNull();
  });

  it("escapa el XML y responde sin un mensaje para eventos descartados", async () => {
    expect(await twimlReply("Hotel A & B <centro>").text()).toContain("Hotel A &amp; B &lt;centro&gt;");
    expect(await twimlReply(null).text()).toContain("<Response></Response>");
  });
});
