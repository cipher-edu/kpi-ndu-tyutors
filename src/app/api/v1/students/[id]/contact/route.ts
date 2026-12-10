/** `GET /api/v1/students/:id/contact` — `students.read_sensitive`, audit `student.contact.view`. */
import { apiRoute, ok } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { getStudentContact } from "@/server/students";

export const dynamic = "force-dynamic";

export const GET = apiRoute<{ id: string }>(async ({ req, params, actor, requestId }) =>
  ok(await getStudentContact(actor, params.id, requestMeta(req, requestId))),
);
