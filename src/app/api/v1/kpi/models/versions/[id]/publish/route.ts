/**
 * `POST /api/v1/kpi/models/versions/:id/publish` (D-123) — multipart: docNumber, docDate, effectiveFrom?, approverPosition,
 * approverName, docFile (PDF ≤ 5 MB). Ish beruvchi modeli nashri (Server Action tanasi 1 MB bilan cheklangani uchun API orqali).
 * Ruxsat va tekshiruv — `publishVersion` (`kpi.models.manage`).
 */
import { apiRoute, ok } from "@/server/http";
import { assertUuid } from "@/server/http/service";
import { MULTIPART_OVERHEAD, readFormDataLimited } from "@/server/http/validation";
import { publishVersion } from "@/server/kpi/manage";
import { PDF_MAX_BYTES } from "@/server/kpi/manage/models";

export const dynamic = "force-dynamic";

export const POST = apiRoute<{ id: string }>(async ({ req, params, actor }) => {
  const id = assertUuid(params.id);
  const form = await readFormDataLimited(req, PDF_MAX_BYTES + MULTIPART_OVERHEAD);
  const s = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : "";
  };
  const file = form.get("docFile");
  const r = await publishVersion(actor, id, {
    docNumber: s("docNumber"),
    docDate: s("docDate"),
    effectiveFrom: s("effectiveFrom"),
    approverPosition: s("approverPosition"),
    approverName: s("approverName"),
    docFile: file instanceof File && file.size > 0 ? file : null,
  });
  return ok(r);
});
