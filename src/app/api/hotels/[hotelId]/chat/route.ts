import { api, readInput } from "@/lib/http";
import { chatSchema } from "@/lib/contracts";
import { requireUser } from "@/lib/auth";
import { hotelForUser } from "@/lib/hotels";
import { readKnowledge } from "@/lib/knowledge";
import { answerWithApprovedInformation } from "@/lib/deni";
import { answerWithDeniAI, approvedForChat, chatFallback } from "@/lib/deni-ai";
import { chatAIConfig, openAIDeniModel } from "@/lib/deni-provider";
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
    const config = chatAIConfig();
    if (config) {
      const answer = await answerWithDeniAI(
        hotel,
        knowledge.published,
        input.question,
        input.locale,
        openAIDeniModel(hotelId, config),
      );
      if (knowledge.published) {
        const current = approvedForChat(
          hotel,
          (await readKnowledge(user.uid, hotelId)).published,
        );
        if (current?.version !== knowledge.published?.version) {
          return {
            answer: chatFallback(current, input.question, input.locale),
            simulated: false,
          };
        }
      }
      return { answer, simulated: false };
    }
    return {
      answer: answerWithApprovedInformation(
        hotel,
        knowledge.published,
        input.question,
        input.locale === "auto" ? "es" : input.locale,
      ),
      simulated: true,
    };
  });
}
