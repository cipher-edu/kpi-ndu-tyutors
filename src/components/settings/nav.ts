import type { Permission } from "@/server/rbac";
import type { IconName } from "@/components/ui";

/** Sozlamalar ichki menyusi (UX §1.3). Faqat qurilgan sahifalar; qolganlari (participants, calendar, risk-rules, audit) qurilganda qo'shiladi. */
export type SettingsNavItem = { id: string; label: string; href: string; icon: IconName; perm: Permission };

export const SETTINGS_NAV: readonly SettingsNavItem[] = [
  { id: "features", label: "Funksiya kalitlari", href: "/settings/features", icon: "settings", perm: "settings.manage" },
  { id: "integrations", label: "Integratsiyalar", href: "/settings/integrations", icon: "globe", perm: "integrations.read" },
  { id: "sync", label: "Sinxronlash va ma'lumot sifati", href: "/settings/sync", icon: "refresh", perm: "sync.run" },
  { id: "users", label: "Foydalanuvchilar va rollar", href: "/settings/users", icon: "userCheck", perm: "users.read" },
];
