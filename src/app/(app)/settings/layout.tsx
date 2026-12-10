import { notFound } from "next/navigation";
import { SettingsFrame } from "@/components/settings/SettingsFrame";
import { SETTINGS_NAV } from "@/components/settings/nav";
import { hasPermission, requirePageUser } from "@/server/auth";

/** Sozlamalar (F3, UX §1.3): ichki menyu ruxsat bo'yicha. Hech bir band ruxsat etilmasa — 404 (§5.2: ruxsatsiz → 404). */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePageUser(undefined, "/settings");
  const items = SETTINGS_NAV.filter((i) => hasPermission(session, i.perm));
  if (!items.length) notFound();
  return <SettingsFrame items={items}>{children}</SettingsFrame>;
}
