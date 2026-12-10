import { colorFor, niceTicks } from "./chart";
import { cn } from "./cn";
import { formatNumber } from "./format";
import { Legend } from "./Legend";
import { ZONE_VAR, zoneOf, type ZoneThresholds } from "./zone";

/*
 * BarChart (DESIGN §6.4, §7.4) — paketsiz, Server Component (`onBarClick` faqat client otadan).
 *  - `vertical`: SVG (viewBox kategoriya soniga qarab; kenglik 100%), grid faqat gorizontal, bar ≤ 60% kenglik, uchi 4px yumaloq.
 *  - `horizontal`: CSS grid — uzun o'zbekcha nomlar o'raladi va matn aniq qoladi (DESIGN: "uzun nomlar → horizontal").
 *  - `zone` (chegaralar) berilsa — kategorik rang emas, zone rangi (bitta seriya). `referenceLine` — "Norma 150".
 *  - `stacked` — seriyalar ustma-ust, segmentlar orasi 2px. Ikki Y o'q yo'q.
 * A11y: `role="img"` + xulosa; har bar `<title>`; to'liq qiymatlar — `ChartCard` "Jadval" ko'rinishida.
 */

export type BarDatum = { key: string; label: string; values: Record<string, number | null | undefined> };
export type BarSeries = { key: string; label: string; color?: string };

export type BarChartProps = {
  data: BarDatum[];
  series: BarSeries[];
  orientation?: "vertical" | "horizontal";
  stacked?: boolean;
  zone?: ZoneThresholds;
  /** Zone foizdan hisoblansa (masalan qamrov %) — qiymat o'zi; aks holda `zoneValue` */
  valueFormat?: (v: number) => string;
  referenceLine?: { value: number; label: string };
  /** Y o'q maksimumi (masalan 100%) */
  max?: number;
  maxBars?: number;
  /** Bar ustida/yonida qiymat (standart: bitta seriya va ≤ 12 bar) */
  showValues?: boolean;
  colorKeys?: readonly string[];
  label: string;
  height?: number;
  onBarClick?: (key: string) => void;
  className?: string;
};

const total = (d: BarDatum, series: BarSeries[]) => series.reduce((s, x) => s + (d.values[x.key] ?? 0), 0);

