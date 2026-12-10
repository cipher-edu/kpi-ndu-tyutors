import { SettingsNav } from "./SettingsNav";
import type { SettingsNavItem } from "./nav";

/** Sozlamalar ramkasi: chap ichki menyu + kontent. Server Component (layout va dev vitrina ishlatadi). */
export function SettingsFrame({ items, children }: { items: readonly SettingsNavItem[]; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-6 md:flex-row md:items-start">
      <SettingsNav items={items.map(({ id, label, href, icon }) => ({ id, label, href, icon }))} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
