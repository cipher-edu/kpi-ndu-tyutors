/** `GET /api/v1/tutors/:id/groups`, `POST` — qo'lda guruh biriktirish (`tutors.manage`). */
import { apiRoute, created, ok, parseBody } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { AssignGroupInput, assignTutorGroup, listTutorGroups } from "@/server/org";

export const dynamic = "force-dynamic";
type P = { id: string };

export const GET = apiRoute<P>(async ({ params, actor }) => ok(await listTutorGroups(actor, params.id)));

export const POST = apiRoute<P>(async ({ req, params, actor, requestId }) =>
  created(await assignTutorGroup(actor, params.id, await parseBody(req, AssignGroupInput), requestMeta(req, requestId))),
);
