/** `GET /api/v1/students` — filtrlar: facultyId, groupId, tutorId, living, risk, notVisited, status, gender, q. */
import { apiRoute, list, parseListQuery } from "@/server/http";
import { listStudents, STUDENT_LIST_OPTIONS } from "@/server/students";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => {
  const q = parseListQuery(url.searchParams, STUDENT_LIST_OPTIONS);
  const { items, total } = await listStudents(actor, q);
  return list(items, { page: q.page, size: q.size, total });
});
