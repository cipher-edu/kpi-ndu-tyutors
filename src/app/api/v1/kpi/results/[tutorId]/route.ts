/** `GET /api/v1/kpi/results/:tutorId?periodId` — to'liq natija + panel konteksti (`KpiAnalysisPanel`). Natija yo'q → `data: null`. */
import { apiRoute, ok, ValidationError } from "@/server/http";
import { getPanelData } from "@/server/kpi";

export const dynamic = "force-dynamic";

export const GET = apiRoute<{ tutorId: string }>(async ({ url, params, actor }) => {
  const periodId = url.searchParams.get("periodId");
  if (!periodId) throw new ValidationError("So'rov parametri noto'g'ri", { periodId: "Majburiy" });
  return ok(await getPanelData(actor, periodId, params.tutorId));
});
