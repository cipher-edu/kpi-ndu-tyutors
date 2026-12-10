/** `PUT /api/v1/students/:id/profile-ext` — Excel belgilari (`students.profile_ext.edit`). */
import { apiRoute, ok, parseBody } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { ProfileExtInput, putStudentProfileExt } from "@/server/students";

export const dynamic = "force-dynamic";

export const PUT = apiRoute<{ id: string }>(async ({ req, params, actor, requestId }) =>
  ok(await putStudentProfileExt(actor, params.id, await parseBody(req, ProfileExtInput), requestMeta(req, requestId))),
);
