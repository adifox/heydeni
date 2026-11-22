import { z } from "zod";
import { localConfig } from "../local-config";
import {
  agentOutputSchema,
  EXTRACTION_INSTRUCTIONS,
  extractionInput,
  MAX_OUTPUT_TOKENS,
  type ExtractModel,
} from "./agent";

export type AIConfig = {
  apiKey: string;
  model: string;
  dailyLimit: number | null;
  reasoningEffort?: "none" | "low" | "medium" | "high";
};
export function aiConfig(
  env: Record<string, string | undefined> = process.env,
): AIConfig | null {
  if (!env.IMPORT_EXTRACTION_MODE || env.IMPORT_EXTRACTION_MODE === "rules")
    return null;
  if (env.IMPORT_EXTRACTION_MODE !== "openai")
    throw new Error("Modo de extracción no admitido.");
  if (
    env.HEYDENI_TEST === "1" ||
    env.NODE_ENV === "test" ||
    env.ALLOW_PAID_AI_CALLS !== "true"
  )
    throw new Error("Las llamadas de pago están desactivadas.");
  const unlimited = env.IMPORT_AI_DAILY_CALL_LIMIT === "unlimited";
  if (unlimited) localConfig(env);
  const dailyLimit = unlimited ? null : Number(env.IMPORT_AI_DAILY_CALL_LIMIT);
  const reasoningEffort = env.OPENAI_EXTRACTION_REASONING_EFFORT?.trim();
  if (
    reasoningEffort &&
    !["none", "low", "medium", "high"].includes(reasoningEffort)
  )
    throw new Error("Nivel de razonamiento no válido.");
  if (
    !env.OPENAI_API_KEY ||
    !env.OPENAI_EXTRACTION_MODEL ||
    (dailyLimit !== null &&
      (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 20))
  )
    throw new Error(
      "La extracción IA requiere clave, modelo y límite diario entre 1 y 20, o unlimited en el entorno local.",
    );
  return {
    apiKey: env.OPENAI_API_KEY,
    model: env.OPENAI_EXTRACTION_MODEL,
    dailyLimit,
    ...(reasoningEffort
      ? { reasoningEffort: reasoningEffort as AIConfig["reasoningEffort"] }
      : {}),
  };
}

// Cliente mínimo con destino fijo: sin herramientas, sin reintentos automáticos y sin persistencia de respuesta solicitada.
export function openAIModel(
  config: AIConfig,
  send: typeof fetch = fetch,
): ExtractModel {
  return async (input) => {
    const response = await send("https://api.openai.com/v1/responses", {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        model: config.model,
        store: false,
        max_output_tokens: MAX_OUTPUT_TOKENS,
        ...(config.reasoningEffort
          ? { reasoning: { effort: config.reasoningEffort } }
          : {}),
        instructions: EXTRACTION_INSTRUCTIONS,
        input: [{ role: "user", content: extractionInput(input) }],
        text: {
          format: {
            type: "json_schema",
            name: "hotel_extraction",
            strict: true,
            schema: z.toJSONSchema(agentOutputSchema),
          },
        },
      }),
    });
    if (!response.ok)
      throw new Error("El proveedor de IA no ha completado la extracción.");
    // Incluso una respuesta inesperada del proveedor queda limitada antes de leerla en memoria.
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Respuesta de IA vacía.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > 512000) {
        await reader.cancel();
        throw new Error("Respuesta de IA demasiado grande.");
      }
      chunks.push(part.value);
    }
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
      status?: string;
      output?: {
        type?: string;
        content?: { type?: string; text?: string }[];
      }[];
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    if (payload.status !== "completed")
      throw new Error("La extracción IA no se ha completado.");
    const messages =
      payload.output?.filter((item) => item.type === "message") ?? [];
    if (
      messages.some((item) =>
        item.content?.some((content) => content.type === "refusal"),
      )
    )
      throw new Error("El proveedor no ha generado la ficha.");
    const texts = messages
      .flatMap((item) => item.content ?? [])
      .filter((content) => content.type === "output_text");
    if (texts.length !== 1 || !texts[0].text)
      throw new Error("La extracción IA no contiene una ficha válida.");
    const tokens = (value: unknown) =>
      typeof value === "number" && Number.isSafeInteger(value) && value >= 0
        ? value
        : null;
    return {
      data: JSON.parse(texts[0].text),
      inputTokens: tokens(payload.usage?.input_tokens),
      outputTokens: tokens(payload.usage?.output_tokens),
    };
  };
}
