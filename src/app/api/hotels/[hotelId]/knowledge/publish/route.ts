import { api, readInput } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { publishInformationSchema } from "@/lib/information";
import { publishInformation } from "@/lib/knowledge";
export const runtime = "nodejs";
export async function POST(
  request: Request,
  context: { params: Promise<{ hotelId: string }> },
) {
  return api(async () => {
    const { uid } = await requireUser();
    const { hotelId } = await context.params;
    const input = await readInput(request, publishInformationSchema);
    return {
      knowledge: await publishInformation(uid, hotelId, input.revision),
    };
  });
}
