import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyInformation, type PublishedInformation } from "../../src/lib/information";
import { hotelReference } from "../../src/lib/twilio-sandbox";
import { receiveTwilioMessage } from "../../src/lib/whatsapp-conversation";
import { chatAIConfig, whatsAppChatAIConfig } from "../../src/lib/deni-provider";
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

function saveHotel(hotelId: string, version: number, enabled = true, approvedBy = hotelId) {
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
  documents.set(`hotels/${hotelId}`, { ownerId: hotelId });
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
