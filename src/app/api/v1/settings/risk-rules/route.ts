/** `GET /api/v1/settings/risk-rules` — `zones` hammaga (D-51), `rules` faqat `settings.manage`. */
import { apiRoute, ok } from "@/server/http";
import { getRiskRules } from "@/server/monitoring";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ actor }) => ok(await getRiskRules(actor)));
