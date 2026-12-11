/**
 * `GET /api/v1/kpi/submissions/:id` — o'z dalili yoki baholovchi scope'i (aks holda 404).
 * `DELETE` (D-128) — o'z `draft|returned` dalili savatga (`?version=`, `?reason=`); tasdiqlangan/rad etilgan yoki yakunlangan davr — 409.
 */
import { apiRoute, noContent, ok } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { deleteSubmission, getSubmission } from "@/server/kpi";

export const dynamic = "force-dynamic";

export const GET = apiRoute<{ id: string }>(async ({ params, actor }) => ok(await getSubmission(actor, params.id)));

export const DELETE = apiRoute<{ id: string }>(async ({ req, url, params, actor, requestId }) => {
  const raw = url.searchParams.get("version");
  const version = raw !== null && /^\d{1,9}$/.test(raw) ? Number(raw) : undefined;
  await deleteSubmission(actor, params.id, { version, reason: url.searchParams.get("reason") }, requestMeta(req, requestId));
  return noContent();
});
