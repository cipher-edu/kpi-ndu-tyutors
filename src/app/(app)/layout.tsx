import { AppShell } from "@/components/shell/AppShell";
import { buildNav, NAV } from "@/components/shell/nav";
import { readUiPrefs } from "@/components/shell/prefs.server";
import { shellStringsFor } from "@/components/shell/strings";
import { requirePageUser } from "@/server/auth";
import { accessFor } from "@/server/rbac";
import { getShellData } from "@/components/shell/data.server";
import { PwaClient } from "@/components/pwa/PwaClient";

/**
 * Ilova qobig'i (F1, DESIGN §8): sessiya → RBAC + flag bo'yicha menyu → `AppShell`.
 * Sessiya yo'q → /login?next=, pending → /pending (B2 `requirePageUser`). Sahifalar o'z ruxsatini o'zi tekshiradi.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePageUser();
  const [prefs, data] = await Promise.all([readUiPrefs(), getShellData(session)]);
  const s = shellStringsFor(prefs.locale);

  const nav = buildNav(NAV, {
    grants: session.grants,
    allows: (role, perm) => accessFor(role, perm) !== null,
    flags: data.flags,
    badges: data.badges,
    locale: prefs.locale,
  });
  const roles = Array.from(new Set(session.grants.map((g) => s.role[g.role])));

  return (
    <AppShell
      nav={nav}
      user={{ name: session.user.name, pictureUrl: session.user.pictureUrl, roles }}
      locale={prefs.locale}
      theme={prefs.theme ?? "light"}
      sidebarCollapsed={prefs.sidebarCollapsed}
      unreadNotifications={data.unreadNotifications}
      lastSync={data.sync}
      logoutAction="/api/auth/logout"
    >
      {children}
      {/* D-126: service worker + internetsiz tashrif navbatini avtomatik yuborish */}
      <PwaClient userId={session.userId} />
    </AppShell>
  );
}
