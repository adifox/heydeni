import { api, readInput } from "@/lib/http";
import { saveInformationSchema } from "@/lib/information";
import { requireUser } from "@/lib/auth";
import { readKnowledge, saveInformation } from "@/lib/knowledge";
export const runtime = "nodejs";
export async function PUT(
  request: Request,
  context: { params: Promise<{ hotelId: string }> },
) {
  return api(async () => {
    const user = await requireUser();
    const { hotelId } = await context.params;
    const input = await readInput(request, saveInformationSchema, 370000);
    return {
      knowledge: await saveInformation(
        user.uid,
        hotelId,
        input.revision,
        input.values,
        input.items,
        input.guestAnswerEdits,
      ),
    };
  });
}
export async function GET(
  _request: Request,
  context: { params: Promise<{ hotelId: string }> },
) {
  return api(async () => {
    const user = await requireUser();
    const { hotelId } = await context.params;
    return { knowledge: await readKnowledge(user.uid, hotelId) };
  });
}
