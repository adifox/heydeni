import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyInformation, type PublishedInformation } from "../../src/lib/information";
import { hotelReference } from "../../src/lib/twilio-sandbox";
import { receiveTwilioMessage } from "../../src/lib/whatsapp-conversation";
import { chatAIConfig, reserveChatCall, whatsAppChatAIConfig } from "../../src/lib/deni-provider";
import type { DeniModel } from "../../src/lib/deni-ai";

const documents = vi.hoisted(() => new Map<string, unknown>());
vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/firebase", () => {
  type Ref = { path: string; collection: typeof collection };
  function collection(path: string) {
    return {
      doc: (id: string): Ref => ({
        path: `${path}/${id}`,
        collection: (name: string) => collection(`${path}/${id}/${name}`),
      }),
    };
  }
  const get = async (ref: Ref) => ({ data: () => documents.get(ref.path) });
  return {
    firebase: () => ({ db: {
      collection,
      runTransaction: async (run: (tx: unknown) => Promise<unknown>) => run({
        get,
        getAll: (...refs: Ref[]) => Promise.all(refs.map(get)),
        set: (ref: Ref, value: unknown) => documents.set(ref.path, value),
      }),
    } }),
  };
});

const hotelA = "aacc006b-e582-4b89-a2d8-d70e780f4a32";
const hotelB = "bbbc006b-e582-4b89-a2d8-d70e780f4a32";
const senderKey = "test-sender";
const publishedPath = (hotelId: string) => `hotels/${hotelId}/information/current`;
const approvedAnswer = {
  status: "answered", locale: "en", answer: "You can hire bicycles.",
  citations: [{ id: "item:bikes", quote: "Bicycle hire" }],
};

function saveHotel(hotelId: string, version: number, enabled = true, approvedBy = hotelId, ownerId = hotelId) {
  const published: PublishedInformation = {
    hotelId, version, approvedBy, approvedAt: "2026-12-08", sources: {},
    values: {
      ...emptyInformation(),
      name: hotelId === hotelA ? "Hotel A" : "Hotel B",
      receptionEmail: hotelId === hotelA ? "a@example.test" : "b@example.test",
    },
    items: hotelId === hotelA ? [{
      id: "bikes", category: "service", title: "Bicycle hire", enabled: true,
      manual: true, sources: [], content: "Bicycle hire is available.",
    }] : [],
  };
  documents.set(`hotels/${hotelId}`, { ownerId });
  documents.set(publishedPath(hotelId), { hotelId, published, guestPageEnabled: enabled });
}

function send(sid: string, body: string, model?: DeniModel) {
  return receiveTwilioMessage({ sid, senderKey, body, hasMedia: false, isQuote: false }, model && (() => model));
}

beforeEach(() => {
  documents.clear();
  saveHotel(hotelA, 1);
  saveHotel(hotelB, 1);
});

