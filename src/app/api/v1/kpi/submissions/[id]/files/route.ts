/** `POST /api/v1/kpi/submissions/:id/files` — multipart `file` + `description` (≤ 5 MB, allowlist magic bytes, dalilga ≤ 4 fayl, tavsif majburiy). */
import { apiRoute, created, ValidationError } from "@/server/http";
import { assertUuid, requestMeta } from "@/server/http/service";
import { MULTIPART_OVERHEAD, readFormDataLimited } from "@/server/http/validation";
import { isAppealSubmission, uploadAppealFile, uploadEvidenceFile } from "@/server/kpi";
import { EVIDENCE_MAX_BYTES } from "@/server/kpi/files";

export const dynamic = "force-dynamic";

export const POST = apiRoute<{ id: string }>(async ({ req, params, actor, requestId }) => {
  const id = assertUuid(params.id);
  // S-W4-04: hajm (Content-Length va oqim) formData() buferlashidan OLDIN tekshiriladi → 413; 415 — multipart emas.
  const form = await readFormDataLimited(req, EVIDENCE_MAX_BYTES + MULTIPART_OVERHEAD);
  const file = form.get("file");
  if (!(file instanceof File)) throw new ValidationError("Fayl tanlanmagan", { file: "Majburiy" });
  const description = form.get("description");
  // D-123: yakuniy natijadan keyingi e'tiroz fayllari — xuddi shu qoida (≤ 4, ≤ 5 MB, tavsif), boshqa holat mashinasi.
  if (await isAppealSubmission(id)) return created(await uploadAppealFile(actor, id, file, typeof description === "string" ? description : null, requestMeta(req, requestId)));
  return created(await uploadEvidenceFile(actor, id, file, requestMeta(req, requestId), typeof description === "string" ? description : null));
});
