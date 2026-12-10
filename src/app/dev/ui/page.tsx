import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/AppShell";
import { buildNav, NAV } from "@/components/shell/nav";
import { readUiPrefs } from "@/components/shell/prefs.server";
import { syncIndicator } from "@/components/shell/sync-indicator";
import { getSyncStatus } from "@/server/monitoring";
import { accessFor, type Role } from "@/server/rbac";
import { Gallery } from "./Gallery";
import { Kit2 } from "./Kit2";

export const metadata: Metadata = { title: "UI kit (dev)" };

const ROLE_OPTIONS: readonly Role[] = ["superadmin", "admin", "leadership", "commission", "commission_chair", "prevention_inspector", "dean", "tutor"];

/**
 * F1 dev vitrinasi: UI kit + qobiq — FAQAT komponent holatlari (D-62d: soxta ma'lumot yo'q). Sessiyasiz, faqat development — production'da 404.
 * Qobiqdagi sinxron indikatori — real (`getSyncStatus` xulosasi, lokal DB); badge/bildirishnoma soni — 0 (sessiya yo'q).
 * `?role=tutor` — menyuni boshqa rol uchun ko'rish (RBAC filtri haqiqiy `rbac.ts` matritsasi bilan).
 */
export default async function DevUiPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const sp = await searchParams;
  const role = ROLE_OPTIONS.find((r) => r === sp.role) ?? "admin";
  const prefs = await readUiPrefs();
  const nav = buildNav(NAV, {
    grants: [{ role }],
    allows: (r, p) => accessFor(r, p) !== null,
    flags: { "contest.enabled": true, "rating.visible_to_tutors": true },
    badges: {},
    locale: prefs.locale,
  });
  const summary = await getSyncStatus({ userId: "dev-ui", grants: [], tutorId: null }).catch(() => null);
  return (
    <AppShell
      nav={nav}
      user={{ name: "Dev vitrina", roles: [role] }}
      locale={prefs.locale}
      theme={prefs.theme ?? "light"}
      sidebarCollapsed={prefs.sidebarCollapsed}
      unreadNotifications={0}
      lastSync={summary ? syncIndicator(summary) : null}
      logoutAction="/api/auth/logout"
    >
      <div className="flex flex-col gap-10">
        <Gallery role={role} roles={ROLE_OPTIONS} />
        <Kit2 />
      </div>
    </AppShell>
  );
}
