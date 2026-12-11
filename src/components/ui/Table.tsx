import { cn } from "./cn";
import { EmptyState } from "./EmptyState";
import { Icon } from "./icons";
import { Skeleton } from "./Skeleton";
import type { UiStrings } from "./strings";

/*
 * Table (UI kit 1-qism): semantik `<table>`, 4 holat, saralash sarlavhasi (`aria-sort`), qator → drawer.
 * Sprint 1 dagi `DataTable` (qidiruv, sahifalash, ustunlar, eksport — DESIGN §7.6) shu ustiga quriladi;
 * `Column<T>` tipi DESIGN §7.6 bilan mos (kichik qism).
 * Hook'siz: Server Component'da `cell` funksiyalari serverda chiziladi; `onSortChange`/`onRowClick` — client ota'dan.
 */

export type SortState = { id: string; dir: "asc" | "desc" } | null;

export type Column<T> = {
  id: string;
  header: React.ReactNode;
  cell: (row: T) => React.ReactNode;
  sortable?: boolean;
  /** Raqamlar — "end" (+ `te-num` avtomatik) */
  align?: "start" | "end" | "center";
  width?: number | string;
  minWidth?: number;
  /** Birinchi ustun (F.I.O) 390px'da qotiriladi */
  sticky?: "start";
  truncate?: boolean;
};

export type TableProps<T> = {
  columns: Column<T>[];
  rows: T[];
  getRowId: (row: T) => string;
  /** Jadval nomi (screen reader; `captionVisible` bo'lsa ko'rinadi) */
  caption: string;
  captionVisible?: boolean;
  sort?: SortState;
  /** asc → desc → null (UX §3.1) */
  onSortChange?: (s: SortState) => void;
  onRowClick?: (row: T) => void;
  /** Drawer ochiq qator */
  activeRowId?: string;
  /** Chap 3px chiziq (masalan "Kritik") */
  rowTone?: (row: T) => "danger" | "warning" | undefined;
  loading?: boolean;
  /** Xato matni (true → standart) */
  error?: string | boolean;
  requestId?: string;
  onRetry?: () => void;
  retryHref?: string;
  /** Bo'sh holat (standart — EmptyState compact) */
  empty?: React.ReactNode;
  density?: "comfortable" | "compact";
  stickyHeader?: boolean;
  maxHeight?: number | string;
  footer?: React.ReactNode;
  className?: string;
  /** Locale matnlari (saralash sr-matni); berilmasa — uz */
  strings?: Pick<UiStrings, "sortAsc" | "sortDesc">;
};

const alignCls = { start: "text-left", end: "text-right te-num", center: "text-center" } as const;

function nextSort(cur: SortState, id: string): SortState {
  if (!cur || cur.id !== id) return { id, dir: "asc" };
  return cur.dir === "asc" ? { id, dir: "desc" } : null;
}

