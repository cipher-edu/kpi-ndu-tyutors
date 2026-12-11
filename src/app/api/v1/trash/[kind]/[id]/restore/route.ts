/** D-128 · `POST /api/v1/trash/:kind/:id/restore` — tiklash (egasi yoki superadmin; qoidalar qayta tekshiriladi → 409), audit `trash.restore`. */
import { apiRoute, ok } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { restoreTrashItem } from "@/server/trash";

export const dynamic = "force-dynamic";

export const POST = apiRoute<{ kind: string; id: string }>(async ({ req, params, actor, requestId }) => ok(await restoreTrashItem(actor, params.kind, params.id, requestMeta(req, requestId))));
