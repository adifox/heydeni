import { api, readInput } from "@/lib/http";
import { hotelUpdateSchema } from "@/lib/contracts";
import { requireUser } from "@/lib/auth";
import { hotelForUser, updateHotel } from "@/lib/hotels";
import { readKnowledge } from "@/lib/knowledge";
type Context = { params: Promise<{ hotelId: string }> };
export const runtime = "nodejs";
export async function GET(_request: Request, context: Context) {
  return api(async () => {
    const user = await requireUser();
    const { hotelId } = await context.params;
    return {
      hotel: await hotelForUser(user.uid, hotelId),
      knowledge: await readKnowledge(user.uid, hotelId),
    };
  });
}
export async function PATCH(request: Request, context: Context) {
  return api(async () => {
    const user = await requireUser();
    const { hotelId } = await context.params;
    await updateHotel(
      user.uid,
      hotelId,
      await readInput(request, hotelUpdateSchema),
    );
    return { ok: true };
  });
}
