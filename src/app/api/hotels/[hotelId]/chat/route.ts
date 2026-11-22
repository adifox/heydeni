import { api, readInput } from "@/lib/http";
import { chatSchema } from "@/lib/contracts";
import { requireUser } from "@/lib/auth";
import { hotelForUser } from "@/lib/hotels";
import { readKnowledge } from "@/lib/knowledge";
import { answerWithApprovedInformation } from "@/lib/deni";
export const runtime = "nodejs";
export async function POST(
  request: Request,
  context: { params: Promise<{ hotelId: string }> },
) {
  return api(async () => {
    const user = await requireUser();
    const { hotelId } = await context.params;
    const hotel = await hotelForUser(user.uid, hotelId);
    const input = await readInput(request, chatSchema);
    const knowledge = await readKnowledge(user.uid, hotelId);
    return {
      answer: answerWithApprovedInformation(
        hotel,
        knowledge.published,
        input.question,
        input.locale,
      ),
      simulated: true,
    };
  });
}
