"use client";

import { useId, useState } from "react";
import { Button } from "./Button";
import { cn } from "./cn";
import { csvFilename, downloadCsv, toCsv } from "./csv";
import { EmptyState } from "./EmptyState";
import { useUiStrings } from "./i18n";
import { Skeleton } from "./Skeleton";

/*
 * ChartCard (DESIGN §7.4): `<figure>` + sarlavha, "Grafik | Jadval" almashtirgich (grafik ma'lumotining matnli muqobili —
 * WCAG 1.1.1), 4 holat (loading/empty/error/ma'lumot), CSV (flag `export.excel` — `exportName` bering).
 * `table` — serializatsiya qilinadigan (server sahifadan uzatish mumkin), grafik esa `children` (Donut/BarChart server komponentlari).
 */

export type ChartTable = {
  columns: { key: string; label: string; align?: "start" | "end" }[];
  rows: Record<string, string | number | null>[];
};

export type ChartCardProps = {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  table?: ChartTable;
  loading?: boolean;
  empty?: boolean | React.ReactNode;
  error?: string | boolean;
  requestId?: string;
  retryHref?: string;
  /** CSV fayl nomi asosi; berilmasa CSV tugmasi yo'q */
  exportName?: string;
  headingLevel?: 2 | 3;
  className?: string;
  children?: React.ReactNode;
};

export function ChartCard({ title, subtitle, actions, table, loading, empty, error, requestId, retryHref, exportName, headingLevel = 2, className, children }: ChartCardProps) {
  const t = useUiStrings();
  const [view, setView] = useState<"chart" | "table">("chart");
  const id = useId();
  const H = headingLevel === 3 ? "h3" : "h2";
  const ready = !loading && !error && !empty;

  return (
    <figure aria-labelledby={`${id}-t`} aria-busy={loading || undefined} className={cn("m-0 flex min-w-0 flex-col rounded-card border border-line bg-surface", className)}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 pt-4 md:px-5">
        <div className="min-w-0 flex-1">
          <H id={`${id}-t`} className="flex items-center gap-2 text-base font-semibold text-fg">
            {title}
          </H>
          {subtitle ? <p className="mt-0.5 text-sm text-muted">{subtitle}</p> : null}
        </div>
        <div className="flex items-center gap-2">
          {actions}
          {table && ready ? (
            <div role="group" aria-label={t.chart.view} className="inline-flex h-[var(--te-h-sm)] items-center rounded-full bg-sunken p-0.5">
              {(["chart", "table"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                  className={cn("h-full rounded-full px-3 text-xs font-medium", view === v ? "bg-surface text-fg shadow-xs" : "text-muted hover:text-fg")}
                >
                  {v === "chart" ? t.chart.chart : t.chart.table}
                </button>
              ))}
            </div>
          ) : null}
          {exportName && table && ready ? (
            <Button
              size="xs"
              shape="pill"
              iconLeft="download"
              onClick={() => downloadCsv(csvFilename(exportName), toCsv(table.columns.map((c) => c.label), table.rows.map((r) => table.columns.map((c) => r[c.key]))))}
            >
              CSV
            </Button>
          ) : null}
        </div>
      </div>
      <div className="flex-1 p-4 md:p-5">
        {loading ? (
          <div aria-hidden className="flex h-48 items-end gap-3">
            {[60, 85, 40, 70, 95, 55].map((h, i) => (
              <Skeleton key={i} height={`${h}%`} className="flex-1" radius={4} />
            ))}
          </div>
        ) : error ? (
          <EmptyState variant="error" compact description={typeof error === "string" ? error : undefined} requestId={requestId} retryHref={retryHref} />
        ) : empty ? (
          empty === true ? <EmptyState compact /> : empty
        ) : view === "table" && table ? (
          <div className="te-scroll overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  {table.columns.map((c) => (
                    <th key={c.key} scope="col" className={cn("border-b border-line px-2 py-1.5 text-xs font-medium text-muted", c.align === "end" ? "text-right" : "text-left")}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r, i) => (
                  <tr key={i}>
                    {table.columns.map((c) => (
                      <td key={c.key} className={cn("border-b border-line-subtle px-2 py-1.5 text-fg", c.align === "end" && "te-num text-right")}>
                        {r[c.key] ?? "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          children
        )}
      </div>
      {loading ? <span className="te-sr-only">{t.loading}</span> : null}
    </figure>
  );
}
