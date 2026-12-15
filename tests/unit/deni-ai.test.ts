import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  answerWithDeniAI,
  approvedChatSources,
  MAX_CHAT_CONTEXT,
} from "../../src/lib/deni-ai";
import {
  emptyInformation,
  type PublishedInformation,
} from "../../src/lib/information";
import {
  chatAIConfig,
  openAIDeniModel,
  reserveChatCall,
} from "../../src/lib/deni-provider";

const documents = vi.hoisted(() => new Map<string, Record<string, unknown>>());
vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/firebase", () => {
  type Ref = {
    path: string;
    collection: (name: string) => { doc: (id: string) => Ref };
  };
  function collection(path: string) {
    return {
      doc: (id: string) => ({
        path: `${path}/${id}`,
        collection: (name: string) => collection(`${path}/${id}/${name}`),
        update: async (fields: Record<string, unknown>) => {
          const key = `${path}/${id}`;
          documents.set(key, { ...documents.get(key), ...fields });
        },
      }),
    };
  }
  return {
    firebase: () => ({
      db: {
        collection,
        runTransaction: async (operation: (tx: unknown) => Promise<void>) =>
          operation({
            get: async (ref: Ref) => ({ data: () => documents.get(ref.path) }),
            set: (ref: Ref, fields: Record<string, unknown>) =>
              documents.set(ref.path, {
                ...documents.get(ref.path),
                ...fields,
              }),
          }),
      },
    }),
  };
});

const hotel = { id: "hotel-a", ownerId: "owner-a" };
const gym = {
  id: "gym",
  category: "facility" as const,
  title: "Acceso al gimnasio",
  enabled: true,
  manual: false,
  sources: [],
  content:
    "El gimnasio está en el hotel contiguo. El acceso es gratuito para huéspedes Adults Only. Los huéspedes de la zona familiar tienen tarifa reducida de 10 euros.",
};
const published: PublishedInformation = {
  hotelId: hotel.id,
  approvedBy: hotel.ownerId,
  approvedAt: "2026-11-29",
  version: 7,
  sources: {},
  values: {
    ...emptyInformation(),
    name: "Hotel A",
    receptionEmail: "recepcion@example.test",
    checkOut: "11:00",
  },
  items: [
    gym,
    { ...gym, id: "excluded", enabled: false, content: "Marcador excluido" },
  ],
};
const answer = {
  status: "answered",
  locale: "en",
  answer:
    "The gym is in the adjoining hotel. Adults Only guests have free access, and guests in the family area pay a reduced rate of 10 euros.",
  citations: [{ id: "item:gym", quote: gym.content }],
};
const question = "Is the gym free for families?";
const day = () => new Date().toISOString().slice(0, 10);

beforeEach(() => documents.clear());

