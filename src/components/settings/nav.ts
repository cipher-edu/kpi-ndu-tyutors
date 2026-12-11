import type { Permission } from "@/server/rbac";
import type { IconName } from "@/components/ui";

/** Sozlamalar ichki menyusi (UX §1.3). Faqat qurilgan sahifalar; qolganlari (participants, calendar, risk-rules, audit) qurilganda qo'shiladi. */
/** `perm` yo'q — har bir faol foydalanuvchi (D-121: Profil). */
export type SettingsNavItem = { id: string; label: string; href: string; icon: IconName; perm?: Permission };

export const SETTINGS_NAV: readonly SettingsNavItem[] = [
  { id: "features", label: "Funksiya kalitlari", href: "/settings/features", icon: "settings", perm: "settings.manage" },
  // D-120: tashrif normalari (kategoriya × chorak), ball va avto-qabul sozlamalari (`settings.manage`; servis `kpi.models.manage` ham qabul qiladi).
  { id: "visit-norms", label: "Tashrif normalari", href: "/settings/visit-norms", icon: "mapPin", perm: "settings.manage" },
  // D-123: KPI mezonlari bo'yicha chorak normalari (nizom + ish beruvchi), tavsiya ball va e'tiroz muddatlari.
  // D-125: erta ogohlantirish — talaba xavf balli omillari, chegaralar, zonalar (`settings.manage`).
  { id: "risk-model", label: "Xavf modeli", href: "/settings/risk-model", icon: "alert", perm: "settings.manage" },
  { id: "kpi-norms", label: "KPI bajarish normalari", href: "/settings/kpi-norms", icon: "listChecks", perm: "kpi.models.manage" },
  { id: "integrations", label: "Integratsiyalar", href: "/settings/integrations", icon: "globe", perm: "integrations.read" },
  { id: "sync", label: "Sinxronlash va ma'lumot sifati", href: "/settings/sync", icon: "refresh", perm: "sync.run" },
  { id: "users", label: "Foydalanuvchilar va rollar", href: "/settings/users", icon: "userCheck", perm: "users.read" },
  // D-122: vazirlik shaklidagi hisobotlar sarlavhasi va imzo joylari
  { id: "reports", label: "Hisobot rekvizitlari", href: "/settings/reports", icon: "fileText", perm: "settings.manage" },
  // D-121: monitoring/Telegram (superadmin) va har bir foydalanuvchi profili — Telegram bog'lash (perm'siz).
  { id: "monitoring", label: "Monitoring va bildirishnomalar", href: "/settings/monitoring", icon: "activity", perm: "security.manage" },
  { id: "profile", label: "Profil: Telegram", href: "/settings/profile", icon: "user" },
];
