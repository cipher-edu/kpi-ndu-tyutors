"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Button, IconButton } from "./Button";
import { cn } from "./cn";
import { csvFilename, downloadCsv, toCsv, type CsvCell } from "./csv";
import { EmptyState } from "./EmptyState";
import { formatNumber } from "./format";
import { useUiStrings } from "./i18n";
import { Icon } from "./icons";
import { parseSort, sortParam, withQuery } from "./listQuery";
import { Pagination } from "./Pagination";
import { Table, type Column, type SortState } from "./Table";

/*
 * DataTable (DESIGN §7.6, UX §3.1) — `Table` ustiga toolbar (qidiruv, natija soni, ustunlar/zichlik, CSV), sahifalash.
 * Client komponent: `columns[].cell` funksiya bo'lgani uchun sahifa ustunlarni o'zining client faylida e'lon qiladi
 * (masalan `components/tutors/TutorsTable.tsx`), ma'lumotni esa server sahifa beradi.
 *
 * Holat manbalari (birini tanlang):
 *  - `urlState` — `?q=&sort=-total&page=&size=` URL'da (server sahifalash; server `parseListQuery` bilan o'qiydi). Tavsiya.
 *  - boshqariladigan — `sort/onSortChange`, `search`, `pagination.onPageChange` (client fetch).
 *  - klient — hech biri berilmasa: `sortValue` bo'yicha joyida saralash (kichik ro'yxatlar, ≤ 200 qator).
 */

export type DataColumn<T> = Column<T> & {
  /** Klient saralash va CSV uchun qiymat */
  sortValue?: (row: T) => string | number | null | undefined;
  /** CSV qiymati (yo'q bo'lsa `sortValue`; ikkalasi yo'q — ustun eksportga kirmaydi) */
  exportValue?: (row: T) => CsvCell;
  /** CSV sarlavhasi (`header` matn bo'lmasa majburiy) */
  exportHeader?: string;
  /** "Ustunlar" menyusida yashirish mumkin */
  hideable?: boolean;
  defaultHidden?: boolean;
};

export type SearchConfig = { value?: string; onChange?: (v: string) => void; placeholder?: string };

export type DataTableProps<T> = {
  columns: DataColumn<T>[];
  rows: T[];
  getRowId: (row: T) => string;
  caption: string;
  /** URL query'da holat (server sahifalash) */
  urlState?: boolean;
  sort?: SortState;
  onSortChange?: (s: SortState) => void;
  /** URL rejimida ruxsat etilgan saralash ustunlari (whitelist) */
  defaultSort?: SortState;
  /** Boshqariladigan (`value`+`onChange`) yoki URL rejimida faqat `placeholder`; `false` — qidiruvsiz */
  search?: SearchConfig | false;
  /** Server sahifalash: `total` — jami yozuvlar; URL rejimida `onPageChange` shart emas */
  pagination?: { page: number; size: number; total: number; onPageChange?: (p: number) => void; onSizeChange?: (s: number) => void };
  /** Ustunlar ko'rinishi localStorage kaliti: `te-cols:<tableId>` */
  tableId?: string;
  /** `export.excel` flagi o'chiq bo'lsa bermang. `onExport` — server eksporti (`?format=csv`), aks holda joriy qatorlar CSV. */
  export?: { filename: string; onExport?: () => void };
  onRowClick?: (row: T) => void;
  activeRowId?: string;
  rowTone?: (row: T) => "danger" | "warning" | undefined;
  loading?: boolean;
  error?: string | boolean;
  requestId?: string;
  onRetry?: () => void;
  retryHref?: string;
  empty?: React.ReactNode;
  /** Filtr faol — bo'sh natija "Hech narsa topilmadi" bo'ladi */
  filtersActive?: boolean;
  onClearFilters?: () => void;
  /** Toolbar chap qismi (filtr chiplari, selectlar) */
  filters?: React.ReactNode;
  /** Toolbar o'ng qismi (asosiy amal) */
  actions?: React.ReactNode;
  density?: "comfortable" | "compact";
  stickyHeader?: boolean;
  maxHeight?: number | string;
  footer?: React.ReactNode;
  className?: string;
};

function compare(a: string | number | null | undefined, b: string | number | null | undefined): number {
  if (a == null || a === "") return b == null || b === "" ? 0 : 1; // bo'sh — doim oxirida
  if (b == null || b === "") return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "uz");
}

function headerText<T>(c: DataColumn<T>): string {
  return c.exportHeader ?? (typeof c.header === "string" ? c.header : c.id);
}