describe("Deni con IA: idioma y fuentes aprobadas", () => {
  it.each(["ALQUILER DE BICICLETAS", "Bicycle hire"])(
    "encuentra %s al preguntar por el alquiler de un vehículo y acepta el título como evidencia",
    async (title) => {
      const rental = {
        ...gym,
        id: "bikes",
        title,
        category: "service" as const,
        content: "Explora el paseo marítimo y sus alrededores en bici.",
      };
      const snapshot = { ...published, items: [gym, rental] };
      const result = await answerWithDeniAI(
        hotel,
        snapshot,
        "sabes si puedo alquilar algun vehiculo?",
        "auto",
        async ({ sources }) => {
          expect(sources[0]).toMatchObject({
            id: "item:bikes",
            citeServiceLabel: true,
          });
          return {
            status: "answered",
            locale: "es",
            answer:
              "El hotel ofrece alquiler de bicicletas. Para otros vehículos, consulta con recepción.",
            citations: [{ id: "item:bikes", quote: title }],
          };
        },
      );
      expect(result).toMatchObject({
        kind: "grounded",
        text: expect.stringContaining("alquiler de bicicletas"),
        sources: [{ label: title, excerpt: title }],
      });
    },
  );
  it.each([
    {
      category: "service" as const,
      title: "Alquiler de bicicletas desde 10 euros",
      answer: "Las bicicletas cuestan 10 euros.",
    },
    {
      category: "faq" as const,
      title: "¿Puedo alquilar un coche?",
      answer: "El hotel ofrece alquiler de coches.",
    },
  ])(
    "no toma un título como evidencia de un precio ni una pregunta de FAQ como hecho",
    async ({ category, title, answer }) => {
      const snapshot = {
        ...published,
        items: [
          {
            ...gym,
            id: "item",
            category,
            title,
            content: "Consulta las condiciones en recepción.",
          },
        ],
      };
      const result = await answerWithDeniAI(
        hotel,
        snapshot,
        "¿Qué puedo alquilar?",
        "es",
        async () => ({
          status: "answered",
          locale: "es",
          answer,
          citations: [{ id: "item:item", quote: title }],
        }),
      );
      expect(result.kind).toBe("fallback");
    },
  );
  it("contesta en inglés con todas las condiciones y muestra evidencia del hotel", async () => {
    const model = vi.fn(async () => answer);
    const result = await answerWithDeniAI(
      hotel,
      published,
      question,
      "auto",
      model,
    );
    expect(result).toMatchObject({
      kind: "grounded",
      text: answer.answer,
      sourceId: "information:7:item:gym",
      sources: [{ label: gym.title, excerpt: gym.content }],
    });
    expect(JSON.stringify(model.mock.calls)).not.toContain("Marcador excluido");
    expect(JSON.stringify(model.mock.calls)).not.toContain(
      published.values.receptionEmail,
    );
  });
  it("responde a la misma pregunta en español con el horario de cada hotel", async () => {
    for (const [id, time] of [
      ["hotel-a", "11:00"],
      ["hotel-b", "12:00"],
    ]) {
      const snapshot = {
        ...published,
        hotelId: id,
        values: { ...published.values, checkOut: time },
      };
      const result = await answerWithDeniAI(
        { ...hotel, id },
        snapshot,
        "¿A qué hora tengo que dejar la habitación?",
        "auto",
        async ({ sources }) => {
          const source = sources.find(({ id }) => id === "field:checkOut")!;
          expect(source.text).toBe(time);
          return {
            status: "answered",
            locale: "es",
            answer: `La salida es a las ${source.text}.`,
            citations: [{ id: source.id, quote: source.text }],
          };
        },
      );
      expect(result).toMatchObject({
        kind: "grounded",
        text: `La salida es a las ${time}.`,
      });
    }
  });
  it("acepta el valor completo de un campo de disponibilidad como evidencia", async () => {
    const snapshot = {
      ...published,
      values: { ...published.values, wifiAvailable: "yes" as const },
    };
    const result = await answerWithDeniAI(
      hotel,
      snapshot,
      "¿Hay wifi?",
      "es",
      async () => ({
        status: "answered",
        locale: "es",
        answer: "Sí, el hotel dispone de wifi.",
        citations: [{ id: "field:wifiAvailable", quote: "Sí" }],
      }),
    );
    expect(result.kind).toBe("grounded");
  });
  it.each([
    null,
    { ...published, hotelId: "hotel-b" },
    { ...published, approvedBy: "owner-b" },
  ])(
    "no consulta el modelo para una ficha sin aprobación del hotel",
    async (snapshot) => {
      const model = vi.fn();
      const result = await answerWithDeniAI(
        hotel,
        snapshot,
        question,
        "auto",
        model,
      );
      expect(result).toMatchObject({
        kind: "fallback",
        text: expect.stringContaining("Please contact reception."),
      });
      expect(model).not.toHaveBeenCalled();
    },
  );
  it.each([
    { ...answer, citations: [{ id: "item:foreign", quote: gym.content }] },
    { ...answer, citations: [{ id: "item:gym", quote: gym.title }] },
    {
      ...answer,
      citations: [{ id: "item:gym", quote: "La tarifa es de 15 euros." }],
    },
    { ...answer, answer: "The gym costs 15 euros." },
    { ...answer, status: "unknown", answer: "", citations: [] },
    { ...answer, citations: [] },
  ])(
    "deriva ante un modelo sin sustento o con cifras ajenas a la cita",
    async (result) => {
      const fallback = await answerWithDeniAI(
        hotel,
        published,
        question,
        "auto",
        async () => result,
      );
      expect(fallback).toMatchObject({
        kind: "fallback",
        sourceId: null,
        text: expect.stringContaining(published.values.receptionEmail),
      });
    },
  );
  it("deriva sin mostrar credenciales del hotel ni errores internos", async () => {
    const model = vi
      .fn()
      .mockRejectedValue(new Error("Error sensible del proveedor"));
    const protectedResult = await answerWithDeniAI(
      hotel,
      published,
      "What's the wifi password?",
      "auto",
      model,
    );
    expect(protectedResult.kind).toBe("fallback");
    expect(model).not.toHaveBeenCalled();
    const failed = await answerWithDeniAI(
      hotel,
      published,
      "¿A qué hora puedo salir?",
      "auto",
      model,
    );
    expect(failed.text).toContain("Contacta con recepción");
    expect(failed.text).not.toContain("Error sensible");
  });
  it("prioriza el elemento pertinente y no corta condiciones al ajustar el contexto", () => {
    const long = "Otro servicio. ".repeat(250);
    const snapshot = {
      ...published,
      items: [
        ...Array.from({ length: 24 }, (_, i) => ({
          ...gym,
          id: `unrelated-${i}`,
          title: `Otro servicio ${i}`,
          content: long,
        })),
        gym,
      ],
    };
    const sources = approvedChatSources(
      snapshot,
      "¿Cuánto cuesta el acceso al gimnasio?",
    );
    expect(sources[0]).toMatchObject({ id: "item:gym", text: gym.content });
    expect(JSON.stringify(sources).length).toBeLessThanOrEqual(
      MAX_CHAT_CONTEXT + 2,
    );
    expect(
      sources
        .filter((source) => source.id.startsWith("item:unrelated"))
        .every((source) => source.text === long),
    ).toBe(true);
  });
});

