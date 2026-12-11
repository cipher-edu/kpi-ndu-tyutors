import Link from "next/link";
import { Card, cn, formatNumber, formatPercent } from "@/components/ui";

/*
 * VAQTINCHALIK grafiklar (F2): F1 `ChartCard/Donut/BarChart/Progress` (DESIGN §7.4, UI kit 2-qism) chiqquncha.
 * Har biri matnli qiymatlar bilan (legend = jadval) — grafik o'zi a11y muqobili. Ranglar faqat tokenlar (§6.1, §3).
 * Almashtirish — board F2 "Ochiq" 1-band.
 */

export type ChartDatum = { key: string; label: string; value: number; href?: string; zone?: "good" | "warn" | "bad" };

const SLOT = ["bg-chart-1", "bg-chart-2", "bg-chart-3", "bg-chart-4", "bg-chart-5", "bg-chart-6"] as const;
const ZONE_BG = { good: "bg-zone-good", warn: "bg-zone-warn", bad: "bg-zone-bad" } as const;
const ZONE_SR = { good: "yaxshi", warn: "o'rta", bad: "yomon" } as const;

const colorOf = (d: ChartDatum, i: number) => (d.zone ? ZONE_BG[d.zone] : (SLOT[i] ?? "bg-chart-other"));

export function ChartPanel({ title, source, children, className, footer, actions }: { title: string; source?: string; children: React.ReactNode; className?: string; footer?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <Card
      title={title}
      headingLevel={3}
      className={className}
      actions={actions}
      footer={source || footer ? <div className="flex flex-col gap-1">{footer}{source ? <p className="text-2xs text-subtle">Manba: {source}</p> : null}</div> : undefined}
    >
      {children}
    </Card>
  );
}

function LegendLabel({ d }: { d: ChartDatum }) {
  return d.href ? (
    <Link href={d.href} className="truncate text-fg underline-offset-2 hover:underline focus-visible:underline" title={d.label}>
      {d.label}
    </Link>
  ) : (
    <span className="truncate text-fg" title={d.label}>{d.label}</span>
  );
}

/** Ulushlar (donut o'rnini bosuvchi): 100% stacked chiziq + legend (nom · son · %). */
export function ShareBar({ data, label }: { data: ChartDatum[]; label: string }) {
  const total = data.reduce((a, d) => a + d.value, 0);
  if (total === 0) return <p className="text-sm text-muted">Ma&apos;lumot yo&apos;q</p>;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`${label}: ${data.map((d) => `${d.label} ${formatPercent((d.value / total) * 100)}`).join(", ")}`}>
        {data.map((d, i) =>
          d.value > 0 ? <span key={d.key} className={cn("h-full first:rounded-l-full last:rounded-r-full", colorOf(d, i))} style={{ width: `${(d.value / total) * 100}%` }} /> : null,
        )}
      </div>
      <ul className="flex flex-col gap-1.5 text-sm">
        {data.map((d, i) => (
          <li key={d.key} className="flex items-center gap-2">
            <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", colorOf(d, i))} />
            <LegendLabel d={d} />
            <span className="te-num ml-auto font-medium text-fg">{formatNumber(d.value)}</span>
            <span className="te-num w-14 text-right text-muted">{formatPercent((d.value / total) * 100)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Gorizontal bar ro'yxati (uzun kategoriya nomlari uchun, DESIGN §7.4 `orientation=horizontal`). */
export function BarList({ data, max, unit, reference }: { data: ChartDatum[]; max?: number; unit?: string; reference?: { value: number; label: string } }) {
  const top = Math.max(max ?? 0, reference?.value ?? 0, ...data.map((d) => d.value), 1);
  if (data.length === 0) return <p className="text-sm text-muted">Ma&apos;lumot yo&apos;q</p>;
  return (
    <ul className="flex flex-col gap-2.5">
      {data.map((d) => (
        <li key={d.key} className="grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-3 text-sm">
          <LegendLabel d={d} />
          <span className="relative h-2.5 rounded-full bg-sunken">
            <span className={cn("absolute inset-y-0 left-0 rounded-full", d.zone ? ZONE_BG[d.zone] : "bg-chart-1")} style={{ width: `${(d.value / top) * 100}%` }} />
            {reference ? <span aria-hidden className="absolute -inset-y-1 w-px bg-fg/60" style={{ left: `${(reference.value / top) * 100}%` }} title={reference.label} /> : null}
          </span>
          <span className="te-num min-w-12 text-right font-medium text-fg">
            {formatNumber(d.value)}
            {unit ? <span className="ml-0.5 text-muted">{unit}</span> : null}
            {d.zone ? <span className="sr-only"> ({ZONE_SR[d.zone]})</span> : null}
          </span>
        </li>
      ))}
      {reference ? <li className="text-2xs text-subtle">Vertikal chiziq — {reference.label}</li> : null}
    </ul>
  );
}

/** Qiymat + zone nuqtasi (DESIGN §3 `ZoneValue` o'rnida). */
export function ZoneValue({ value, zone, children }: { value?: number | null; zone: "good" | "warn" | "bad" | "none"; children?: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", zone === "none" ? "bg-zone-none" : ZONE_BG[zone])} />
      <span className="te-num">{children ?? formatNumber(value)}</span>
      {zone !== "none" ? <span className="sr-only">({ZONE_SR[zone]})</span> : null}
    </span>
  );
}

/** Ingichka progress (`Progress` o'rnida): `role="meter"`. */
export function Meter({ value, max = 100, zone, label }: { value: number; max?: number; zone?: "good" | "warn" | "bad"; label: string }) {
  const pct = Math.max(0, Math.min(100, (value / (max || 1)) * 100));
  return (
    <span role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} className="block h-1.5 w-full overflow-hidden rounded-full bg-sunken">
      <span className={cn("block h-full rounded-full", zone ? ZONE_BG[zone] : "bg-primary")} style={{ width: `${pct}%` }} />
    </span>
  );
}