describe("IA en el Sandbox de WhatsApp", () => {
  it("responde con una fuente validada del hotel activo y solo consulta una vez por SID", async () => {
    const model = vi.fn<DeniModel>().mockResolvedValue(approvedAnswer);
    expect(await send("open", hotelReference(hotelA), model)).toContain("Hotel A");
    expect(await send("q", "Where can I rent a vehicle?", model)).toBe(approvedAnswer.answer);
    expect(await send("q", "Where can I rent a vehicle?", model)).toBeNull();
    expect(model).toHaveBeenCalledExactlyOnceWith({
      question: "Where can I rent a vehicle?", locale: "auto", hotelName: "Hotel A",
      sources: [{ id: "item:bikes", label: "Bicycle hire", citeServiceLabel: true, text: "Bicycle hire is available." }],
    });
  });

  it("no usa la IA si la ficha activa pertenece a otro hotel o ya no está publicada", async () => {
    const model = vi.fn<DeniModel>().mockResolvedValue(approvedAnswer);
    await send("open", hotelReference(hotelA));
    saveHotel(hotelA, 1, true, hotelB);
    expect(await send("q", "Can I rent a vehicle?", model)).toContain("Abre la página de tu hotel");
    saveHotel(hotelA, 1, false);
    expect(await send("q2", "Can I rent a vehicle?", model)).toContain("Abre la página de tu hotel");
    expect(model).not.toHaveBeenCalled();
  });

  it("descarta una respuesta pendiente si se cambia de hotel y se vuelve al anterior", async () => {
    await send("open", hotelReference(hotelA));
    const started = Promise.withResolvers<void>();
    const result = Promise.withResolvers<unknown>();
    const model: DeniModel = () => { started.resolve(); return result.promise; };
    const pending = send("q", "Can I rent a vehicle?", model);
    await started.promise;
    await send("switchB", hotelReference(hotelB));
    await send("confirmB", "CAMBIAR");
    await send("switchA", hotelReference(hotelA));
    await send("confirmA", "CAMBIAR");
    result.resolve(approvedAnswer);
    expect(await pending).toBeNull();
  });

  it("deriva a recepción si se republica la ficha mientras responde el modelo", async () => {
    await send("open", hotelReference(hotelA));
    const reply = await send("q", "Can I rent a vehicle?", async () => {
      saveHotel(hotelA, 2);
      return approvedAnswer;
    });
    expect(reply).toContain("Stop by reception");
    expect(reply).not.toContain("example.test");
    expect(reply).not.toContain("bicycles");
  });

  it("devuelve la derivación dentro del plazo aunque el modelo no responda", async () => {
    await send("open", hotelReference(hotelA));
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(controller.signal);
    try {
      const reply = await receiveTwilioMessage(
        { sid: "q", senderKey, body: "¿Se pueden alquilar bicis?", hasMedia: false, isQuote: false },
        (_hotelId, signal) => () => {
          expect(signal).toBe(controller.signal);
          controller.abort();
          return new Promise(() => {});
        },
      );
      expect(reply).toContain("Puedes acercarte a recepción");
      expect(reply).not.toContain("example.test");
    } finally { timeout.mockRestore(); }
  });

  it("resume los servicios principales de la ficha activa sin enviar la pregunta al modelo", async () => {
    const service = (id: string, title: string, enabled = true) => ({
      id, title, enabled, category: "facility" as const, manual: true, sources: [], content: title,
    });
    const { published } = documents.get(publishedPath(hotelA)) as { published: PublishedInformation };
    published.items = [
      ...(published.items ?? []),
      service("hidden", "Piscina privada", false),
      { ...service("closed", "Piscina norte"), content: "Cerrada por mantenimiento." },
      service("pool", "Piscinas exteriores climatizadas"),
      service("spa", "Spa con sauna"),
      service("buffet", "Restaurante con buffet internacional"),
      service("gym", "Gimnasio"),
      service("roof", "Terraza con vistas al mar"),
    ];
    const model = vi.fn<DeniModel>();
    await send("open", hotelReference(hotelA));
    const reply = await send("overview", "Qué otra cosa me puedes contar sobre el hotel y sus servicios?", model);
    expect(reply).toContain("Piscinas exteriores climatizadas");
    expect(reply).toContain("Spa con sauna");
    expect(reply).toContain("Restaurante con buffet internacional");
    expect(reply).toContain("Gimnasio");
    expect(reply).not.toMatch(/Piscina privada|Piscina norte|Terraza con vistas/);
    expect(model).not.toHaveBeenCalled();

    const english = await send("overview-en", "What amenities does the hotel have?", model);
    expect(english).toContain("our main amenities");
    expect(model).not.toHaveBeenCalled();
    await send("detail", "¿Qué servicios del spa están incluidos?", model);
    expect(model).toHaveBeenCalledOnce();
  });

  it.each([false, true])("invita a pasar por recepción si falta información (IA = %s)", async (useModel) => {
    await send("open", hotelReference(hotelA));
    const model = useModel ? vi.fn<DeniModel>().mockResolvedValue({
      status: "unknown", locale: "es", answer: "", citations: [],
    }) : undefined;
    const reply = await send("q", "¿Prestáis paraguas?", model);
    expect(reply).toBe("No tengo ese dato confirmado. Puedes acercarte a recepción y te ayudamos.");
    expect(reply).not.toContain("example.test");
  });

  it("requiere activar WhatsApp de forma explícita y bloquea pagos en tests", () => {
    const env = {
      ALLOW_PAID_CHAT_AI_CALLS: "false", ALLOW_PAID_WHATSAPP_AI_CALLS: "true",
      OPENAI_API_KEY: "ficticia", OPENAI_CHAT_MODEL: "prueba", CHAT_AI_DAILY_CALL_LIMIT: "5",
    };
    expect(whatsAppChatAIConfig(env)?.dailyLimit).toBe(5);
    expect(chatAIConfig(env)).toBeNull();
    expect(whatsAppChatAIConfig({ ...env, ALLOW_PAID_WHATSAPP_AI_CALLS: "false" })).toBeNull();
    expect(whatsAppChatAIConfig({ ...env, HEYDENI_TEST: "1" })).toBeNull();
  });
});

