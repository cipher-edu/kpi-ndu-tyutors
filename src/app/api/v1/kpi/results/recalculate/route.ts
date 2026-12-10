/** `POST /api/v1/kpi/results/recalculate` `{periodId}` — qayta hisob (`kpi.results.recalculate`). Hozircha sinxron (lokal), natija bilan 200. */
import { z } from "zod";
import { apiRoute, ok, parseBody } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { recalculatePeriod } from "@/server/kpi";

export const dynamic = "force-dynamic";

export const POST = apiRoute(async ({ req, actor, requestId }) => {
  const { periodId } = await parseBody(req, z.object({ periodId: z.string().uuid() }));
  return ok(await recalculatePeriod(actor, periodId, requestMeta(req, requestId)));
});
