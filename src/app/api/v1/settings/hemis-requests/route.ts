/**
 * `GET /api/v1/settings/hemis-requests?minutes=60` — HEMIS so'rovlari/daq, oxirgi 429, circuit holati (BRIEF 8, I-39).
 * Faqat lokal jurnal agregati; HEMIS chaqirilmaydi. Ruxsat `integrations.read`.
 */
import { apiRoute, ok } from "@/server/http";
import { getHemisRequests } from "@/server/monitoring";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => ok(await getHemisRequests(actor, url.searchParams)));
