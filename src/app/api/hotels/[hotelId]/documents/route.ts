import { requireUser } from "@/lib/auth";
import { AppError } from "@/lib/contracts";
import { importHotelDocument } from "@/lib/hotel-documents";
import { hotelForUser } from "@/lib/hotels";
import { api, limitAuth, readBody, requireAllowedOrigin } from "@/lib/http";
import { MAX_HOTEL_DOCUMENT_BYTES } from "@/lib/importer/read-hotel-document";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ hotelId: string }> }) {
  return api(async () => {
    const { uid } = await requireUser();
    requireAllowedOrigin(request);
    const { hotelId } = await context.params;
    const hotel = await hotelForUser(uid, hotelId);
    limitAuth(`hotel-document:${uid}`);
    const contentType = request.headers.get("content-type");
    if (!contentType?.startsWith("multipart/form-data;"))
      throw new AppError(415, "Selecciona un archivo PDF o Word (.docx).");
    const bytes = await readBody(request, MAX_HOTEL_DOCUMENT_BYTES + 16 * 1024);
    let form: FormData;
    try {
      form = await new Response(new Uint8Array(bytes), { headers: { "content-type": contentType } }).formData();
    } catch {
      throw new AppError(400, "No se ha podido recibir el documento.");
    }
    const file = form.get("file");
    const revision = form.get("revision");
    if (!(file instanceof File) || form.getAll("file").length !== 1 ||
        typeof revision !== "string" || !/^\d+$/.test(revision) || !Number.isSafeInteger(Number(revision)))
      throw new AppError(400, "Selecciona un archivo para esta versión de la ficha.");
    return importHotelDocument(uid, hotel, Number(revision), file);
  });
}
