/** `PATCH /api/v1/visits/:id` (muallif, 24 soat, `version`), `DELETE ?version=` yoki `If-Match`. */
import { apiRoute, noContent, ok, parseBody, versionFromIfMatch } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { deleteVisit, patchVisit, PatchVisitInput } from "@/server/visits";

export const dynamic = "force-dynamic";
type P = { id: string };

export const PATCH = apiRoute<P>(async ({ req, params, actor, requestId }) =>
  ok(await patchVisit(actor, params.id, await parseBody(req, PatchVisitInput), requestMeta(req, requestId))),
);

export const DELETE = apiRoute<P>(async ({ req, url, params, actor, requestId }) => {
  const raw = url.searchParams.get("version");
  const version = raw !== null && /^\d{1,9}$/.test(raw) ? Number(raw) : versionFromIfMatch(req);
  await deleteVisit(actor, params.id, version, requestMeta(req, requestId));
  return noContent();
});
