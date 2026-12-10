/** `GET /api/v1/notifications?page&size&kind` — real hodisalardan (rollar, sinxron xatolari, anomaliyalar, tizim holati). */
import { apiRoute, json } from "@/server/http";
import { listNotifications } from "@/server/notify";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => {
  const r = await listNotifications(actor, url.searchParams);
  return json({ data: r.items, meta: { page: r.page, size: r.size, total: r.total, unread: r.unread, readTracking: r.readTracking } });
});
