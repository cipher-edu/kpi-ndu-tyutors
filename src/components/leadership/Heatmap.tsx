import Link from "next/link";
import { cn, formatNumber } from "@/components/ui";
import { HEAT_METRICS, type HeatMetricKey } from "@/server/leadership/calc";
import type { TutorRow } from "@/server/leadership/service";

/*
 * Tyutor × ko'rsatkich issiqlik xaritasi (D-122). Rang — diverging token shkalasi (`--te-div-*`, DESIGN §6), 5 pog'ona;
 * daraja mutlaq domen bo'yicha (`HEAT_METRICS`), qiymat har katakda matn bilan (rang yagona signal emas — WCAG 1.4.1).
 */

const BINS = [
  { bg: "var(--te-div-neg-2)", fg: "text-inverse", label: "Juda zaif" },
  { bg: "var(--te-div-neg-1)", fg: "text-fg", label: "Zaif" },
  { bg: "var(--te-div-mid)", fg: "text-fg", label: "O'rta" },
  { bg: "var(--te-div-pos-1)", fg: "text-fg", label: "Yaxshi" },
  { bg: "var(--te-div-pos-2)", fg: "text-inverse", label: "A'lo" },
] as const;

export const binOf = (level: number) => BINS[Math.min(4, Math.floor(level * 5))]!;

export function HeatLegend() {
  return (
    <div className="flex flex-wrap items-center gap-2 text-2xs text-muted" aria-hidden>
      <span>Zaif</span>
      {BINS.map((b) => (
        <span key={b.label} className="h-3 w-7 rounded-sm" style={{ background: b.bg }} title={b.label} />
      ))}
      <span>Yaxshi</span>
      <span className="ml-2 inline-flex items-center gap-1">
        <span className="h-3 w-7 rounded-sm border border-dashed border-line" /> ma&apos;lumot yo&apos;q
      </span>
    </div>
  );
}

const fmt = (v: number, digits: number) => formatNumber(v, { maximumFractionDigits: digits, minimumFractionDigits: digits === 2 ? 2 : 0 });

export function Heatmap({ rows, hidden = [] }: { rows: TutorRow[]; hidden?: HeatMetricKey[] }) {
  const metrics = HEAT_METRICS.filter((m) => !hidden.includes(m.key));
  return (
    <div className="overflow-x-auto rounded-card border border-line bg-surface">
      <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
        <caption className="sr-only">Tyutorlar bo&apos;yicha issiqlik xaritasi</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 border-b border-line bg-surface px-3 py-2 text-left text-xs font-medium text-muted">
              Tyutor
            </th>
            <th scope="col" className="border-b border-line px-2 py-2 text-right text-xs font-medium text-muted">
              Talabalar
            </th>
            {metrics.map((m) => (
              <th key={m.key} scope="col" className="border-b border-line px-2 py-2 text-center text-xs font-medium text-muted" title={`${m.label}. Shkala: ${m.higherIsBetter ? `${m.min} → ${m.max}` : `${m.max} → ${m.min}`}${m.unit}`}>
                {m.short}
                {m.unit ? <span className="text-subtle">, {m.unit}</span> : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row" className="sticky left-0 z-10 max-w-[260px] border-b border-line-subtle bg-surface px-3 py-1.5 text-left font-normal">
                <Link href={`/tutors/${r.id}`} className="block truncate font-medium text-fg hover:text-primary hover:underline" title={r.name}>
                  {r.name}
                </Link>
                <span className="block truncate text-2xs text-subtle" title={r.facultyName ?? undefined}>{r.facultyName ?? "Fakultet ko'rsatilmagan"}</span>
              </th>
              <td className="te-num border-b border-line-subtle px-2 py-1.5 text-right text-muted">{formatNumber(r.students)}</td>
              {metrics.map((m) => {
                const v = r.metrics[m.key];
                const lv = r.levels[m.key];
                if (v === null || lv === null)
                  return (
                    <td key={m.key} className="border-b border-line-subtle p-0.5">
                      <span className="flex h-8 items-center justify-center rounded-sm border border-dashed border-line text-2xs text-subtle" title={`${m.label}: ma'lumot yo'q`}>
                        —
                      </span>
                    </td>
                  );
                const b = binOf(lv);
                return (
                  <td key={m.key} className="border-b border-line-subtle p-0.5">
                    <span className={cn("te-num flex h-8 items-center justify-center rounded-sm text-xs font-medium", b.fg)} style={{ background: b.bg }} title={`${r.name} · ${m.label}: ${fmt(v, m.digits)}${m.unit} (${b.label})`}>
                      {fmt(v, m.digits)}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
