/** `GET /api/v1/dashboard/risk` — dashboard "risk" tabi (lokal baza; manbasiz bloklar `{value:null, reason}`). Scope: `dashboard.read`. */
import { apiRoute, ok } from "@/server/http";
import { getDashboardRisk } from "@/server/monitoring";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => ok(await getDashboardRisk(actor, url.searchParams)));
