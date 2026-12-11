/**
 * `POST /api/v1/kpi/submissions/:id/files` — multipart `file` + `entryId` (D-129: fayl yozuvga) + ixtiyoriy `title` (fayl sarlavhasi; eski nom `description`).
 * Qoida (D-129): fayl ≤ 2 MB (413), yozuvga ≤ 5 fayl, allowlist magic bytes (415). E'tiroz (`appeal`) — yozuvsiz, ≤ 5 fayl, ≤ 2 MB.
 */
import { apiRoute, created, ValidationError } from "@/server/http";
import { assertUuid, requestMeta } from "@/server/http/service";
import { MULTIPART_OVERHEAD, readFormDataLimited } from "@/server/http/validation";
import { isAppealSubmission, uploadAppealFile, uploadEvidenceFile } from "@/server/kpi";
import { EVIDENCE_MAX_BYTES } from "@/server/kpi/evidence-rules";

export const dynamic = "force-dynamic";

export const POST = apiRoute<{ id: string }>(async ({ req, params, actor, requestId }) => {
  const id = assertUuid(params.id);
  // S-W4-04: hajm (Content-Length va oqim) formData() buferlashidan OLDIN tekshiriladi → 413; 415 — multipart emas.
  const form = await readFormDataLimited(req, EVIDENCE_MAX_BYTES + MULTIPART_OVERHEAD);
  const file = form.get("file");
  if (!(file instanceof File)) throw new ValidationError("Fayl tanlanmagan", { file: "Majburiy" });
  const t = form.get("title") ?? form.get("description");
  const title = typeof t === "string" ? t : null;
  if (await isAppealSubmission(id)) return created(await uploadAppealFile(actor, id, file, title, requestMeta(req, requestId)));
  const entryId = form.get("entryId");
  return created(await uploadEvidenceFile(actor, id, file, requestMeta(req, requestId), title, typeof entryId === "string" ? entryId : null));
});
