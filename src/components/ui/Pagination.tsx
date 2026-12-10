"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cn } from "./cn";
import { formatNumber } from "./format";
import { useUiStrings } from "./i18n";
import { Icon } from "./icons";
import { DEFAULT_PAGE_SIZE, PAGE_SIZES, withQuery } from "./listQuery";

/*
 * Pagination (DESIGN §7.5): standart 50, [50, 100, 200] (D-46, API `size ≤ 200`).
 * Ikki rejim:
 *  - URL (callback berilmasa): `?page=&size=` havolalari — Server Component sahifadan to'g'ridan-to'g'ri ishlatiladi
 *    (`useSearchParams` → dinamik sahifada; statik sahifada `<Suspense>` ichiga oling).
 *  - Boshqariladigan: `onPageChange` / `onSizeChange` (client ota).
 */

export type PaginationProps = {
  page: number;
  size?: number;
  total: number;
  sizes?: readonly number[];
  onPageChange?: (page: number) => void;
  onSizeChange?: (size: number) => void;
  className?: string;
};

/** 1 … 4 5 6 … 20 */
export function pageWindow(page: number, pages: number): (number | "gap")[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out: (number | "gap")[] = [1];
  const from = Math.max(2, page - 1);
  const to = Math.min(pages - 1, page + 1);
  if (from > 2) out.push("gap");
  for (let i = from; i <= to; i++) out.push(i);
  if (to < pages - 1) out.push("gap");
  out.push(pages);
  return out;
}

const itemCls =
  "inline-flex h-[var(--te-h-sm)] min-w-[var(--te-h-sm)] items-center justify-center rounded-md px-2 text-sm te-num text-muted hover:bg-hover hover:text-fg";

export function Pagination({ page, size = DEFAULT_PAGE_SIZE, total, sizes = PAGE_SIZES, onPageChange, onSizeChange, className }: PaginationProps) {
  const t = useUiStrings().table;
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const urlMode = !onPageChange;
  const pages = Math.max(1, Math.ceil(total / size));
  const cur = Math.min(Math.max(1, page), pages);
  const from = total === 0 ? 0 : (cur - 1) * size + 1;
  const to = Math.min(total, cur * size);
  const href = (p: number) => withQuery(pathname, sp ?? "", { page: p });

  // Oddiy render funksiyasi (ichki komponent emas — har renderda qayta mount bo'lmasin, fokus saqlansin)
  const item = (p: number, children: React.ReactNode, label?: string, disabled?: boolean) => {
    const current = p === cur && !label;
    const cls = cn(itemCls, current && "bg-selected font-semibold text-fg", disabled && "pointer-events-none opacity-40");
    if (disabled) {
      return (
        <span aria-disabled="true" aria-label={label} className={cls}>
          {children}
        </span>
      );
    }
    return urlMode ? (
      <Link href={href(p)} scroll={false} aria-label={label ?? t.page(p)} aria-current={current ? "page" : undefined} className={cn(cls)}>
        {children}
      </Link>
    ) : (
      <button type="button" onClick={() => onPageChange?.(p)} aria-label={label ?? t.page(p)} aria-current={current ? "page" : undefined} className={cn(cls)}>
        {children}
      </button>
    );
  };

  return (
    <nav aria-label={t.pagination} className={cn("flex flex-wrap items-center justify-between gap-3 text-sm", className)}>
      <p className="te-num text-muted" aria-live="polite">
        {t.range(formatNumber(from), formatNumber(to), formatNumber(total))}
      </p>
      <div className="flex items-center gap-3">
        <label className="hidden items-center gap-2 text-muted sm:flex">
          {t.perPage}
          <select
            value={size}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (onSizeChange) onSizeChange(n);
              else router.push(withQuery(pathname, sp ?? "", { size: n, page: 1 }), { scroll: false });
            }}
            className="h-[var(--te-h-sm)] rounded-md border border-line bg-surface px-2 text-sm text-fg"
          >
            {sizes.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <ul className="flex items-center gap-0.5">
          <li>
            {item(cur - 1, <Icon name="chevronLeft" size={16} />, t.prev, cur <= 1)}
          </li>
          {pageWindow(cur, pages).map((p, i) =>
            p === "gap" ? (
              <li key={`g${i}`} aria-hidden className="px-1 text-subtle">
                …
              </li>
            ) : (
              <li key={p}>
                {item(p, p)}
              </li>
            ),
          )}
          <li>
            {item(cur + 1, <Icon name="chevronRight" size={16} />, t.next, cur >= pages)}
          </li>
        </ul>
      </div>
    </nav>
  );
}
