/**
 * `GET /api/v1/sync/status` — har resurs: oxirgi run (holat, vaqt, davomiylik, counterlar, izoh), oxirgi muvaffaqiyatli vaqt,
 * keyingi rejali vaqt, ishlayotgan run, xatolar, konfliktlar, HEMIS so'rovlari/daq + oxirgi 429 (BRIEF, D-62d, I-D03).
 * Admin (`integrations.read`/`sync.run`) — to'liq; boshqa foydalanuvchi — faqat xulosa (topbar "Oxirgi sinxron").
 * Faqat lokal o'qish — HEMIS chaqirilmaydi.
 */
import { apiRoute, ok } from "@/server/http";
import { getSyncStatus } from "@/server/monitoring";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ actor }) => ok(await getSyncStatus(actor)));
