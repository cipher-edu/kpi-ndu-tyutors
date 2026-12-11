/**
 * `GET /api/v1/visits/:id/files` — fayllar ro'yxati (metama'lumot); `POST` — multipart `file` + `kind=photo|act` (D-94).
 * Hajm `readFormDataLimited` bilan formData() dan OLDIN (413), turi magic bytes (415), foto EXIF/GPS'dan tozalanadi.
 */
import { apiRoute, created, ok, ValidationError } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { MULTIPART_OVERHEAD, readFormDataLimited, zDateTime } from "@/server/http/validation";
import { uploadMaxBytes } from "@/server/kpi/files";
import { isVisitFileKind, listVisitFiles, uploadVisitFile } from "@/server/visits";

export const dynamic = "force-dynamic";
type P = { id: string };

export const GET = apiRoute<P>(async ({ params, actor }) => ok(await listVisitFiles(actor, params.id)));

export const POST = apiRoute<P>(async ({ req, params, actor, requestId }) => {
  const form = await readFormDataLimited(req, uploadMaxBytes() + MULTIPART_OVERHEAD);
  const file = form.get("file");
  const kind = form.get("kind");
  if (!isVisitFileKind(kind)) throw new ValidationError("Fayl turi tanlanmagan", { kind: "Foto yoki akt" });
  if (!(file instanceof File)) throw new ValidationError("Fayl tanlanmagan", { file: "Majburiy" });
  // D-118: klient kichraytirgan foto uchun asl EXIF vaqti (ixtiyoriy, ISO).
  const t = form.get("takenAt");
  const takenAt = typeof t === "string" && zDateTime.safeParse(t).success ? new Date(t) : null;
  return created(await uploadVisitFile(actor, params.id, kind, file, requestMeta(req, requestId), new Date(), takenAt));
});
