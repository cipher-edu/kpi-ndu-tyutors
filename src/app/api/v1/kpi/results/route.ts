/** `GET /api/v1/kpi/results?periodId&facultyId&category&forced=1&q` — natijalar (scope `kpi.read`), reyting tartibida. */
import { apiRoute, ForbiddenError, ok } from "@/server/http";
import { listResults } from "@/server/kpi";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => {
  const sp = url.searchParams;
  const res = await listResults(actor, { periodId: sp.get("periodId"), facultyId: sp.get("facultyId"), category: sp.get("category"), forced: sp.get("forced") === "1", q: sp.get("q") });
  if (res.state === "forbidden") throw new ForbiddenError();
  return ok(res);
});
