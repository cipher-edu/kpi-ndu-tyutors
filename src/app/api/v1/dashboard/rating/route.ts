/** `GET /api/v1/dashboard/rating` — dashboard "rating" tabi (lokal baza; manbasiz bloklar `{value:null, reason}`). Scope: `dashboard.read`. */
import { apiRoute, ok } from "@/server/http";
import { getDashboardRating } from "@/server/monitoring";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => ok(await getDashboardRating(actor, url.searchParams)));
