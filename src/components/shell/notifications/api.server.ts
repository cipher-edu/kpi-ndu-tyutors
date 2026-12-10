import "server-only";
import type { SessionContext } from "@/server/auth";
import { listNotifications as listInbox } from "@/server/notify";
import { kindsForFilter, type NotificationList } from "./types";

/*
 * Bildirishnomalar — YAGONA qatlam (F1) ustida B3 `server/notify` (`GET /api/v1/notifications` bilan bir xil servis).
 * REAL hodisalar (rollar, sinxron xatolari, anomaliyalar, tizim holati) — mock yo'q (D-62d). Ro'yxat foydalanuvchi scope'ida
 * B3 tomonidan cheklanadi. UX filtr guruhlari (bir nechta tur) B3 da yagona `kind` bo'lgani uchun shu yerda filtrlanadi:
 * B3 manbalari jami ≤ 121 yozuv (rollar 20 + sinxron 50 + anomaliya 50 + tizim 1) — bitta 200 lik sahifaga sig'adi.
 */

export type NotificationQuery = { page?: number; size?: number; unread?: boolean; filter?: string };

export async function listNotifications(session: SessionContext, q: NotificationQuery = {}): Promise<NotificationList> {
  const page = Math.max(1, q.page ?? 1);
  const size = Math.min(200, Math.max(1, q.size ?? 50));
  const inbox = await listInbox(session, { page: "1", size: "200" });
  const kinds = kindsForFilter(q.filter);
  const filtered = inbox.items.filter((n) => (!q.unread || !n.readAt) && (!kinds || kinds.includes(n.kind)));
  return {
    items: filtered.slice((page - 1) * size, page * size),
    total: filtered.length,
    unread: inbox.unread,
    page,
    size,
    readTracking: inbox.readTracking,
  };
}

export async function countUnread(session: SessionContext): Promise<number> {
  return (await listInbox(session, { page: "1", size: "1" })).unread;
}
