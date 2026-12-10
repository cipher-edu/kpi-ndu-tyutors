/** `GET /api/v1/kpi/review-queue?periodId&tab=queue|done&mine=1&sla=overdue|today|normal&q` — server SLA bilan. */
import { apiRoute, ForbiddenError, ok } from "@/server/http";
import { reviewQueue, type SlaState } from "@/server/kpi";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => {
  const sp = url.searchParams;
  const sla = sp.get("sla");
  const res = await reviewQueue(actor, {
    periodId: sp.get("periodId"),
    tab: sp.get("tab") === "done" ? "done" : "queue",
    mine: sp.get("mine") !== "0",
    sla: sla === "overdue" || sla === "today" || sla === "normal" ? (sla as SlaState) : null,
    q: sp.get("q"),
  });
  if (res.state === "forbidden") throw new ForbiddenError();
  return ok(res);
});
