/** `GET /api/v1/tutors/:id`, `PATCH /api/v1/tutors/:id` (me'yor, qatnashuv — `tutors.manage`). */
import { apiRoute, ok, parseBody } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { getTutor, patchTutor, PatchTutorInput } from "@/server/org";

export const dynamic = "force-dynamic";
type P = { id: string };

export const GET = apiRoute<P>(async ({ params, actor }) => ok(await getTutor(actor, params.id)));

export const PATCH = apiRoute<P>(async ({ req, params, actor, requestId }) =>
  ok(await patchTutor(actor, params.id, await parseBody(req, PatchTutorInput), requestMeta(req, requestId))),
);
