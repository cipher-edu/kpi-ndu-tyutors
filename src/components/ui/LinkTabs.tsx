import Link from "next/link";
import { cn } from "./cn";
import { TabCount, tabClasses, tabListClasses } from "./tabStyles";

/*
 * Yo'l segmentidagi tablar (`/dashboard/[tab]`, `/monitoring/[tab]` — UX §1.4): oddiy havolalar `<nav>` ichida,
 * faol — `aria-current="page"`. JS'siz ishlaydi (Server Component), "orqaga" va ulashish tabiiy.
 */

export type LinkTabItem = { id: string; label: React.ReactNode; href: string; count?: number };

export type LinkTabsProps = {
  items: LinkTabItem[];
  /** Faol tab id (server `params.tab` dan) */
  value: string;
  "aria-label": string;
  variant?: "line" | "pill";
  size?: "sm" | "md";
  overflow?: "scroll" | "wrap";
  className?: string;
};

export function LinkTabs({ items, value, variant = "line", size = "md", overflow = "scroll", className, ...rest }: LinkTabsProps) {
  return (
    <nav aria-label={rest["aria-label"]} className={cn(tabListClasses(variant, overflow), className)}>
      {items.map((it) => {
        const sel = it.id === value;
        return (
          <Link key={it.id} href={it.href} aria-current={sel ? "page" : undefined} className={tabClasses(variant, size, sel)}>
            {it.label}
            {it.count != null ? <TabCount count={it.count} selected={sel} /> : null}
          </Link>
        );
      })}
    </nav>
  );
}
