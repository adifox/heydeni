import { beforeEach, describe, expect, it, vi } from "vitest";
const pipelineMocks = vi.hoisted(() => ({
  crawl: vi.fn(),
  config: vi.fn(),
  model: vi.fn(),
}));
vi.mock("../../src/lib/importer/crawl", () => ({
  crawlHotel: pipelineMocks.crawl,
}));
vi.mock("../../src/lib/importer/openai-model", () => ({
  aiConfig: pipelineMocks.config,
  openAIModel: () => pipelineMocks.model,
}));
const state = vi.hoisted(() => ({
  documents: new Map<string, Record<string, unknown>>(),
  writes: [] as string[],
}));
vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/firebase", () => {
  type Reference = {
    path: string;
    collection: (name: string) => { doc: (id: string) => Reference };
  };
  const ref = (path: string): Reference => ({
    path,
    collection: (name) => ({ doc: (id) => ref(`${path}/${name}/${id}`) }),
  });
  return {
    firebase: () => ({
      db: {
        collection: (name: string) => ({
          doc: (id: string) => ref(`${name}/${id}`),
        }),
        runTransaction: async (body: (tx: unknown) => Promise<void>) =>
          body({
            get: async (target: { path: string }) => ({
              data: () => state.documents.get(target.path),
            }),
            set: (target: { path: string }, data: Record<string, unknown>) => {
              state.writes.push(target.path);
              state.documents.set(target.path, data);
            },
            update: (
              target: { path: string },
              data: Record<string, unknown>,
            ) => {
              state.writes.push(target.path);
              state.documents.set(target.path, {
                ...state.documents.get(target.path),
                ...data,
              });
            },
          }),
      },
    }),
  };
});
import {
  extractHotelWebsite,
  reserveAICall,
} from "../../src/lib/importer/pipeline";
const context = {
  hotelId: "hotel-a",
  hotelName: "Hotel A",
  website: "https://hotel.example.com/",
  jobId: "job-a",
  leaseToken: "lease-fixture",
  allowAI: true,
};
const day = () => new Date().toISOString().slice(0, 10);
beforeEach(() => {
  state.documents.clear();
  state.writes = [];
  state.documents.set("imports/job-a", {
    hotelId: context.hotelId,
    status: "running",
    leaseToken: context.leaseToken,
    leaseUntil: Date.now() + 120000,
  });
});
describe("reservas de IA: coste acotado y recuperación", () => {
  it("reserva una vez antes de llamar y no repite la reserva del mismo trabajo", async () => {
    await reserveAICall(context, 5);
    expect(state.documents.get(`aiDailyUsage/${day()}`)?.calls).toBe(1);
    expect(
      state.documents.get(`hotels/hotel-a/aiDailyUsage/${day()}`)?.calls,
    ).toBe(1);
    await expect(reserveAICall(context, 5)).rejects.toThrow();
    expect(state.writes).toHaveLength(3);
  });
  it("respeta el límite global sin reservar el trabajo", async () => {
    state.documents.set(`aiDailyUsage/${day()}`, { calls: 5 });
    await expect(reserveAICall(context, 5)).rejects.toThrow();
    expect(state.writes).toHaveLength(0);
  });
  it("respeta el máximo de tres llamadas por hotel", async () => {
    state.documents.set(`hotels/hotel-a/aiDailyUsage/${day()}`, { calls: 3 });
    await expect(reserveAICall(context, 10)).rejects.toThrow();
    expect(state.writes).toHaveLength(0);
  });
  it("sin cupo permite más llamadas y sigue contando el consumo global y por hotel", async () => {
    state.documents.set(`aiDailyUsage/${day()}`, { calls: 20 });
    state.documents.set(`hotels/hotel-a/aiDailyUsage/${day()}`, { calls: 3 });
    await reserveAICall(context, null);
    expect(state.documents.get(`aiDailyUsage/${day()}`)?.calls).toBe(21);
    expect(
      state.documents.get(`hotels/hotel-a/aiDailyUsage/${day()}`)?.calls,
    ).toBe(4);
    await expect(reserveAICall(context, null)).rejects.toThrow();
    expect(state.writes).toHaveLength(3);
  });
  it("sin cupo mantiene el aislamiento y al restaurarlo respeta el consumo acumulado", async () => {
    await expect(
      reserveAICall({ ...context, hotelId: "other" }, null),
    ).rejects.toThrow();
    state.documents.set(`aiDailyUsage/${day()}`, { calls: 5 });
    await reserveAICall(context, null);
    state.documents.set("imports/job-a", {
      ...state.documents.get("imports/job-a"),
      aiReserved: false,
    });
    await expect(reserveAICall(context, 5)).rejects.toThrow();
    expect(state.documents.get(`aiDailyUsage/${day()}`)?.calls).toBe(6);
  });
  it.each([
    { hotelId: "other" },
    { leaseToken: "other" },
    { leaseUntil: 0 },
    { leaseUntil: undefined },
    { status: "completed" },
  ])("no reserva para un tenant o ejecución no autorizados", async (change) => {
    state.documents.set("imports/job-a", {
      ...state.documents.get("imports/job-a"),
      ...change,
    });
    await expect(reserveAICall(context, 5)).rejects.toThrow();
    expect(state.writes).toHaveLength(0);
  });
  it.each([0, 21, -1])(
    "rechaza límites inválidos sin escribir",
    async (limit) => {
      await expect(reserveAICall(context, limit)).rejects.toThrow();
      expect(state.writes).toHaveLength(0);
    },
  );
  it("rechaza contadores corruptos sin reiniciar el presupuesto", async () => {
    state.documents.set(`aiDailyUsage/${day()}`, { calls: -1 });
    await expect(reserveAICall(context, 5)).rejects.toThrow();
    expect(state.writes).toHaveLength(0);
  });
});

