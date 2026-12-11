/**
 * `GET /api/v1/visits/:id/files` — fayllar ro'yxati (metama'lumot); `POST` — multipart `file` + `kind=photo|act` (D-94).
 * Hajm `readFormDataLimited` bilan formData() dan OLDIN (413), turi magic bytes (415), foto EXIF/GPS'dan tozalanadi.
 * D-119: `kind=photo` → `source=live_camera`, `capturedAt` (ISO), `captureToken` majburiy; `captureLat/Lng/AccuracyM` — ixtiyoriy
 * (suratga olish paytidagi oxirgi GPS fix). Tekshiruv — `src/server/visits/capture.ts` (400, aniq xabar).
 */
import { apiRoute, created, ok, ValidationError } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { MULTIPART_OVERHEAD, readFormDataLimited } from "@/server/http/validation";
import { uploadMaxBytes } from "@/server/kpi/files";
import { isVisitFileKind, listVisitFiles, uploadVisitFile, type PhotoCaptureInput } from "@/server/visits";

export const dynamic = "force-dynamic";
type P = { id: string };

export const GET = apiRoute<P>(async ({ params, actor }) => ok(await listVisitFiles(actor, params.id)));

const str = (v: FormDataEntryValue | null, max = 600): string | null => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);
const num = (v: FormDataEntryValue | null): number | null => {
  const s = str(v, 40);
  const n = s === null ? NaN : Number(s);
  return Number.isFinite(n) ? n : null;
};

export const POST = apiRoute<P>(async ({ req, params, actor, requestId }) => {
  const form = await readFormDataLimited(req, uploadMaxBytes() + MULTIPART_OVERHEAD);
  const file = form.get("file");
  const kind = form.get("kind");
  if (!isVisitFileKind(kind)) throw new ValidationError("Fayl turi tanlanmagan", { kind: "Foto yoki akt" });
  if (!(file instanceof File)) throw new ValidationError("Fayl tanlanmagan", { file: "Majburiy" });
  const capture: PhotoCaptureInput | null =
    kind === "photo"
      ? {
          source: str(form.get("source"), 40),
          capturedAt: str(form.get("capturedAt"), 40),
          lat: num(form.get("captureLat")),
          lng: num(form.get("captureLng")),
          accuracyM: num(form.get("captureAccuracyM")),
          token: str(form.get("captureToken")),
        }
      : null;
  return created(await uploadVisitFile(actor, params.id, kind, file, requestMeta(req, requestId), new Date(), capture));
});
