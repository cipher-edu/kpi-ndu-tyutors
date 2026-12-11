/** D-121 · `POST /api/v1/notifications/read {ids:[…]}|{all:true}` — o'qilgan belgisi (faqat o'z bildirishnomalari). */
import { apiRoute, ok } from "@/server/http";
import { markNotificationsRead } from "@/server/notify/inbox";

export const dynamic = "force-dynamic";

export const POST = apiRoute(async ({ req, actor }) => ok(await markNotificationsRead(actor, await req.json().catch(() => ({})))));
