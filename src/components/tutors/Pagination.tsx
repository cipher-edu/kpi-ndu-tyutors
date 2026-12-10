import Link from "next/link";
import { cn, formatNumber, Icon } from "@/components/ui";
import { hrefWith, PAGE_SIZES, type SearchParams } from "./list";

/** Server sahifalash (UX §3.1: 50/100/200). VAQTINCHALIK — F1 `DataTable` pagination'i bilan almashtiriladi. */
export function Pagination({ path, sp, page, size, total }: { path: string; sp: SearchParams; page: number; size: number; total: number }) {
  const last = Math.max(1, Math.ceil(total / size));
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  const link = "inline-flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-sm text-fg hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
  const off = "pointer-events-none text-subtle";
  return (
    <nav aria-label="Sahifalash" className="flex flex-wrap items-center justify-between gap-3 px-1 py-1 text-sm text-muted">
      <p className="te-num">
        {formatNumber(from)}–{formatNumber(to)} / {formatNumber(total)}
      </p>
      <div className="flex items-center gap-1">
        <Link href={hrefWith(path, sp, { page: page > 2 ? page - 1 : undefined })} aria-label="Oldingi sahifa" aria-disabled={page <= 1 || undefined} tabIndex={page <= 1 ? -1 : undefined} className={cn(link, page <= 1 && off)}>
          <Icon name="chevronLeft" size={16} />
        </Link>
        <span className="te-num px-2" aria-current="page">
          {page} / {last}
        </span>
        <Link href={hrefWith(path, sp, { page: page + 1 })} aria-label="Keyingi sahifa" aria-disabled={page >= last || undefined} tabIndex={page >= last ? -1 : undefined} className={cn(link, page >= last && off)}>
          <Icon name="chevronRight" size={16} />
        </Link>
        <span className="ml-2 hidden sm:inline">Sahifada:</span>
        {PAGE_SIZES.map((s) => (
          <Link key={s} href={hrefWith(path, sp, { size: s === 50 ? undefined : s, page: undefined })} aria-current={s === size ? "true" : undefined} className={cn(link, s === size && "bg-surface-2 font-semibold")}>
            {s}
          </Link>
        ))}
      </div>
    </nav>
  );
}
