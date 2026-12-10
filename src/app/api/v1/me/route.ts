/** `GET /api/v1/me` — tyutor kabineti kartalari (o'z `tutorId` bo'yicha, scope `self`); tyutor bo'lmasa 404. */
import { apiRoute, ok } from "@/server/http";
import { getMySummary } from "@/server/org";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ actor }) => ok(await getMySummary(actor)));
