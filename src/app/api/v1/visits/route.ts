/** `GET /api/v1/visits?view=all|by-tutor&from&to`, `POST /api/v1/visits` (tyutor). */
import { apiRoute, created, list, parseBody, parseListQuery, ValidationError } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { createVisit, CreateVisitInput, listVisits, parseWindow, VISIT_LIST_OPTIONS, visitsByTutor, VISITS_BY_TUTOR_OPTIONS } from "@/server/visits";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => {
  const sp = new URLSearchParams(url.searchParams);
  const view = sp.get("view") ?? "all";
  if (view !== "all" && view !== "by-tutor") throw new ValidationError("So'rov parametri noto'g'ri", { view: "all | by-tutor" });
  const window = parseWindow(sp);
  for (const k of ["view", "from", "to"]) sp.delete(k);
  const q = parseListQuery(sp, view === "all" ? VISIT_LIST_OPTIONS : VISITS_BY_TUTOR_OPTIONS);
  const { items, total } = view === "all" ? await listVisits(actor, q, window) : await visitsByTutor(actor, q, window);
  return list<unknown>(items, { page: q.page, size: q.size, total });
});

export const POST = apiRoute(async ({ req, actor, requestId }) =>
  created(await createVisit(actor, await parseBody(req, CreateVisitInput), requestMeta(req, requestId))),
);
