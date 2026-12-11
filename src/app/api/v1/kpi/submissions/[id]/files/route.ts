/** `POST /api/v1/kpi/submissions/:id/files` — multipart `file` (≤ 10 MB, allowlist magic bytes, dalilga ≤ 10 fayl). */
import { apiRoute, created, ValidationError } from "@/server/http";
import { assertUuid, requestMeta } from "@/server/http/service";
import { MULTIPART_OVERHEAD, readFormDataLimited } from "@/server/http/validation";
import { uploadEvidenceFile } from "@/server/kpi";
import { uploadMaxBytes } from "@/server/kpi/files";

export const dynamic = "force-dynamic";

export const POST = apiRoute<{ id: string }>(async ({ req, params, actor, requestId }) => {
  const id = assertUuid(params.id);
  // S-W4-04: hajm (Content-Length va oqim) formData() buferlashidan OLDIN tekshiriladi → 413; 415 — multipart emas.
  const form = await readFormDataLimited(req, uploadMaxBytes() + MULTIPART_OVERHEAD);
  const file = form.get("file");
  if (!(file instanceof File)) throw new ValidationError("Fayl tanlanmagan", { file: "Majburiy" });
  return created(await uploadEvidenceFile(actor, id, file, requestMeta(req, requestId)));
});
