/** `POST /api/v1/users/:id/roles` — rol berish (`roles.assign`; sessiyalar bekor qilinadi). */
import { apiRoute, created, parseBody } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { AddRoleInput, addUserRole } from "@/server/org";

export const dynamic = "force-dynamic";

export const POST = apiRoute<{ id: string }>(async ({ req, params, actor, requestId }) =>
  created(await addUserRole(actor, params.id, await parseBody(req, AddRoleInput), requestMeta(req, requestId))),
);
