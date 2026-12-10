/** `POST /api/v1/kpi/submissions/:id/files` — multipart `file` (≤ 10 MB, allowlist magic bytes, dalilga ≤ 10 fayl). */
import { apiRoute, created, UnsupportedMediaTypeError, ValidationError } from "@/server/http";
import { assertUuid, requestMeta } from "@/server/http/service";
import { uploadEvidenceFile } from "@/server/kpi";

export const dynamic = "force-dynamic";

export const POST = apiRoute<{ id: string }>(async ({ req, params, actor, requestId }) => {
  const id = assertUuid(params.id);
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) throw new UnsupportedMediaTypeError("multipart/form-data kutilgan");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new ValidationError("Fayl tanlanmagan", { file: "Majburiy" });
  return created(await uploadEvidenceFile(actor, id, file, requestMeta(req, requestId)));
});
