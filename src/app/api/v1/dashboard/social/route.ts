/** `GET /api/v1/dashboard/social` — dashboard "social" tabi (lokal baza; manbasiz bloklar `{value:null, reason}`). Scope: `dashboard.read`. */
import { apiRoute, ok } from "@/server/http";
import { getDashboardSocial } from "@/server/monitoring";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => ok(await getDashboardSocial(actor, url.searchParams)));
