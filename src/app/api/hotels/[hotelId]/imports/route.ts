import { z } from "zod";
import { api, readInput } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { latestImport, queueImport } from "@/lib/import-jobs";
import { readKnowledge } from "@/lib/knowledge";
import { ImportError } from "@/lib/importer/network";
import { AppError } from "@/lib/contracts";
import { importSummary } from "@/lib/information";
import { appConfig } from "@/lib/app-config";
type Context = { params: Promise<{ hotelId: string }> };
export const runtime = "nodejs";
export async function GET(_request: Request, context: Context) {
  return api(async () => {
    const { uid } = await requireUser();
    const { hotelId } = await context.params;
    return {
      job: importSummary(await latestImport(uid, hotelId)),
      knowledge: await readKnowledge(uid, hotelId),
    };
  });
}
export async function POST(request: Request, context: Context) {
  return api(async () => {
    const { uid } = await requireUser();
    const { hotelId } = await context.params;
    await readInput(request, z.object({}).strict());
    if (appConfig().mode === "cloud")
      throw new AppError(503, "En este entorno, completa la ficha o importa un PDF o Word.");
    try {
      return { job: importSummary(await queueImport(uid, hotelId)) };
    } catch (error) {
      if (error instanceof ImportError) throw new AppError(400, error.message);
      throw error;
    }
  }, 202);
}
