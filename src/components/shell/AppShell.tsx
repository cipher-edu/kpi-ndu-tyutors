"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { IconButton } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";
import { Drawer } from "@/components/ui/Drawer";
import { Icon } from "@/components/ui/icons";
import type { Locale } from "@/components/ui/strings";
import { ToastProvider } from "@/components/ui/Toast";
import { LangSwitch } from "./LangSwitch";
import { findActive, type NavGroup, type NavItem } from "./nav";
import { setPrefCookie, SIDEBAR_COOKIE, type Theme } from "./preferences";
import { shellStringsFor, type ShellStrings } from "./strings";
import { ThemeToggle } from "./ThemeToggle";
import { LogoutButton } from "./LogoutButton";
import type { ShellSync } from "./sync-indicator";
import { SyncIndicator } from "./SyncIndicator";

/*
 * Ilova qobig'i (DESIGN §8, UX §1.1): sidebar (≥1024 — doimiy, `[` yig'iladi; <1024 — chap drawer), topbar 56px
 * (breadcrumb · til · mavzu · bildirishnoma · foydalanuvchi), banner sloti, pastki sinxron chizig'i.
 * Menyu serverda RBAC bo'yicha filtrlangan keladi (`buildNav`) — bu yerda faqat chiziladi.
 */

export type ShellUser = { name: string; pictureUrl?: string | null; roles: string[] };

export type AppShellProps = {
  nav: NavGroup[];
  user: ShellUser;
  locale: Locale;
  theme: Theme;
  sidebarCollapsed?: boolean;
  unreadNotifications?: number;
  /** Real sinxron holati (`getShellData().sync`, B3 `getSyncStatus` xulosasi) yoki null — holat noma'lum */
  lastSync?: ShellSync | null;
  /** Topbar ostidagi banner (e'lon, texnik xizmat, HEMIS 429) */
  banner?: React.ReactNode;
  /** Chiqish — POST (B2 `/api/auth/logout`) */
  logoutAction: string;
  children: React.ReactNode;
};

function Brand({ s, collapsed }: { s: ShellStrings; collapsed: boolean }) {
  return (
    <Link
      href="/"
      aria-label={`${s.appName} — ${s.home}`}
      className={cn("flex h-[var(--te-topbar-h)] shrink-0 items-center gap-3 border-b border-nav-line", collapsed ? "justify-center px-2" : "px-4")}
    >
      <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-fg">
        TE
      </span>
      {!collapsed ? (
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-base font-semibold text-nav-fg">{s.appName}</span>
          <span className="block truncate text-2xs text-nav-muted">{s.orgName}</span>
        </span>
      ) : null}
    </Link>
  );
}

function NavLink({ item, active, collapsed, onNavigate }: { item: NavItem; active: boolean; collapsed: boolean; onNavigate?: () => void }) {
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? (item.badge ? `${item.label} (${item.badge})` : item.label) : undefined}
      title={collapsed ? item.label : undefined}
      className={cn(
        "relative flex h-9 items-center gap-3 rounded-md text-sm font-medium transition-colors duration-[var(--te-dur-fast)]",
        collapsed ? "mx-auto w-10 justify-center" : "px-3",
        active ? "bg-nav-active text-nav-active-fg" : "text-nav-fg hover:bg-nav-hover",
      )}
    >
      {active ? <span aria-hidden className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-nav-active-bar" /> : null}
      <Icon name={item.icon} size={18} className={active ? "" : "text-nav-muted"} />
      {!collapsed ? <span className="min-w-0 flex-1 truncate">{item.label}</span> : null}
      {item.badge ? (
        collapsed ? (
          <span aria-hidden className="absolute right-1 top-1 size-2 rounded-full bg-accent" />
        ) : (
          <span className="te-num rounded-full bg-primary-soft px-1.5 text-2xs font-semibold leading-4 text-primary-soft-fg">{item.badge > 99 ? "99+" : item.badge}</span>
        )
      ) : null}
    </Link>
  );
}