export function BarChart(props: BarChartProps) {
  const { series, orientation = "vertical", stacked, zone, referenceLine, maxBars, label, colorKeys, className } = props;
  const fmt = props.valueFormat ?? ((v: number) => formatNumber(v));
  const data = maxBars ? props.data.slice(0, maxBars) : props.data;
  const sKeys = series.map((s) => s.key);
  const colorOf = (s: BarSeries) => s.color ?? colorFor(s.key, sKeys, colorKeys);
  const barColor = (s: BarSeries, v: number) => (zone ? ZONE_VAR[zoneOf(v, zone)] : colorOf(s));
  const peak = Math.max(
    0,
    referenceLine?.value ?? 0,
    ...data.map((d) => (stacked ? total(d, series) : Math.max(0, ...series.map((s) => d.values[s.key] ?? 0)))),
  );
  const ticks = niceTicks(props.max ?? peak);
  const top = props.max ?? ticks[ticks.length - 1];
  const showValues = props.showValues ?? (series.length === 1 && data.length <= 12);
  const summary = `${label}: ${data
    .map((d) => `${d.label} ${series.map((s) => `${series.length > 1 ? `${s.label} ` : ""}${fmt(d.values[s.key] ?? 0)}`).join(", ")}`)
    .join("; ")}`;
  const legend =
    series.length > 1 && !zone ? <Legend className="mt-3" items={series.map((s) => ({ key: s.key, label: s.label, color: colorOf(s) }))} /> : null;

  if (orientation === "horizontal") {
    return (
      <div className={className}>
        <div role="img" aria-label={summary} className="flex flex-col gap-2">
          {data.map((d) => {
            const sum = total(d, series);
            return (
              <div key={d.key} className="grid grid-cols-[minmax(6rem,34%)_1fr_auto] items-center gap-3 text-xs">
                <span className="min-w-0 text-muted [overflow-wrap:anywhere]">{d.label}</span>
                <div className="relative flex h-3.5 items-center">
                  <div className={cn("flex h-full", stacked ? "gap-0.5" : "flex-col gap-0.5")} style={{ width: "100%" }}>
                    {series.map((s) => {
                      const v = d.values[s.key] ?? 0;
                      const w = top > 0 ? (v / top) * 100 : 0;
                      return (
                        <div
                          key={s.key}
                          title={`${d.label}${series.length > 1 ? ` · ${s.label}` : ""}: ${fmt(v)}`}
                          onClick={props.onBarClick ? () => props.onBarClick?.(d.key) : undefined}
                          className={cn("h-full min-h-1 rounded-r-[4px]", props.onBarClick && "cursor-pointer hover:opacity-80")}
                          style={{ width: `${w}%`, background: barColor(s, v) }}
                        />
                      );
                    })}
                  </div>
                  {referenceLine && top > 0 ? (
                    <span aria-hidden className="absolute inset-y-[-3px] w-px bg-fg/60" style={{ left: `${(referenceLine.value / top) * 100}%` }} />
                  ) : null}
                </div>
                <span className="te-num w-14 text-right font-medium text-fg">{showValues || stacked ? fmt(sum) : ""}</span>
              </div>
            );
          })}
        </div>
        {referenceLine ? <p className="mt-2 text-2xs text-subtle">┆ {referenceLine.label}</p> : null}
        {legend}
      </div>
    );
  }

  /* ── vertical (SVG) ── */
  const H = props.height ?? 220;
  const padL = 40;
  const padB = 28;
  const padT = 16;
  const band = 56;
  const W = padL + Math.max(1, data.length) * band;
  const plotH = H - padB - padT;
  const y = (v: number) => padT + plotH - (top > 0 ? (v / top) * plotH : 0);
  const groupW = band * 0.6;
  const barW = stacked || series.length === 1 ? groupW : (groupW - 2 * (series.length - 1)) / series.length;

  return (
    <div className={className}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={summary} className="block max-h-[320px] overflow-visible">
        {ticks.map((tk) => (
          <g key={tk}>
            <line x1={padL} x2={W} y1={y(tk)} y2={y(tk)} stroke="var(--te-chart-grid)" />
            <text x={padL - 6} y={y(tk)} dy="0.32em" textAnchor="end" className="fill-subtle text-2xs te-num">
              {fmt(tk)}
            </text>
          </g>
        ))}
        <line x1={padL} x2={W} y1={y(0)} y2={y(0)} stroke="var(--te-chart-axis)" />
        {data.map((d, i) => {
          const x0 = padL + i * band + (band - groupW) / 2;
          let acc = 0;
          return (
            <g key={d.key} className={props.onBarClick ? "cursor-pointer" : undefined} onClick={props.onBarClick ? () => props.onBarClick?.(d.key) : undefined}>
              {series.map((s, si) => {
                const v = d.values[s.key] ?? 0;
                const x = stacked ? x0 : x0 + si * (barW + 2);
                const base = stacked ? acc : 0;
                acc += stacked ? v : 0;
                const yTop = y(base + v);
                const h = Math.max(0, y(base) - yTop - (stacked && si > 0 ? 2 : 0));
                const isTop = !stacked || si === series.length - 1;
                return (
                  <rect key={s.key} x={x} y={yTop} width={barW} height={h} rx={isTop ? 4 : 0} fill={barColor(s, v)} className={props.onBarClick ? "hover:opacity-80" : undefined}>
                    <title>{`${d.label}${series.length > 1 ? ` · ${s.label}` : ""}: ${fmt(v)}`}</title>
                  </rect>
                );
              })}
              {showValues ? (
                <text x={x0 + groupW / 2} y={y(stacked ? total(d, series) : (d.values[series[0].key] ?? 0)) - 4} textAnchor="middle" className="fill-fg text-2xs font-medium te-num">
                  {fmt(stacked ? total(d, series) : (d.values[series[0].key] ?? 0))}
                </text>
              ) : null}
              <text x={padL + i * band + band / 2} y={H - 8} textAnchor="middle" className="fill-muted text-2xs">
                {d.label.length > 9 ? `${d.label.slice(0, 8)}…` : d.label}
                <title>{d.label}</title>
              </text>
            </g>
          );
        })}
        {referenceLine ? (
          <g aria-hidden>
            <line x1={padL} x2={W} y1={y(referenceLine.value)} y2={y(referenceLine.value)} stroke="var(--te-fg)" strokeDasharray="4 3" opacity={0.6} />
            <text x={W} y={y(referenceLine.value) - 4} textAnchor="end" className="fill-muted text-2xs">
              {referenceLine.label}
            </text>
          </g>
        ) : null}
      </svg>
      {legend}
    </div>
  );
}
