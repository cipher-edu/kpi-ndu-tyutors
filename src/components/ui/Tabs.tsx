"use client";

import { useRef } from "react";
import { cn } from "./cn";
import { TabCount, tabClasses, tabListClasses } from "./tabStyles";

/*
 * Tabs (DESIGN §7.5, §4): WAI-ARIA tabs, **qo'lda faollashtirish** — ←/→/Home/End fokusni suradi, Enter/Space tanlaydi.
 * Sahifa bo'limlari yo'l segmentida bo'lsa (`/dashboard/[tab]`) — `LinkTabs` (server, `aria-current`).
 */

export type TabItem = { id: string; label: React.ReactNode; count?: number; dot?: "danger" | "warning" | "success"; disabled?: boolean };

export type TabsProps = {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  /** tab/panel id prefiksi (`TabPanel` bilan bog'lash) */
  idBase: string;
  variant?: "line" | "pill";
  size?: "sm" | "md";
  /** Ko'p tab (monitoring 9 ta) — gorizontal skroll */
  overflow?: "scroll" | "wrap";
  "aria-label": string;
  className?: string;
};

const dotCls = { danger: "bg-danger", warning: "bg-warning", success: "bg-success" } as const;

export function Tabs({ items, value, onChange, idBase, variant = "line", size = "md", overflow = "wrap", className, ...rest }: TabsProps) {
  const ref = useRef<HTMLDivElement>(null);
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const tabs = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)') ?? []);
    const idx = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (idx < 0) return;
    let next: number | null = null;
    if (e.key === "ArrowRight") next = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next == null) return;
    e.preventDefault();
    tabs[next].focus();
    tabs[next].scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  return (
    <div ref={ref} role="tablist" aria-label={rest["aria-label"]} onKeyDown={onKey} className={cn(tabListClasses(variant, overflow), className)}>
      {items.map((it) => {
        const sel = it.id === value;
        return (
          <button
            key={it.id}
            id={`${idBase}-tab-${it.id}`}
            type="button"
            role="tab"
            aria-selected={sel}
            aria-controls={`${idBase}-panel-${it.id}`}
            tabIndex={sel ? 0 : -1}
            disabled={it.disabled}
            onClick={() => onChange(it.id)}
            className={tabClasses(variant, size, sel)}
          >
            {it.label}
            {it.count != null ? <TabCount count={it.count} selected={sel} /> : null}
            {it.dot ? <span className={cn("size-1.5 rounded-full", dotCls[it.dot])} aria-hidden /> : null}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({ idBase, id, value, children, className, keepMounted }: { idBase: string; id: string; value: string; children: React.ReactNode; className?: string; keepMounted?: boolean }) {
  const active = id === value;
  if (!active && !keepMounted) return null;
  return (
    <div role="tabpanel" id={`${idBase}-panel-${id}`} aria-labelledby={`${idBase}-tab-${id}`} hidden={!active} tabIndex={0} className={cn("focus-visible:outline-none", className)}>
      {children}
    </div>
  );
}
