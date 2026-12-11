/**
 * Sidebar menyusi — YAGONA FAYL (DESIGN §8, UX §1.2). Sof modul (DB/Next importsiz): server layout `buildNav()` bilan
 * RBAC + feature flag bo'yicha filtrlaydi va client `AppShell` ga tayyor (serializatsiya qilinadigan) ro'yxat uzatadi.
 * Ruxsatsiz band KO'RINMAYDI; haqiqiy himoya — sahifada `requirePageUser(perm)` (B2) va API'da.
 */
import type { Permission, Role } from "@/server/rbac";
import type { IconName } from "@/components/ui/icons";
import type { Locale } from "@/components/ui/strings";
import { shellStringsFor, type NavLabelKey } from "./strings";

export type NavItemDef = {
  id: string;
  label: NavLabelKey;
  /** Faqat `tutor` roli bo'lgan foydalanuvchi uchun nom ("Tashriflarim") */
  tutorLabel?: NavLabelKey;
  href: string;
  /** Faol bandni aniqlash prefiksi (standart `href`); masalan `/dashboard` → barcha tablar */
  match?: string;
  icon: IconName;
  /** Kamida bittasi (rol matritsasi §5.2) kerak; yo'q — hammaga (Yordam) */
  perm?: Permission | readonly Permission[];
  /** Faqat shu rollar orqali berilgan ruxsat hisoblanadi (masalan tyutorga "Tyutorlar" ko'rinmaydi) */
  roles?: readonly Role[];
  /** Feature flag (hamma rol uchun) */
  flag?: string;
  /** Rolga xos feature flag (UX §1.2 ⚑): dekan navbati `kpi.dean_precheck`, tyutor reytingi `rating.visible_to_tutors` */
  flagFor?: Partial<Record<Role, string>>;
  /**
   * Sahifa hali qurilmagan (I-QW01): band menyuda KO'RINMAYDI (404 ga olib bormasin). Qiymat — sahifa egasi (§3.1).
   * Egasi `src/app/(app)<href>/page.tsx` ni qo'shganda shu maydonni olib tashlaydi; `tests/unit/shell/nav.test.ts`
   * har bir ko'rinadigan band uchun sahifa mavjudligini tekshiradi.
   */
  pendingPage?: "F2" | "F3";
};

export type NavGroupDef = { id: string; label?: NavLabelKey; items: readonly NavItemDef[] };

/** Serializatsiya qilinadigan, filtrlangan menyu (server → client). */
export type NavItem = { id: string; label: string; href: string; match: string; icon: IconName; badge?: number };
export type NavGroup = { id: string; label?: string; items: NavItem[] };

const STAFF: readonly Role[] = ["superadmin", "admin", "leadership", "commission", "commission_chair", "prevention_inspector", "dean"];

/** UX §1.2 tartibi. */
export const NAV: readonly NavGroupDef[] = [
  {
    id: "me",
    items: [{ id: "me", label: "me", href: "/me", icon: "home", perm: "kpi.read", roles: ["tutor"] }],
  },
  {
    id: "general",
    label: "groupGeneral",
    items: [
      { id: "dashboard", label: "dashboard", href: "/dashboard/overview", match: "/dashboard", icon: "dashboard", perm: "dashboard.read" },
      // D-132: taqdimot (to'liq ekran, sidebar'siz) — rahbariyat, superadmin, komissiya raisi (universitet), dekan (o'z fakulteti).
      { id: "presentation", label: "presentation", href: "/presentation", icon: "trendUp", perm: "dashboard.read", roles: ["superadmin", "leadership", "commission_chair", "dean"] },
      // D-122: rahbariyat paneli — rektor/rahbariyat, superadmin (universitet), dekan (o'z fakulteti).
      { id: "leadership", label: "leadership", href: "/dashboard/leadership", icon: "barChart", perm: "dashboard.read", roles: ["superadmin", "leadership", "dean"] },
      { id: "tutors", label: "tutors", href: "/tutors", icon: "users", perm: "tutors.read", roles: STAFF },
      { id: "students", label: "students", href: "/students", icon: "graduation", perm: "students.read", roles: STAFF },
      // D-117: HEMIS'da guruhiga tyutor tayinlanmagan faol talabalar (badge — scope ichidagi soni, `getShellData`).
      { id: "students-unassigned", label: "studentsUnassigned", href: "/students/unassigned", icon: "alert", perm: "students.read", roles: STAFF },
      { id: "monitoring", label: "monitoring", href: "/monitoring/students", match: "/monitoring", icon: "activity", perm: "monitoring.read" },
      { id: "visits", label: "visits", tutorLabel: "visitsMine", href: "/visits", icon: "mapPin", perm: "visits.read" },
      // D-126: tyutor marshruti (normasi bajarilmagan talabalar, xarita, xonadon klasterlari).
      { id: "visits-route", label: "visitsRoute", href: "/visits/route", icon: "mapPin", perm: "visits.create", roles: ["tutor"] },
      { id: "applications", label: "applications", tutorLabel: "applicationsMine", href: "/applications", icon: "mail", perm: "applications.read" },
    ],
  },
  {
    id: "kpi",
    label: "groupKpi",
    items: [
      { id: "kpi-my", label: "kpiMy", href: "/kpi/my", icon: "fileText", perm: "kpi.evidence.manage_own" },
      { id: "kpi-review", label: "kpiReview", href: "/kpi/review", icon: "clipboardCheck", perm: "kpi.evidence.review", flagFor: { dean: "kpi.dean_precheck" } },
      // I-QZ05: flaglar sahifasi (taklif — komissiya/dekan S, tasdiq — rais); dekanda `/kpi/review` flag o'chiq bo'lsa ham kirish yo'li bo'lsin.
      { id: "kpi-flags", label: "kpiFlags", href: "/kpi/review/flags", icon: "shield", perm: ["kpi.flags.propose", "kpi.flags.confirm"] },
      // D-123: yakuniy natijadan keyingi e'tirozlar — komissiya raisi (qaror), superadmin (o'qish).
      { id: "kpi-appeals", label: "kpiAppeals", href: "/kpi/appeals", icon: "alert", perm: "kpi.periods.close" },
      { id: "kpi-results", label: "kpiResults", href: "/kpi/results", icon: "star", perm: "kpi.read", roles: STAFF },
      { id: "kpi-rating", label: "kpiRating", href: "/kpi/rating", icon: "barChart", perm: "kpi.rating.read", flagFor: { tutor: "rating.visible_to_tutors" } },
      { id: "kpi-incentives", label: "kpiIncentives", href: "/kpi/incentives", icon: "gift", perm: "kpi.incentives.read", roles: STAFF },
      {
        id: "kpi-contest",
        label: "kpiContest",
        href: "/kpi/contest",
        icon: "trophy",
        perm: "kpi.read",
        roles: ["superadmin", "admin", "leadership", "commission_chair", "tutor"],
        flag: "contest.enabled",
      },
      { id: "kpi-surveys", label: "kpiSurveys", href: "/kpi/surveys", icon: "listChecks", perm: "surveys.manage" },
      { id: "kpi-models", label: "kpiModels", href: "/kpi/models", icon: "layers", perm: "kpi.models.manage" },
      { id: "kpi-periods", label: "kpiPeriods", href: "/kpi/periods", icon: "calendar", perm: ["kpi.periods.manage", "kpi.periods.close"] },
    ],
  },
  {
    id: "reports",
    label: "groupReports",
    items: [{ id: "reports", label: "reports", tutorLabel: "reportsMine", href: "/reports", icon: "download", perm: "reports.export" }],
  },
  {
    id: "system",
    label: "groupSystem",
    items: [
      { id: "settings", label: "settings", href: "/settings/features", match: "/settings", icon: "settings", perm: "settings.manage" },
      // Dekan: sozlamalardan faqat foydalanuvchilar ro'yxati (o'qish, scope) — UX §1.2
      { id: "settings-users", label: "users", href: "/settings/users", icon: "userCheck", perm: "users.read", roles: ["dean"] },
      // D-128: savat — o'chirilgan yozuvlar (o'ziniki; superadmin/admin — hammasi), badge — soni.
      { id: "trash", label: "trash", href: "/trash", icon: "trash", perm: ["visits.create", "kpi.evidence.manage_own", "kpi.models.manage"] },
      { id: "help", label: "help", href: "/help", icon: "help" },
    ],
  },
];

