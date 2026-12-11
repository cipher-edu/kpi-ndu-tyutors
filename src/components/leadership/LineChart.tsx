import { colorFor, formatNumber, Legend, niceTicks } from "@/components/ui";

/*
 * LineChart (D-122) — paketsiz SVG, `BarChart` (ui) uslubida: gorizontal grid, `--te-chart-*` ranglari, `role="img"` + xulosa,
 * har nuqtada `<title>`. `null` — nuqta yo'q (chiziq uziladi, soxta 0 chizilmaydi). Server Component.
 */

export type LineSeries = { key: string; label: string; unit?: string };
export type LinePoint = { key: string; label: string; values: Record<string, number | null> };

export function LineChart({ data, series, label, max, height = 220 }: { data: LinePoint[]; series: LineSeries[]; label: string; max?: number; height?: number }) {
  const keys = series.map((s) => s.key);
  const color = (k: string) => colorFor(k, keys);
  const all = data.flatMap((d) => series.map((s) => d.values[s.key])).filter((v): v is number => v !== null && Number.isFinite(v));
  const ticks = niceTicks(max ?? Math.max(1, ...all));
  const top = max ?? ticks[ticks.length - 1]!;
  const padL = 40;
  const padR = 16;
  const padT = 14;
  const padB = 30;
  const band = 120;
  const W = padL + padR + Math.max(1, data.length) * band;
  const plotH = height - padT - padB;
  const x = (i: number) => padL + i * band + band / 2;
  const y = (v: number) => padT + plotH - (top > 0 ? (Math.min(v, top) / top) * plotH : 0);
  const fmt = (v: number | null, unit = "") => (v === null ? "ma'lumot yo'q" : `${formatNumber(v, { maximumFractionDigits: 1 })}${unit}`);
  const summary = `${label}: ${data.map((d) => `${d.label} — ${series.map((s) => `${s.label} ${fmt(d.values[s.key] ?? null, s.unit)}`).join(", ")}`).join("; ")}`;

  /** Uzluksiz bo'laklar (null nuqtada uziladi). */
  const segments = (k: string) => {
    const out: { i: number; v: number }[][] = [];
    let cur: { i: number; v: number }[] = [];
    data.forEach((d, i) => {
      const v = d.values[k];
      if (v === null || v === undefined || !Number.isFinite(v)) {
        if (cur.length) out.push(cur);
        cur = [];
      } else cur.push({ i, v });
    });
    if (cur.length) out.push(cur);
    return out;
  };

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${height}`} width="100%" role="img" aria-label={summary} className="block max-h-[300px] overflow-visible">
        {ticks.map((tk) => (
          <g key={tk}>
            <line x1={padL} x2={W - padR} y1={y(tk)} y2={y(tk)} stroke="var(--te-chart-grid)" />
            <text x={padL - 6} y={y(tk)} dy="0.32em" textAnchor="end" className="fill-subtle text-2xs te-num">
              {formatNumber(tk)}
            </text>
          </g>
        ))}
        <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} stroke="var(--te-chart-axis)" />
        {series.map((s) =>
          segments(s.key).map((seg, si) => (
            <g key={`${s.key}-${si}`}>
              {seg.length > 1 ? (
                <polyline points={seg.map((p) => `${x(p.i)},${y(p.v)}`).join(" ")} fill="none" stroke={color(s.key)} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
              ) : null}
              {seg.map((p) => (
                <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r={4} fill="var(--te-surface, #fff)" stroke={color(s.key)} strokeWidth={2.5}>
                  <title>{`${data[p.i]!.label} · ${s.label}: ${fmt(p.v, s.unit)}`}</title>
                </circle>
              ))}
            </g>
          )),
        )}
        {data.map((d, i) => (
          <text key={d.key} x={x(i)} y={height - 10} textAnchor="middle" className="fill-muted text-2xs">
            {d.label.length > 18 ? `${d.label.slice(0, 17)}…` : d.label}
            <title>{d.label}</title>
          </text>
        ))}
      </svg>
      <Legend className="mt-3" items={series.map((s) => ({ key: s.key, label: s.label, color: color(s.key) }))} />
    </div>
  );
}
