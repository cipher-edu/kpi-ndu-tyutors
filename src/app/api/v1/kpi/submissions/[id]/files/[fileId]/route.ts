/** `DELETE /api/v1/kpi/submissions/:id/files/:fileId` — faqat o'z `draft`/`returned` dalili. */
import { apiRoute, noContent } from "@/server/http";
import { assertUuid, requestMeta } from "@/server/http/service";
import { deleteEvidenceFile } from "@/server/kpi";

export const dynamic = "force-dynamic";

export const DELETE = apiRoute<{ id: string; fileId: string }>(async ({ req, params, actor, requestId }) => {
  await deleteEvidenceFile(actor, assertUuid(params.id), assertUuid(params.fileId), requestMeta(req, requestId));
  return noContent();
});
