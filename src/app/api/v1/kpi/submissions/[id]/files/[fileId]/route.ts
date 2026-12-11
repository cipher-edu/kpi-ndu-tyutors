/** `DELETE /api/v1/kpi/submissions/:id/files/:fileId` — faqat o'z `draft`/`returned` dalili; D-128: savatga (`?reason=`), qaror qilingan/yakunlangan — 409. */
import { apiRoute, noContent } from "@/server/http";
import { assertUuid, requestMeta } from "@/server/http/service";
import { deleteAppealFile, deleteEvidenceFile, isAppealSubmission } from "@/server/kpi";

export const dynamic = "force-dynamic";

export const DELETE = apiRoute<{ id: string; fileId: string }>(async ({ req, url, params, actor, requestId }) => {
  const reason = url.searchParams.get("reason");
  if (await isAppealSubmission(assertUuid(params.id))) {
    await deleteAppealFile(actor, assertUuid(params.id), assertUuid(params.fileId), requestMeta(req, requestId), reason);
    return noContent();
  }
  await deleteEvidenceFile(actor, assertUuid(params.id), assertUuid(params.fileId), requestMeta(req, requestId), reason);
  return noContent();
});
