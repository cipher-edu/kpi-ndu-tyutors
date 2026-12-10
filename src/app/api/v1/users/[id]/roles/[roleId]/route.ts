/** `DELETE /api/v1/users/:id/roles/:roleId` — rolni yopish (`valid_to = now`, tarix saqlanadi). */
import { apiRoute, ok } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { removeUserRole } from "@/server/org";

export const dynamic = "force-dynamic";

export const DELETE = apiRoute<{ id: string; roleId: string }>(async ({ req, params, actor, requestId }) =>
  ok(await removeUserRole(actor, params.id, params.roleId, requestMeta(req, requestId))),
);
