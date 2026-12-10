/** `GET /api/v1/tutors` — tyutorlar ro'yxati (scope bilan) + `meta.summary` (kartalar: real agregat, manbasiz → null + reason). */
import { apiRoute, json, parseListQuery } from "@/server/http";
import { listTutors, tutorsSummary, TUTOR_LIST_OPTIONS } from "@/server/org";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => {
  const q = parseListQuery(url.searchParams, TUTOR_LIST_OPTIONS);
  const [{ items, total }, summary] = await Promise.all([listTutors(actor, q), tutorsSummary(actor, { facultyId: q.filter.facultyId?.length === 1 ? q.filter.facultyId[0] : undefined })]);
  return json({ data: items, meta: { page: q.page, size: q.size, total, summary } });
});
