import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { parseListQuery } from "@/components/ui/listQuery";
import { listNotifications } from "@/components/shell/notifications/api.server";
import { NotificationList } from "@/components/shell/notifications/NotificationList";
import { NOTIFICATION_FILTERS } from "@/components/shell/notifications/types";
import { requirePageUser } from "@/server/auth";

export const metadata: Metadata = { title: "Bildirishnomalar" };

/** Bildirishnomalar (UX §4.1.4): filtr (tur, o'qilmagan), hammasini o'qilgan qilish, havola. Ma'lumot — `notifications/api.server.ts`. */
export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePageUser(undefined, "/notifications");
  const sp = await searchParams;
  const { page, size } = parseListQuery(sp);
  const filterRaw = typeof sp.filter === "string" ? sp.filter : null;
  const filter = NOTIFICATION_FILTERS.some((f) => f.value === filterRaw) ? filterRaw : null;
  const unreadOnly = sp.unread === "1";
  const data = await listNotifications(session, { page, size, unread: unreadOnly, filter: filter ?? undefined });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Bildirishnomalar" description={data.unread > 0 ? `${data.unread} ta ${data.readTracking ? "o'qilmagan" : "faol"}` : undefined} />
      <NotificationList data={data} filter={filter} unreadOnly={unreadOnly} />
    </div>
  );
}
