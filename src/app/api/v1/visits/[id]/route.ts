/**
 * `GET /api/v1/visits/:id` (tafsilot, scope), `PATCH` (muallif, 24 soat, `version`),
 * `DELETE` — `version` (`?version=` / `If-Match` / tana) va majburiy sabab (`reason`: JSON tana yoki `?reason=`), D-94.
 */
import { z } from "zod";
import { apiRoute, noContent, ok, parseBody, versionFromIfMatch } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { deleteVisit, getVisit, patchVisit, PatchVisitInput } from "@/server/visits";

export const dynamic = "force-dynamic";
type P = { id: string };

const DeleteBody = z.object({ version: z.number().int().min(0).optional(), reason: z.string().max(2000).optional() }).strict();

export const GET = apiRoute<P>(async ({ params, actor }) => ok(await getVisit(actor, params.id)));

export const PATCH = apiRoute<P>(async ({ req, params, actor, requestId }) =>
  ok(await patchVisit(actor, params.id, await parseBody(req, PatchVisitInput), requestMeta(req, requestId))),
);

export const DELETE = apiRoute<P>(async ({ req, url, params, actor, requestId }) => {
  const body = /^application\/json\b/i.test(req.headers.get("content-type") ?? "") ? await parseBody(req, DeleteBody) : {};
  const raw = url.searchParams.get("version");
  const version = body.version ?? (raw !== null && /^\d{1,9}$/.test(raw) ? Number(raw) : versionFromIfMatch(req));
  const reason = body.reason ?? url.searchParams.get("reason");
  await deleteVisit(actor, params.id, version, reason, requestMeta(req, requestId));
  return noContent();
});
