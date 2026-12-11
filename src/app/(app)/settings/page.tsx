import { notFound, redirect } from "next/navigation";
import { SETTINGS_NAV, settingsItemAllowed } from "@/components/settings/nav";
import { hasPermission, requirePageUser } from "@/server/auth";

/** `/settings` → ruxsat etilgan birinchi bo'lim. */
export default async function SettingsIndex() {
  const session = await requirePageUser(undefined, "/settings");
  const first = SETTINGS_NAV.find((i) => settingsItemAllowed(i, (p) => hasPermission(session, p)));
  if (!first) notFound();
  redirect(first.href);
}
