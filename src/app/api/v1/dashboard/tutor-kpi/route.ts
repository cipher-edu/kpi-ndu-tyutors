/** `GET /api/v1/dashboard/tutor-kpi?periodId` — KPI moduli jadvallari hali yo'q → `results: {value:null, reason:"module_not_configured"}`. */
import { apiRoute, ok } from "@/server/http";
import { getDashboardTutorKpi } from "@/server/monitoring";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => ok(await getDashboardTutorKpi(actor, url.searchParams)));
