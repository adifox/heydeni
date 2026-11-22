import { api, readInput } from "@/lib/http";
import { hotelRegistrationSchema } from "@/lib/contracts";
import { requireUser } from "@/lib/auth";
import { createHotel } from "@/lib/hotels";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return api(async () => {
    const user = await requireUser();
    return {
      hotel: await createHotel(
        user.uid,
        await readInput(request, hotelRegistrationSchema),
      ),
    };
  }, 201);
}