function SidebarNav({ nav, pathname, collapsed, label, onNavigate }: { nav: NavGroup[]; pathname: string; collapsed: boolean; label: string; onNavigate?: () => void }) {
  const act = findActive(nav, pathname);
  return (
    <nav aria-label={label} className="te-nav te-scroll flex-1 overflow-y-auto px-2 py-3">
      {nav.map((g, gi) => (
        <div key={g.id} className={cn(gi > 0 && "mt-3")}>
          {g.label && !collapsed ? (
            <p className="px-3 pb-1 text-2xs font-medium uppercase tracking-wide text-nav-muted" id={`te-nav-g-${g.id}`}>
              {g.label}
            </p>
          ) : gi > 0 ? (
            <hr aria-hidden className="mx-3 mb-2 border-nav-line" />
          ) : null}
          <ul className="flex flex-col gap-0.5" aria-labelledby={g.label && !collapsed ? `te-nav-g-${g.id}` : undefined}>
            {g.items.map((it) => (
              <li key={it.id}>
                <NavLink item={it} active={act?.item.id === it.id} collapsed={collapsed} onNavigate={onNavigate} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function SidebarLogout({ action, label, collapsed }: { action: string; label: string; collapsed?: boolean }) {
  return (
    <LogoutButton
      action={action}
      aria-label={collapsed ? label : undefined}
      title={collapsed ? label : undefined}
      className={cn("flex h-9 w-full items-center gap-3 rounded-md text-sm font-medium text-nav-fg hover:bg-nav-hover", collapsed ? "justify-center" : "px-3")}
    >
      <Icon name="logout" size={18} className="text-nav-muted" />
      {!collapsed ? label : null}
    </LogoutButton>
  );
}

function UserMenu({ user, s, logoutAction }: { user: ShellUser; s: ShellStrings; logoutAction: string }) {
  // Native popover: light-dismiss, Esc va top layer — JS'siz
  return (
    <>
      <button
        type="button"
        popoverTarget="te-user-menu"
        aria-label={`${s.userMenu}: ${user.name}`}
        className="flex h-[var(--te-h-lg)] items-center gap-2 rounded-full py-1 pl-1 pr-2 hover:bg-hover"
      >
        <Avatar name={user.name} src={user.pictureUrl} size="sm" />
        <span className="hidden max-w-40 truncate text-sm font-medium md:block" title={user.name}>{user.name}</span>
        <Icon name="chevronDown" size={14} className="hidden text-subtle md:block" />
      </button>
      <div
        id="te-user-menu"
        popover="auto"
        className="fixed inset-auto right-3 top-[calc(var(--te-topbar-h)-4px)] m-0 w-72 rounded-lg border border-line bg-raised p-0 text-fg shadow-md"
      >
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <Avatar name={user.name} src={user.pictureUrl} size="md" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold" title={user.name}>{user.name}</p>
            <p className="truncate text-xs text-muted">{user.roles[0] ?? ""}</p>
          </div>
        </div>
        {user.roles.length ? (
          <div className="px-4 py-2.5">
            <p className="text-2xs font-medium uppercase tracking-wide text-subtle">{s.roles}</p>
            <ul className="mt-1 flex flex-col gap-0.5 text-sm">
              {user.roles.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="border-t border-line p-1.5">
          {/* D-121: profil — Telegram bog'lash va xabar turlari (har bir foydalanuvchi) */}
          <Link href="/settings/profile" className="flex h-9 w-full items-center gap-2 rounded-md px-2.5 text-sm hover:bg-hover">
            <Icon name="user" size={16} />
            Profil: Telegram
          </Link>
          <LogoutButton action={logoutAction} className="flex h-9 w-full items-center gap-2 rounded-md px-2.5 text-sm text-danger-fg hover:bg-danger-soft">
            <Icon name="logout" size={16} />
            {s.logout}
          </LogoutButton>
        </div>
      </div>
    </>
  );
}

export function AppShell({ nav, user, locale, theme, sidebarCollapsed = false, unreadNotifications = 0, lastSync, banner, logoutAction, children }: AppShellProps) {
  const s = shellStringsFor(locale);
  const pathname = usePathname() ?? "/";
  const active = findActive(nav, pathname);
  const [collapsed, setCollapsed] = useState(sidebarCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => {
      setPrefCookie(SIDEBAR_COOKIE, c ? "0" : "1");
      return !c;
    });
  }, []);

  // "[" — sidebar yig'ish (DESIGN §4), input ichida emas
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "[" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input,textarea,select,[contenteditable=true],dialog")) return;
      toggleCollapsed();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleCollapsed]);

  const unreadText = unreadNotifications > 99 ? "99+" : String(unreadNotifications);

  return (
    <ToastProvider>
      <a
        href="#te-main"
        className="sr-only z-[var(--te-z-tooltip)] rounded-md bg-surface px-3 py-2 text-sm font-medium text-fg shadow-md focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        {s.skipToContent}
      </a>
      <div className="flex min-h-dvh bg-bg text-fg">
        <aside
          className={cn(
            "sticky top-0 z-[var(--te-z-sidebar)] hidden h-dvh shrink-0 flex-col border-r border-nav-line bg-nav transition-[width] duration-[var(--te-dur-base)] lg:flex",
            collapsed ? "w-[var(--te-sidebar-w-collapsed)]" : "w-[var(--te-sidebar-w)]",
          )}
        >
          <Brand s={s} collapsed={collapsed} />
          <SidebarNav nav={nav} pathname={pathname} collapsed={collapsed} label={s.mainNav} />
          <div className="te-nav flex flex-col gap-1 border-t border-nav-line p-2">
            <SidebarLogout action={logoutAction} label={s.logout} collapsed={collapsed} />
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={collapsed ? s.expandSidebar : s.collapseSidebar}
              title={`${collapsed ? s.expandSidebar : s.collapseSidebar} ( [ )`}
              aria-keyshortcuts="["
              aria-expanded={!collapsed}
              className={cn("flex h-9 items-center gap-3 rounded-md text-sm text-nav-muted hover:bg-nav-hover hover:text-nav-fg", collapsed ? "justify-center" : "px-3")}
            >
              <Icon name="panelLeft" size={18} />
              {!collapsed ? (
                <>
                  <span className="min-w-0 flex-1 truncate text-left">{s.collapseSidebar}</span>
                  <kbd aria-hidden className="rounded border border-nav-line px-1.5 font-sans text-2xs text-nav-muted">[</kbd>
                </>
              ) : null}
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-[var(--te-z-topbar)] flex h-[var(--te-topbar-h)] shrink-0 items-center gap-2 border-b border-nav-line bg-topbar px-3 backdrop-blur md:px-4">
            <IconButton icon="menu" label={s.openMenu} className="lg:hidden" onClick={() => setMobileOpen(true)} aria-expanded={mobileOpen} />
            <nav aria-label={s.breadcrumb} className="min-w-0 flex-1">
              {active ? (
                <ol className="flex min-w-0 items-center gap-1.5 text-sm">
                  {active.group.label && active.group.label !== active.item.label ? (
                    <li className="hidden shrink-0 items-center gap-1.5 text-muted sm:flex">
                      {active.group.label}
                      <Icon name="chevronRight" size={14} className="text-subtle" />
                    </li>
                  ) : null}
                  <li className="min-w-0 truncate font-semibold text-fg" aria-current="page">
                    {active.item.label}
                  </li>
                </ol>
              ) : null}
            </nav>
            <div className="flex shrink-0 items-center gap-1 md:gap-1.5">
              <SyncIndicator initial={lastSync ?? null} s={s} />
              <div className="hidden sm:block">
                <LangSwitch value={locale} label={s.language} />
              </div>
              <ThemeToggle initial={theme} labels={{ dark: s.themeDark, light: s.themeLight }} />
              <Link
                href="/notifications"
                aria-label={s.notifications(unreadNotifications)}
                className="relative grid size-[var(--te-h-md)] place-items-center rounded-md text-fg hover:bg-hover"
              >
                <Icon name="bell" size={16} />
                {unreadNotifications > 0 ? (
                  <span aria-hidden className="te-num absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-4 text-white ring-2 ring-surface dark:text-inverse">
                    {unreadText}
                  </span>
                ) : null}
              </Link>
              <UserMenu user={user} s={s} logoutAction={logoutAction} />
            </div>
          </header>

          {banner}

          <main id="te-main" tabIndex={-1} className="mx-auto w-full max-w-[var(--te-content-max)] flex-1 p-4 focus:outline-none md:p-6">
            {children}
          </main>

          <footer className="border-t border-line px-4 py-2.5 text-xs text-subtle md:px-6">
            <span className="te-num">{lastSync ? (lastSync.fullTime ? s.lastSync(lastSync.fullTime) : s.neverSynced) : s.sync.unknown}</span>
          </footer>
        </div>
      </div>

      <Drawer open={mobileOpen} onClose={() => setMobileOpen(false)} side="left" size="full" title={s.menu} className="sm:max-w-[var(--te-sidebar-w)]">
        <div className="-mx-5 -my-4 flex min-h-full flex-col">
          <SidebarNav nav={nav} pathname={pathname} collapsed={false} label={s.mainNav} onNavigate={() => setMobileOpen(false)} />
          <div className="border-t border-nav-line px-4 py-3 sm:hidden">
            <LangSwitch value={locale} label={s.language} />
          </div>
          <div className="te-nav border-t border-nav-line p-2">
            <SidebarLogout action={logoutAction} label={s.logout} />
          </div>
        </div>
      </Drawer>
    </ToastProvider>
  );
}
