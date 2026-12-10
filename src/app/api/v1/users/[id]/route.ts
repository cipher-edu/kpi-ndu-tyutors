/** `GET /api/v1/users/:id`, `PATCH` (ism, aloqa, status — `updatedAt` bilan). */
import { apiRoute, ok, parseBody } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { getUser, patchUser, PatchUserInput } from "@/server/org";

export const dynamic = "force-dynamic";
type P = { id: string };

export const GET = apiRoute<P>(async ({ params, actor }) => ok(await getUser(actor, params.id)));

export const PATCH = apiRoute<P>(async ({ req, params, actor, requestId }) =>
  ok(await patchUser(actor, params.id, await parseBody(req, PatchUserInput), requestMeta(req, requestId))),
);
