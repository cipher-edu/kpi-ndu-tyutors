/** `GET /api/v1/tutors/:id/students` — tyutorning faol talabalari (talabalar ro'yxati filtri bilan bir xil). */
import { apiRoute, list, parseListQuery } from "@/server/http";
import { getTutor } from "@/server/org";
import { listStudents, STUDENT_LIST_OPTIONS } from "@/server/students";

export const dynamic = "force-dynamic";

export const GET = apiRoute<{ id: string }>(async ({ url, params, actor }) => {
  const t = await getTutor(actor, params.id);
  const q = parseListQuery(url.searchParams, STUDENT_LIST_OPTIONS);
  q.filter.tutorId = [t.id];
  const { items, total } = await listStudents(actor, q);
  return list(items, { page: q.page, size: q.size, total });
});