export function Table<T>({
  columns,
  rows,
  getRowId,
  caption,
  captionVisible,
  sort,
  onSortChange,
  onRowClick,
  activeRowId,
  rowTone,
  loading,
  error,
  requestId,
  onRetry,
  retryHref,
  empty,
  density = "comfortable",
  stickyHeader,
  maxHeight,
  footer,
  className,
  strings,
}: TableProps<T>) {
  const s = strings ?? { sortAsc: "o'sish bo'yicha saralangan", sortDesc: "kamayish bo'yicha saralangan" };
  const rowH = density === "compact" ? "h-8" : "h-[var(--te-row-h)]";
  const cellPx = "px-[var(--te-cell-px)]";
  const showBody = !loading && !error && rows.length > 0;

  return (
    <div className={cn("min-w-0 overflow-hidden rounded-card border border-line bg-surface", className)}>
      <div className="te-scroll relative overflow-auto" style={maxHeight ? { maxHeight } : undefined} aria-busy={loading || undefined}>
        <table className="w-full border-separate border-spacing-0 text-sm">
          <caption className={captionVisible ? "px-4 py-3 text-left text-lg font-semibold" : "te-sr-only"}>{caption}</caption>
          <thead className={cn(stickyHeader && "sticky top-0 z-[var(--te-z-sticky)]")}>
            <tr>
              {columns.map((c) => {
                const active = sort?.id === c.id ? sort.dir : null;
                const ariaSort = c.sortable ? (active === "asc" ? "ascending" : active === "desc" ? "descending" : "none") : undefined;
                return (
                  <th
                    key={c.id}
                    scope="col"
                    aria-sort={ariaSort}
                    style={{ width: c.width, minWidth: c.minWidth }}
                    className={cn(
                      "h-9 border-b border-line bg-surface-2 text-xs font-medium whitespace-nowrap text-muted",
                      cellPx,
                      alignCls[c.align ?? "start"],
                      c.sticky && "sticky left-0 z-[1]",
                    )}
                  >
                    {c.sortable && onSortChange ? (
                      <button
                        type="button"
                        onClick={() => onSortChange(nextSort(sort ?? null, c.id))}
                        className={cn("te-focus-inset -mx-1 inline-flex items-center gap-1 rounded-xs px-1 hover:text-fg", active && "text-fg", c.align === "end" && "flex-row-reverse")}
                      >
                        {c.header}
                        <Icon name={active === "asc" ? "arrowUp" : active === "desc" ? "arrowDown" : "chevronsUpDown"} size={12} className={active ? "" : "opacity-60"} />
                        {active ? <span className="te-sr-only">, {active === "asc" ? s.sortAsc : s.sortDesc}</span> : null}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: 8 }, (_, r) => (
                  <tr key={r} aria-hidden className={rowH}>
                    {columns.map((c, ci) => (
                      <td key={c.id} className={cn("border-b border-line-subtle", cellPx)}>
                        <Skeleton height={10} width={ci === 0 ? "70%" : "50%"} className={c.align === "end" ? "ml-auto" : undefined} />
                      </td>
                    ))}
                  </tr>
                ))
              : null}
            {showBody
              ? rows.map((row) => {
                  const id = getRowId(row);
                  const tone = rowTone?.(row);
                  const isActive = activeRowId === id;
                  return (
                    <tr
                      key={id}
                      tabIndex={onRowClick ? 0 : undefined}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      onKeyDown={
                        onRowClick
                          ? (e) => {
                              if (e.key === "Enter" && e.target === e.currentTarget) onRowClick(row);
                            }
                          : undefined
                      }
                      className={cn(
                        rowH,
                        "group te-focus-inset",
                        onRowClick && "cursor-pointer",
                        isActive ? "bg-selected" : "hover:bg-hover",
                      )}
                    >
                      {columns.map((c, ci) => {
                        const content = c.cell(row);
                        // D-131: kesilgan sodda matnli katak — to'liq qiymat `title`da.
                        const full = c.truncate && (typeof content === "string" || typeof content === "number") ? String(content) : undefined;
                        return (
                        <td
                          key={c.id}
                          title={full}
                          className={cn(
                            "border-b border-line-subtle py-1.5 text-fg group-last:border-b-0",
                            cellPx,
                            alignCls[c.align ?? "start"],
                            c.truncate && "max-w-0 truncate",
                            c.sticky && cn("sticky left-0 z-[1]", isActive ? "bg-selected" : "bg-surface group-hover:bg-surface-2"),
                            ci === 0 && tone && (tone === "danger" ? "shadow-[inset_3px_0_0_var(--te-danger)]" : "shadow-[inset_3px_0_0_var(--te-warning)]"),
                          )}
                        >
                          {content}
                        </td>
                        );
                      })}
                    </tr>
                  );
                })
              : null}
          </tbody>
          {footer && showBody ? <tfoot className="bg-surface-2 font-medium">{footer}</tfoot> : null}
        </table>
      </div>
      {!loading && error ? (
        <EmptyState variant="error" compact className="m-3" description={typeof error === "string" ? error : undefined} requestId={requestId} onRetry={onRetry} retryHref={retryHref} />
      ) : null}
      {!loading && !error && rows.length === 0 ? (empty ?? <EmptyState compact />) : null}
    </div>
  );
}
