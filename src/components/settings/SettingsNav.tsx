"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, cn, type IconName } from "@/components/ui";

/** Sozlamalar chap ustuni (UX §1.3). Bandlar serverda ruxsat bo'yicha filtrlanadi; bu yerda faqat faol band. Mobilda — gorizontal skroll. */
export function SettingsNav({ items }: { items: { id: string; label: string; href: string; icon: IconName }[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Sozlamalar bo'limlari" className="md:w-60 md:shrink-0">
      <ul className="m-0 flex list-none gap-1 overflow-x-auto p-0 md:sticky md:top-4 md:flex-col md:overflow-visible">
        {items.map((it) => {
          const base = it.href.split("?")[0];
          const active = path === base || path.startsWith(`${base}/`);
          return (
            <li key={it.id} className="shrink-0">
              <Link
                href={it.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring",
                  active ? "bg-selected font-medium text-fg" : "text-muted hover:bg-hover hover:text-fg",
                )}
              >
                <Icon name={it.icon} size={16} aria-hidden />
                {it.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