describe("Deni con IA: proveedor y cupos independientes", () => {
  const env = {
    ALLOW_PAID_CHAT_AI_CALLS: "true",
    OPENAI_CHAT_MODEL: "model-fixture",
    OPENAI_API_KEY: "fixture",
    CHAT_AI_DAILY_CALL_LIMIT: "3",
    NODE_ENV: "development",
  };

  it.each([
    {
      ALLOW_PAID_CHAT_AI_CALLS: "false",
      ALLOW_PAID_AI_CALLS: "true",
      IMPORT_AI_DAILY_CALL_LIMIT: "unlimited",
    },
    { CHAT_AI_DAILY_CALL_LIMIT: "unlimited" },
    { CHAT_AI_DAILY_CALL_LIMIT: "61" },
    { HEYDENI_TEST: "1" },
    { NODE_ENV: "test" },
  ])("exige un cupo de chat válido y bloqueo en pruebas", (change) => {
    expect(chatAIConfig({ ...env, ...change })).toBeNull();
  });
  it("permite quitar el cupo únicamente durante el uso local autorizado", () => {
    const local = {
      ...env,
      CHAT_AI_DAILY_CALL_LIMIT: "unlimited",
      FIREBASE_PROJECT_ID: "demo-heydeni",
      FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
      FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
      APP_ORIGIN: "http://127.0.0.1:3000",
    };
    expect(chatAIConfig(local)).toMatchObject({ dailyLimit: null });
    expect(
      chatAIConfig({ ...local, FIREBASE_PROJECT_ID: "production" }),
    ).toBeNull();
    expect(chatAIConfig({ ...local, HEYDENI_TEST: "1" })).toBeNull();
    expect(
      chatAIConfig({ ...local, ALLOW_PAID_CHAT_AI_CALLS: "false" }),
    ).toBeNull();
  });
  it("registra las llamadas sin cupo incluso cuando se superaron ambos límites", async () => {
    const globalPath = `chatDailyUsage/${day()}`;
    const hotelPath = `hotels/${hotel.id}/${globalPath}`;
    documents.set(globalPath, { calls: 60 });
    documents.set(hotelPath, { calls: 10 });
    await reserveChatCall(hotel.id, null);
    expect(documents.get(globalPath)?.calls).toBe(61);
    expect(documents.get(hotelPath)).toMatchObject({
      calls: 11,
      hotelId: hotel.id,
    });
    await expect(reserveChatCall(hotel.id, 60)).rejects.toThrow();
  });
  it("desactiva el chat al vencer el plazo de una prueba", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-29T16:00:00Z"));
      const trial = {
        ...env,
        CHAT_AI_TRIAL_EXPIRES_AT: "2026-11-29T16:30:00Z",
      };
      expect(chatAIConfig(trial)?.dailyLimit).toBe(3);
      expect(
        chatAIConfig({ ...trial, CHAT_AI_TRIAL_EXPIRES_AT: "error" }),
      ).toBeNull();
      vi.setSystemTime(new Date(trial.CHAT_AI_TRIAL_EXPIRES_AT));
      expect(chatAIConfig(trial)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it("reserva antes de enviar y usa Responses con salida estructurada", async () => {
    const send = vi.fn<typeof fetch>(async (url, init) => {
      expect(url).toBe("https://api.openai.com/v1/responses");
      expect(
        documents.get(`hotels/${hotel.id}/chatDailyUsage/${day()}`)?.calls,
      ).toBe(1);
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({
        store: false,
        max_output_tokens: 1000,
        text: { format: { name: "hotel_answer", strict: true } },
      });
      expect(body.tools).toBeUndefined();
      expect(body.instructions).toContain("Habla en nombre del hotel");
      expect(body.instructions).toContain("Reserva toda atribución y evidencia para citations");
      expect(body.instructions).toContain("mantén ese alcance");
      expect(body.instructions).toContain("Omite los datos sin confirmar");
      expect(body.instructions).toContain("si no consta ninguna parte útil confirmada");
      expect(body.instructions).not.toContain("indica qué falta por confirmar");
      return Response.json({
        status: "completed",
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: JSON.stringify(answer) }],
          },
        ],
        usage: { input_tokens: 200, output_tokens: 80 },
      });
    });
    const result = await answerWithDeniAI(
      hotel,
      published,
      question,
      "auto",
      openAIDeniModel(hotel.id, chatAIConfig(env)!, send),
    );
    expect(result.kind).toBe("grounded");
    expect(send).toHaveBeenCalledTimes(1);
    expect(
      documents.get(`hotels/${hotel.id}/chatDailyUsage/${day()}`),
    ).toHaveProperty("completed");
    expect(JSON.stringify([...documents.values()])).not.toContain(question);
  });
  it("aplica el cupo por hotel y el global sin llamar al proveedor tras agotarlos", async () => {
    documents.set(`hotels/${hotel.id}/chatDailyUsage/${day()}`, { calls: 10 });
    await expect(reserveChatCall(hotel.id, 20)).rejects.toThrow();
    documents.set(`chatDailyUsage/${day()}`, { calls: 20 });
    await expect(reserveChatCall("hotel-b", 20)).rejects.toThrow();
    expect(documents.has(`hotels/hotel-b/chatDailyUsage/${day()}`)).toBe(false);
  });
  it("devuelve el contacto si el proveedor falla y conserva la reserva", async () => {
    const provider = vi.fn(async () => new Response(null, { status: 503 }));
    const model = openAIDeniModel(
      hotel.id,
      chatAIConfig({ ...env, CHAT_AI_DAILY_CALL_LIMIT: "1" })!,
      provider,
    );
    expect(
      (await answerWithDeniAI(hotel, published, question, "auto", model)).kind,
    ).toBe("fallback");
    expect(
      (await answerWithDeniAI(hotel, published, question, "auto", model)).kind,
    ).toBe("fallback");
    expect(provider).toHaveBeenCalledTimes(1);
    expect(documents.get(`chatDailyUsage/${day()}`)?.calls).toBe(1);
  });

  it.each([
    [
      { error: { code: "insufficient_quota", message: "texto privado del proveedor" } },
      429,
      { reason: "http", status: 429, code: "insufficient_quota" },
    ],
    [
      { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } },
      200,
      { reason: "incomplete", code: "max_output_tokens" },
    ],
  ])("registra solo el motivo normalizado del fallo (%j)", async (payload, status, failure) => {
    const provider = vi.fn(async () => Response.json(payload, { status }));
    const model = openAIDeniModel(hotel.id, chatAIConfig(env)!, provider);
    expect((await answerWithDeniAI(hotel, published, question, "auto", model)).kind).toBe("fallback");
    const usage = documents.get(`hotels/${hotel.id}/chatDailyUsage/${day()}`);
    expect(usage?.lastFailure).toEqual(failure);
    expect(JSON.stringify(usage)).not.toContain("texto privado del proveedor");
    expect(JSON.stringify(usage)).not.toContain(question);
  });
});
