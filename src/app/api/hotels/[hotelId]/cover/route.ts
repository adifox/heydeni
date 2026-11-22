import { z } from "zod";
import { api, readInput } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { readHotelCover, saveHotelCover } from "@/lib/hotel-cover";
const coverSchema = z
  .object({ imageUrl: z.string().trim().max(2048).nullable() })
  .strict();
type Context = { params: Promise<{ hotelId: string }> };
export const runtime = "nodejs";
export async function GET(_request: Request, context: Context) {
  return api(async () => {
    const user = await requireUser();
    const { hotelId } = await context.params;
    return readHotelCover(user.uid, hotelId);
  });
}
export async function PATCH(request: Request, context: Context) {
  return api(async () => {
    const user = await requireUser();
    const { hotelId } = await context.params;
    const input = await readInput(request, coverSchema);
    return saveHotelCover(user.uid, hotelId, input.imageUrl);
  });
}
