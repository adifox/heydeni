import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { setGuestPageVisibility } from "@/lib/guest-page";
import { api, readInput } from "@/lib/http";

export const runtime = "nodejs";
const visibilitySchema = z.object({ enabled: z.boolean() }).strict();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ hotelId: string }> },
) {
  return api(async () => {
    const { uid } = await requireUser();
    const { hotelId } = await context.params;
    const { enabled } = await readInput(request, visibilitySchema);
    await setGuestPageVisibility(uid, hotelId, enabled);
    return { enabled };
  });
}
