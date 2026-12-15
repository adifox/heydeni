import { z } from "zod";
import { api, limitAuth, readInput } from "@/lib/http";
import { AppError, credentialsSchema } from "@/lib/contracts";
import { authRequest, endSession, startSession } from "@/lib/auth";
import { createDemo } from "@/lib/demo";
import { appConfig } from "@/lib/app-config";

export const runtime = "nodejs";
export async function POST(
  request: Request,
  context: { params: Promise<{ action: string }> },
) {
  return api(async () => {
    const { action } = await context.params;
    limitAuth(action);
    if (action === "logout") {
      await readInput(request, z.object({}).strict());
      await endSession();
    } else if (action === "demo") {
      if (appConfig().mode === "cloud") throw new AppError(404, "Operación no disponible.");
      const { variant } = await readInput(
        request,
        z
          .object({ variant: z.enum(["brisa", "sierra"]).default("brisa") })
          .strict(),
      );
      const { credentials } = await createDemo(variant);
      await startSession(credentials.idToken);
    } else if (action === "reset") {
      const { email } = await readInput(
        request,
        z.object({ email: z.email().max(254) }).strict(),
      );
      try {
        await authRequest("sendOobCode", {
          email,
          requestType: "PASSWORD_RESET",
        });
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
      }
    } else if (action === "register" || action === "login") {
      const data = await readInput(request, credentialsSchema);
      const result = await authRequest(
        action === "register" ? "signUp" : "signInWithPassword",
        { ...data, returnSecureToken: true },
      );
      await startSession(result.idToken);
    } else {
      throw new AppError(404, "Operación no disponible.");
    }
    return { ok: true };
  });
}