describe("integración del agente con el importador (sin red)", () => {
  beforeEach(() => {
    pipelineMocks.crawl.mockReset();
    pipelineMocks.config.mockReset();
    pipelineMocks.model.mockReset();
    pipelineMocks.crawl.mockImplementation(async (_url, _download, collect) => {
      collect({
        id: "p1",
        url: context.website,
        text: "Breakfast starts at 07:30 every day.",
        fetchedAt: "2026-11-22",
      });
      return {
        proposals: { name: [{ value: "Hotel A", sources: [] }] },
        pagesRead: 1,
        warnings: [],
      };
    });
    pipelineMocks.config.mockReturnValue({ dailyLimit: 5 });
    pipelineMocks.model.mockResolvedValue({
      data: {
        items: [],
        facts: [
          {
            field: "breakfastStart",
            value: "07:30",
            pageId: "p1",
            quote: "Breakfast starts at 07:30 every day.",
          },
        ],
      },
      inputTokens: 80,
      outputTokens: 40,
    });
  });
  it("conserva el modo básico para trabajos sin activación explícita", async () => {
    const result = await extractHotelWebsite(context.website, {
      ...context,
      allowAI: false,
    });
    expect(result.extraction?.mode).toBe("rules");
    expect(pipelineMocks.config).not.toHaveBeenCalled();
    expect(pipelineMocks.model).not.toHaveBeenCalled();
    expect(state.writes).toHaveLength(0);
  });
  it("combina propuestas y registra consumo tras reservar", async () => {
    const result = await extractHotelWebsite(context.website, context);
    expect(result.proposals.breakfastStart?.[0].value).toBe("07:30");
    expect(result.proposals.name?.[0].value).toBe("Hotel A");
    expect(result.extraction).toEqual({
      mode: "ai",
      inputTokens: 80,
      outputTokens: 40,
    });
    expect(state.documents.get("imports/job-a")?.aiReserved).toBe(true);
  });
  it("conserva el resultado básico ante fallo del proveedor sin divulgar su respuesta ni repetir el pago", async () => {
    pipelineMocks.model.mockRejectedValue(
      new Error("PRIVATE_PROVIDER_RESPONSE"),
    );
    const result = await extractHotelWebsite(context.website, context);
    expect(result.extraction).toEqual({
      mode: "rules_fallback",
      inputTokens: null,
      outputTokens: null,
    });
    expect(result.proposals.name?.[0].value).toBe("Hotel A");
    expect(result.warnings).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain("PRIVATE_PROVIDER_RESPONSE");
    await extractHotelWebsite(context.website, context);
    expect(pipelineMocks.model).toHaveBeenCalledTimes(1);
  });
  it("no llama al proveedor si falla la configuración", async () => {
    pipelineMocks.config.mockImplementation(() => {
      throw new Error("invalid config");
    });
    const result = await extractHotelWebsite(context.website, context);
    expect(result.extraction?.mode).toBe("rules_fallback");
    expect(state.writes).toHaveLength(0);
    expect(pipelineMocks.model).not.toHaveBeenCalled();
  });
  it("no llama al proveedor si el presupuesto está agotado", async () => {
    state.documents.set(`aiDailyUsage/${day()}`, { calls: 5 });
    const result = await extractHotelWebsite(context.website, context);
    expect(result.extraction?.mode).toBe("rules_fallback");
    expect(pipelineMocks.model).not.toHaveBeenCalled();
    expect(state.writes).toHaveLength(0);
  });
  it("el modo local sin cupo ejecuta la extracción aunque el recuento supere los límites anteriores", async () => {
    pipelineMocks.config.mockReturnValue({ dailyLimit: null });
    state.documents.set(`aiDailyUsage/${day()}`, { calls: 20 });
    state.documents.set(`hotels/hotel-a/aiDailyUsage/${day()}`, { calls: 3 });
    const result = await extractHotelWebsite(context.website, context);
    expect(result.extraction?.mode).toBe("ai");
    expect(pipelineMocks.model).toHaveBeenCalledTimes(1);
  });
});
