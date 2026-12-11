import { cn } from "./cn";

/** Legend (DESIGN §7.4): nuqta + nom + qiymat. Matn — `text-fg`/`text-muted`, seriya rangida emas. Server Component. */
export type LegendItem = { key?: string; label: React.ReactNode; color: string; value?: React.ReactNode; share?: React.ReactNode };

export function Legend({ items, direction = "row", className }: { items: LegendItem[]; direction?: "row" | "column"; className?: string }) {
  return (
    <ul className={cn("flex gap-x-4 gap-y-1.5 text-xs", direction === "column" ? "flex-col" : "flex-wrap", className)}>
      {items.map((it, i) => (
        <li key={it.key ?? i} className="flex min-w-0 items-center gap-2">
          <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: it.color }} />
          <span className="min-w-0 truncate text-muted" title={typeof it.label === "string" ? it.label : undefined}>{it.label}</span>
          {it.value != null ? <span className="te-num ml-auto pl-2 font-medium text-fg">{it.value}</span> : null}
          {it.share != null ? <span className="te-num w-12 text-right text-subtle">{it.share}</span> : null}
        </li>
      ))}
    </ul>
  );
}
