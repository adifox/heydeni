import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AppError } from "./contracts";
import { appConfig, isAllowedAppOrigin } from "./app-config";

export async function readInput<T>(
  request: Request,
  schema: z.ZodType<T>,
  maxBytes = 16384,
): Promise<T> {
  requireAllowedOrigin(request);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new AppError(415, "Se necesita una petición JSON.");
  const text = await readTextBody(request, maxBytes);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new AppError(400, "Los datos no tienen un formato válido.");
  }
  const result = schema.safeParse(body);
  if (!result.success)
    throw new AppError(
      400,
      "Revisa los campos: hay datos incompletos o no válidos.",
    );
  return result.data;
}

export function requireAllowedOrigin(request: Request) {
  if (!isAllowedAppOrigin(request.headers.get("origin"), appConfig()))
    throw new AppError(403, "Origen de la petición no permitido.");
}

export async function readBody(request: Request, maxBytes: number) {
  const reader = request.body?.getReader();
  if (!reader) throw new AppError(400, "Faltan datos.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.length;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new AppError(413, "La petición es demasiado grande.");
    }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks);
}

export async function readTextBody(request: Request, maxBytes: number) {
  return (await readBody(request, maxBytes)).toString("utf8");
}

export async function api(operation: () => Promise<unknown>, status = 200) {
  try {
    return NextResponse.json(await operation(), {
      status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const known = error instanceof AppError;
    return NextResponse.json(
      {
        error: known
          ? error.message
          : process.env.FIREBASE_MODE === "cloud"
            ? "No se ha podido completar la operación. Inténtalo de nuevo más tarde."
            : "No se ha podido completar la operación. Comprueba que los emuladores están en marcha.",
      },
      {
        status: known ? error.status : 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}

// Límite básico por proceso para el entorno local; no se presenta como protección de producción.
const attempts = new Map<string, { count: number; until: number }>();
export function limitAuth(action: string) {
  const now = Date.now();
  const record = attempts.get(action);
  if (!record || record.until < now) {
    attempts.set(action, { count: 1, until: now + 60000 });
    return;
  }
  if (++record.count > 30)
    throw new AppError(
      429,
      "Demasiados intentos. Espera un minuto y vuelve a probar.",
    );
}
