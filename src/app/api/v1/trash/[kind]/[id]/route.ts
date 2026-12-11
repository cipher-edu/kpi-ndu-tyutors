/** D-128 · `DELETE /api/v1/trash/:kind/:id` — butunlay o'chirish (faqat superadmin; DB qatori va diskdagi fayl), audit `trash.purge`. */
import { apiRoute, ok } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { purgeTrashItem } from "@/server/trash";

export const dynamic = "force-dynamic";

export const DELETE = apiRoute<{ kind: string; id: string }>(async ({ req, params, actor, requestId }) => ok(await purgeTrashItem(actor, params.kind, params.id, requestMeta(req, requestId))));
