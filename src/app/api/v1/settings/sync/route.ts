/** `GET /api/v1/settings/sync` (docs/pages §7.2 yo'li) — `GET /api/v1/sync/status` sinonimi (bir xil servis va ruxsat). */
import { apiRoute, ok } from "@/server/http";
import { getSyncStatus } from "@/server/monitoring";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ actor }) => ok(await getSyncStatus(actor)));