function useColumnVisibility<T>(columns: DataColumn<T>[], tableId?: string) {
  const defaults = useMemo(() => Object.fromEntries(columns.map((c) => [c.id, !c.defaultHidden])), [columns]);
  const [vis, setVis] = useState<Record<string, boolean>>(defaults);
  useEffect(() => {
    if (!tableId) return;
    try {
      const raw = localStorage.getItem(`te-cols:${tableId}`);
      if (raw) setVis({ ...defaults, ...(JSON.parse(raw) as Record<string, boolean>) });
    } catch {
      /* buzilgan qiymat — standartga qaytamiz */
    }
  }, [tableId, defaults]);
  const toggle = useCallback(
    (id: string) =>
      setVis((v) => {
        const next = { ...v, [id]: !v[id] };
        if (tableId) {
          try {
            localStorage.setItem(`te-cols:${tableId}`, JSON.stringify(next));
          } catch {
            /* private rejim — saqlanmaydi */
          }
        }
        return next;
      }),
    [tableId],
  );
  return [vis, toggle] as const;
}

export function DataTable<T>(props: DataTableProps<T>) {
  const { columns, rows, getRowId, caption, urlState, pagination, tableId, filters, actions, className } = props;
  const t = useUiStrings();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const menuId = useId();

  /* ── saralash ── */
  const sortable = useMemo(() => columns.filter((c) => c.sortable).map((c) => c.id), [columns]);
  const [localSort, setLocalSort] = useState<SortState>(props.defaultSort ?? null);
  const urlSort = urlState ? (sp?.has("sort") ? parseSort(sp.get("sort") ?? undefined, sortable) : (props.defaultSort ?? null)) : null;
  const sort = urlState ? urlSort : props.onSortChange ? (props.sort ?? null) : localSort;
  const onSortChange = (s: SortState) => {
    if (urlState) router.replace(withQuery(pathname, sp ?? "", { sort: sortParam(s) ?? "", page: 1 }), { scroll: false });
    else if (props.onSortChange) props.onSortChange(s);
    else setLocalSort(s);
  };
  const clientSorted = useMemo(() => {
    if (urlState || props.onSortChange || !localSort) return rows;
    const col = columns.find((c) => c.id === localSort.id);
    if (!col?.sortValue) return rows;
    const k = col.sortValue;
    const dir = localSort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = k(a);
      const vb = k(b);
      if (va == null || va === "" || vb == null || vb === "") return compare(va, vb);
      return compare(va, vb) * dir;
    });
  }, [rows, columns, localSort, urlState, props.onSortChange]);

  /* ── qidiruv (300 ms debounce, `/` fokus, Esc tozalaydi) ── */
  const searchCfg = props.search === false ? null : (props.search ?? (urlState ? {} : null));
  const controlled = searchCfg?.onChange ? { value: searchCfg.value ?? "", onChange: searchCfg.onChange } : null;
  const external = controlled ? controlled.value : urlState ? (sp?.get("q") ?? "") : "";
  const [q, setQ] = useState(external);
  const lastSent = useRef(external);
  useEffect(() => {
    if (external !== lastSent.current) {
      lastSent.current = external;
      setQ(external);
    }
  }, [external]);
  const hasSearch = !!searchCfg;
  const onSearch = useRef<((v: string) => void) | null>(null);
  useEffect(() => {
    onSearch.current = controlled
      ? controlled.onChange
      : urlState
        ? (v: string) => router.replace(withQuery(pathname, sp ?? "", { q: v.trim(), page: 1 }), { scroll: false })
        : null;
  });
  useEffect(() => {
    if (!hasSearch || q === lastSent.current) return;
    const h = setTimeout(() => {
      lastSent.current = q;
      onSearch.current?.(q);
    }, 300);
    return () => clearTimeout(h);
  }, [q, hasSearch]);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!hasSearch) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [hasSearch]);

  /* ── ustunlar va zichlik ── */
  const [vis, toggleCol] = useColumnVisibility(columns, tableId);
  const [density, setDensity] = useState(props.density ?? "comfortable");
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);
  const visibleCols = columns.filter((c) => !c.hideable || vis[c.id] !== false);
  const hideable = columns.filter((c) => c.hideable);

  /* ── CSV ── */
  const exportCsv = () => {
    if (!props.export) return;
    if (props.export.onExport) return props.export.onExport();
    const cols = visibleCols.filter((c) => c.exportValue || c.sortValue);
    const body = clientSorted.map((r) => cols.map((c) => (c.exportValue ? c.exportValue(r) : (c.sortValue?.(r) ?? null))));
    downloadCsv(csvFilename(props.export.filename), toCsv(cols.map(headerText), body));
  };

  const total = pagination?.total ?? rows.length;
  const searching = q.trim() !== "" || !!props.filtersActive;
  const clearFilters =
    props.onClearFilters ??
    (urlState && searching
      ? () => {
          setQ("");
          lastSent.current = "";
          router.replace(pathname, { scroll: false });
        }
      : undefined);
  const empty =
    props.empty && !searching ? props.empty : searching ? <EmptyState variant="no-results" compact onClearFilters={clearFilters} /> : props.empty;

  return (
    <div className={cn("flex min-w-0 flex-col gap-3", className)}>
      <div className="flex flex-wrap items-center gap-2">
        {searchCfg ? (
          <div className="relative w-full sm:w-72">
            <Icon name="search" size={16} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-subtle" />
            <input
              ref={searchRef}
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && q) {
                  e.preventDefault();
                  setQ("");
                }
              }}
              placeholder={searchCfg.placeholder ?? t.table.search}
              aria-label={searchCfg.placeholder ?? t.table.search}
              aria-keyshortcuts="/"
              className="h-[var(--te-h-md)] w-full rounded-md border border-line bg-surface pr-8 pl-8 text-sm text-fg placeholder:text-subtle"
            />
            <kbd aria-hidden className="pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 rounded-xs border border-line px-1 text-2xs text-subtle sm:block">
              /
            </kbd>
          </div>
        ) : null}
        {filters}
        <div className="ml-auto flex items-center gap-2">
          <span className="te-num text-sm text-muted" aria-live="polite">
            {props.loading ? "" : t.table.results(formatNumber(total))}
          </span>
          <div ref={menuRef} className="relative">
            <IconButton
              icon="settings"
              label={t.table.columns}
              size="sm"
              variant="ghost"
              aria-expanded={menuOpen}
              aria-controls={menuId}
              onClick={() => setMenuOpen((o) => !o)}
            />
            {menuOpen ? (
              <div id={menuId} className="absolute top-full right-0 z-[var(--te-z-dropdown)] mt-1 w-60 rounded-lg border border-line bg-raised p-2 text-sm shadow-md">
                <fieldset>
                  <legend className="px-2 pb-1 text-2xs font-medium tracking-wide text-subtle uppercase">{t.table.density}</legend>
                  {(["comfortable", "compact"] as const).map((d) => (
                    <label key={d} className="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 hover:bg-hover">
                      <input type="radio" name={`${menuId}-density`} checked={density === d} onChange={() => setDensity(d)} />
                      {d === "compact" ? t.table.densityCompact : t.table.densityComfortable}
                    </label>
                  ))}
                </fieldset>
                {hideable.length ? (
                  <fieldset className="mt-2 border-t border-line pt-2">
                    <legend className="px-2 pb-1 text-2xs font-medium tracking-wide text-subtle uppercase">{t.table.columns}</legend>
                    {hideable.map((c) => (
                      <label key={c.id} className="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 hover:bg-hover">
                        <input type="checkbox" checked={vis[c.id] !== false} onChange={() => toggleCol(c.id)} />
                        {headerText(c)}
                      </label>
                    ))}
                  </fieldset>
                ) : null}
              </div>
            ) : null}
          </div>
          {props.export ? (
            <Button size="sm" iconLeft="download" onClick={exportCsv} disabled={props.loading || (!props.export.onExport && rows.length === 0)}>
              {t.table.exportCsv}
            </Button>
          ) : null}
          {actions}
        </div>
      </div>

      <Table
        columns={visibleCols}
        rows={clientSorted}
        getRowId={getRowId}
        caption={caption}
        sort={sort}
        onSortChange={onSortChange}
        onRowClick={props.onRowClick}
        activeRowId={props.activeRowId}
        rowTone={props.rowTone}
        loading={props.loading}
        error={props.error}
        requestId={props.requestId}
        onRetry={props.onRetry}
        retryHref={props.retryHref}
        empty={empty}
        density={density}
        stickyHeader={props.stickyHeader}
        maxHeight={props.maxHeight}
        footer={props.footer}
        strings={t}
      />

      {pagination && !props.error && total > 0 ? (
        <Pagination
          page={pagination.page}
          size={pagination.size}
          total={pagination.total}
          onPageChange={urlState ? undefined : pagination.onPageChange}
          onSizeChange={urlState ? undefined : pagination.onSizeChange}
        />
      ) : null}
    </div>
  );
}
