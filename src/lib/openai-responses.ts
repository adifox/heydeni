import { z } from "zod";

export type OpenAIConfig = {
  apiKey: string;
  model: string;
  reasoningEffort?: "none" | "low" | "medium" | "high";
};

const providerCodes = new Set([
  "invalid_api_key", "insufficient_quota", "rate_limit_exceeded", "model_not_found",
  "invalid_json_schema", "unsupported_parameter", "unsupported_value", "invalid_value",
  "context_length_exceeded", "server_error",
  "credit_balance_exhausted", "organization_usage_limit_exceeded", "organization_spend_limit_exceeded",
  "project_spend_limit_exceeded", "api_key_spend_limit_exceeded", "slow_down",
]);

type OpenAIResponseFailure = {
  reason: "http" | "incomplete" | "invalid_output";
  status?: number;
  code?: string;
};

export class OpenAIResponseError extends Error {
  constructor(readonly failure: OpenAIResponseFailure) {
    super("El proveedor de IA no ha completado la petición.");
  }
}

async function readProviderJson(response: Response, maxBytes: number): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Respuesta de IA vacía.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.length;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("Respuesta de IA demasiado grande.");
    }
    chunks.push(part.value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

// Transporte compartido por el importador y el chat. El destino y los límites
// los fija el servidor, sin herramientas ni reintentos automáticos.
export async function requestStructuredResponse(
  config: OpenAIConfig,
  request: {
    instructions: string;
    input: string;
    name: string;
    schema: z.ZodType;
    timeoutMs: number;
    signal?: AbortSignal;
    maxOutputTokens: number;
  },
  send: typeof fetch = fetch,
): Promise<{
  data: unknown;
  inputTokens: number | null;
  outputTokens: number | null;
}> {
  const timeout = AbortSignal.timeout(request.timeoutMs);
  const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
  signal.throwIfAborted();
  const response = await send("https://api.openai.com/v1/responses", {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    signal,
    body: JSON.stringify({
      model: config.model,
      store: false,
      max_output_tokens: request.maxOutputTokens,
      ...(config.reasoningEffort
        ? { reasoning: { effort: config.reasoningEffort } }
        : {}),
      instructions: request.instructions,
      input: [{ role: "user", content: request.input }],
      text: {
        format: {
          type: "json_schema",
          name: request.name,
          strict: true,
          schema: z.toJSONSchema(request.schema),
        },
      },
    }),
  });
  if (!response.ok) {
    const payload = await readProviderJson(response, 16_384).catch(() => null) as
      { error?: { code?: string } } | null;
    const code = payload?.error?.code;
    throw new OpenAIResponseError({
      reason: "http",
      status: response.status,
      ...(code && providerCodes.has(code) ? { code } : {}),
    });
  }
  const payload = await readProviderJson(response, 512000) as {
    status?: string;
    incomplete_details?: { reason?: string };
    output?: { type?: string; content?: { type?: string; text?: string }[] }[];
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  if (payload.status !== "completed") {
    const code = payload.incomplete_details?.reason;
    throw new OpenAIResponseError({
      reason: "incomplete",
      ...(code === "max_output_tokens" || code === "content_filter" ? { code } : {}),
    });
  }
  const content = (payload.output ?? [])
    .filter((item) => item.type === "message")
    .flatMap((item) => item.content ?? []);
  const texts = content.filter((part) => part.type === "output_text");
  if (
    content.some((part) => part.type === "refusal") ||
    texts.length !== 1 ||
    !texts[0].text
  ) {
    throw new OpenAIResponseError({ reason: "invalid_output" });
  }
  const tokens = (value: unknown) =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0
      ? value
      : null;
  return {
    data: JSON.parse(texts[0].text),
    inputTokens: tokens(payload.usage?.input_tokens),
    outputTokens: tokens(payload.usage?.output_tokens),
  };
}
