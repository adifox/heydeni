import {
  requestStructuredResponse,
  type OpenAIConfig,
} from "../openai-responses";
import { localConfig } from "../local-config";
import {
  agentOutputSchema,
  EXTRACTION_INSTRUCTIONS,
  extractionInput,
  MAX_OUTPUT_TOKENS,
  type ExtractModel,
} from "./agent";

export type AIConfig = OpenAIConfig & { dailyLimit: number | null };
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

export function openAIModel(
  config: AIConfig,
  send: typeof fetch = fetch,
): ExtractModel {
  return (input) =>
    requestStructuredResponse(
      config,
      {
        instructions: EXTRACTION_INSTRUCTIONS,
        input: extractionInput(input),
        name: "hotel_extraction",
        schema: agentOutputSchema,
        timeoutMs: 45000,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
      },
      send,
    );
}