describe("Piloto de WhatsApp", () => {
  const membersPath = `hotels/${hotelA}/whatsappPilot/members`;
  const ask = (senderKey: string, sid: string, body: string, model?: DeniModel) =>
    receiveTwilioMessage(
      { senderKey, sid, body, hasMedia: false, isQuote: false },
      model && (() => model),
      hotelA,
    );

  it("admite cinco contactos de los hoteles publicados de la cuenta", async () => {
    const model = vi.fn<DeniModel>();
    expect(await ask("ajeno", "hola", "Hola", model)).toBeNull();
    expect(await ask("ajeno", "otro-hotel", hotelReference(hotelB), model)).toBeNull();
    saveHotel(hotelA, 1, false);
    expect(await ask("ajeno", "oculto", hotelReference(hotelA), model)).toBeNull();
    expect(documents.has(membersPath)).toBe(false);
    saveHotel(hotelA, 1);

    for (let number = 1; number <= 5; number++) {
      expect(await ask(`contacto-${number}`, "alta", hotelReference(hotelA))).toContain("Hotel A");
    }
    expect(await ask("contacto-6", "alta", hotelReference(hotelA), model)).toBeNull();
    expect(await ask("contacto-1", "otro-hotel", hotelReference(hotelB), model)).toBeNull();
    expect(await ask("contacto-1", "salida", "CAMBIAR", model)).not.toContain("Hotel B");
    expect(documents.get(membersPath)).toEqual({
      senderKeys: ["contacto-1", "contacto-2", "contacto-3", "contacto-4", "contacto-5"],
    });
  });

  it("comparte las plazas y el cupo con un hotel añadido y exige confirmar el cambio", async () => {
    expect(await ask("primero", "alta", hotelReference(hotelA))).toContain("Hotel A");
    saveHotel(hotelB, 1, true, hotelA, hotelA);
    const { published } = documents.get(publishedPath(hotelB)) as { published: PublishedInformation };
    published.values.checkOut = "12:45";
    expect(await ask("segundo", "alta", hotelReference(hotelB))).toContain("Hotel B");

    expect(await ask("primero", "cambio", hotelReference(hotelB))).toContain("¿Quieres cambiar a Hotel B?");
    const model = vi.fn<DeniModel>().mockResolvedValue({ status: "unknown", locale: "es", answer: "", citations: [] });
    expect(await ask("primero", "pregunta-antes", "¿Ofrecéis bicicletas?", model)).toContain("Responde CAMBIAR");
    expect(model).not.toHaveBeenCalled();
    expect(await ask("primero", "confirmación", "CAMBIAR")).toContain("Hotel B");

    for (let index = 0; index < 6; index++) {
      await ask("primero", `pregunta-${index}`, "¿A qué hora es la salida?", model);
    }
    expect(model).toHaveBeenCalledTimes(6);
    expect(model).toHaveBeenCalledWith(expect.objectContaining({
      hotelName: "Hotel B",
      sources: [expect.objectContaining({ text: "12:45" })],
    }));
    expect(await ask("primero", "cupo-agotado", hotelReference(hotelA), model)).toBeNull();
    expect(documents.get(membersPath)).toEqual({ senderKeys: ["primero", "segundo"] });
  });

  it("deduplica reintentos, limita cada contacto y reinicia el cupo a medianoche de Madrid", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-17T22:59:00Z"));
    try {
      const model = vi.fn<DeniModel>().mockResolvedValue(approvedAnswer);
      expect(await ask("primero", "alta", hotelReference(hotelA), model)).toContain("Hotel A");
      expect(await ask("primero", "alta", hotelReference(hotelA), model)).toBeNull();
      for (let number = 1; number <= 9; number++) {
        expect(await ask("primero", `pregunta-${number}`, "Can I rent a vehicle?", model))
          .toBe(approvedAnswer.answer);
      }
      expect(await ask("primero", "exceso", "Can I rent a vehicle?", model)).toBeNull();
      expect(model).toHaveBeenCalledTimes(9);
      expect(await ask("segundo", "alta", hotelReference(hotelA))).toContain("Hotel A");
      expect(await ask("segundo", "pregunta", "Can I rent a vehicle?", model)).toBe(approvedAnswer.answer);

      clock.mockReturnValue(Date.parse("2026-12-17T23:00:00Z"));
      expect(await ask("primero", "pregunta-9", "Can I rent a vehicle?", model)).toBeNull();
      expect(await ask("primero", "día-siguiente", "Can I rent a vehicle?", model)).toBe(approvedAnswer.answer);
      expect(documents.get(membersPath)).toEqual({ senderKeys: ["primero", "segundo"] });
    } finally { clock.mockRestore(); }
  });

  it("reserva un máximo global de 50 llamadas de IA para el piloto sin consumir el cupo del dashboard", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-17T23:00:00Z"));
    try {
      const env = {
        ALLOW_PAID_WHATSAPP_AI_CALLS: "true",
        OPENAI_API_KEY: "ficticia", OPENAI_CHAT_MODEL: "prueba", CHAT_AI_DAILY_CALL_LIMIT: "60",
      };
      expect(whatsAppChatAIConfig(env, true)?.dailyLimit).toBe(50);
      for (let call = 0; call < 50; call++) await reserveChatCall(hotelA, 50, true);
      await expect(reserveChatCall(hotelA, 50, true)).rejects.toThrow("Cupo del chat agotado");
      expect(documents.get("whatsappPilotAIDailyUsage/2026-12-18")).toEqual({ calls: 50 });
      await expect(reserveChatCall(hotelA, 10)).resolves.toBeTruthy();
    } finally { clock.mockRestore(); }
  });
});
