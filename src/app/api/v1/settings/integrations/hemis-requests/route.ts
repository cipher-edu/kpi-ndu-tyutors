/** `GET /api/v1/settings/integrations/hemis-requests` — `/settings/hemis-requests` sinonimi (ISSUES I-39 yo'li). */
import { apiRoute, ok } from "@/server/http";
import { getHemisRequests } from "@/server/monitoring";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => ok(await getHemisRequests(actor, url.searchParams)));