export type NavContext = {
  grants: readonly { role: Role }[];
  /** `accessFor(role, perm) !== null` (rbac.ts) — nav.ts rbac runtime'ini import qilmaydi */
  allows: (role: Role, perm: Permission) => boolean;
  flags: Readonly<Record<string, boolean>>;
  badges?: Readonly<Record<string, number>>;
  locale: Locale;
};

export function isItemVisible(item: NavItemDef, ctx: Pick<NavContext, "grants" | "allows" | "flags">): boolean {
  // D-75 (foydalanuvchi qarori): qurilayotgan sahifalar menyuda KO'RINADI — `(app)/[...pending]` "Qurilmoqda" holatini beradi (404 emas).
  if (!item.perm) return true;
  const perms: readonly Permission[] = typeof item.perm === "string" ? [item.perm] : item.perm;
  return ctx.grants.some((g) => {
    if (item.roles && !item.roles.includes(g.role)) return false;
    if (!perms.some((p) => ctx.allows(g.role, p))) return false;
    const flag = item.flagFor?.[g.role] ?? item.flag;
    return !flag || ctx.flags[flag] === true;
  });
}

/** RBAC + flag filtri, nomlar locale'da, bo'sh guruhlar tashlanadi. */
export function buildNav(defs: readonly NavGroupDef[], ctx: NavContext): NavGroup[] {
  const s = shellStringsFor(ctx.locale).nav;
  const tutorOnly = ctx.grants.length > 0 && ctx.grants.every((g) => g.role === "tutor");
  const out: NavGroup[] = [];
  for (const g of defs) {
    const items = g.items
      .filter((it) => isItemVisible(it, ctx))
      .map<NavItem>((it) => {
        const badge = ctx.badges?.[it.id];
        return {
          id: it.id,
          label: s[tutorOnly && it.tutorLabel ? it.tutorLabel : it.label],
          href: it.href,
          match: it.match ?? it.href,
          icon: it.icon,
          ...(badge ? { badge } : {}),
        };
      });
    if (items.length) out.push({ id: g.id, ...(g.label ? { label: s[g.label] } : {}), items });
  }
  return out;
}

const matches = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`);

/** Eng uzun mos prefiks — faol band (aria-current) va breadcrumb uchun. */
export function findActive(nav: readonly NavGroup[], pathname: string): { group: NavGroup; item: NavItem } | null {
  let best: { group: NavGroup; item: NavItem } | null = null;
  for (const group of nav)
    for (const item of group.items)
      if (matches(pathname, item.match) && (!best || item.match.length > best.item.match.length)) best = { group, item };
  return best;
}

/** Kirishdan keyingi bosh sahifa (UX §1.1): faqat tyutor → /me, qolganlar → /dashboard/overview. */
export function homePathFor(grants: readonly { role: Role }[]): string {
  return grants.length > 0 && grants.every((g) => g.role === "tutor") ? "/me" : "/dashboard/overview";
}
