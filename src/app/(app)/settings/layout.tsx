import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { SettingsFrame } from "@/components/settings/SettingsFrame";
import { SETTINGS_NAV, settingsItemAllowed } from "@/components/settings/nav";
import { hasPermission, requirePageUser } from "@/server/auth";
import { NEXT_PATH_HEADER } from "@/server/auth/constants";

/**
 * Sozlamalar (F3, UX §1.3): ichki menyu ruxsat bo'yicha. Hech bir band ruxsat etilmasa — 404 (§5.2: ruxsatsiz → 404).
 * D-121: "Profil" hammaga ochiq bo'lgani uchun joriy bo'lim ruxsati shu yerda (oqimdan oldin) tekshiriladi — ruxsatsiz → HTTP 404.
 */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePageUser(undefined, "/settings");
  const items = SETTINGS_NAV.filter((i) => settingsItemAllowed(i, (p) => hasPermission(session, p)));
  if (!items.length) notFound();
  const path = ((await headers()).get(NEXT_PATH_HEADER) ?? "").split("?")[0];
  const cur = SETTINGS_NAV.find((i) => path === i.href || path.startsWith(`${i.href}/`));
  if (cur && !settingsItemAllowed(cur, (p) => hasPermission(session, p))) notFound();
  return <SettingsFrame items={items}>{children}</SettingsFrame>;
}
