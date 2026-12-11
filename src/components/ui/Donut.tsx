import { collapseOther, colorFor, type ChartDatum } from "./chart";
import { cn } from "./cn";
import { formatNumber, formatPercent } from "./format";
import { Legend } from "./Legend";

/*
 * Donut (DESIGN §6.4, §7.4) — sof SVG, Server Component (`onSliceClick` faqat client otadan).
 * Qalinlik ~22% radius, segmentlar orasi 2px, markazda jami; `maxSlices` dan oshsa "Boshqa".
 * A11y: `role="img"` + aria-label (qisqa xulosa), har segmentda `<title>`, legendda qiymat + % matn sifatida.
 */

export type DonutProps = {
  data: ChartDatum[];
  /** Rang barqarorligi uchun to'liq kalitlar tartibi (filtrdan qat'i nazar) */
  colorKeys?: readonly string[];
  total?: number;
  centerLabel?: string;
  centerValue?: string;
  size?: 160 | 200;
  maxSlices?: number;
  legend?: "right" | "bottom" | false;
  /** Grafik nomi (screen reader) */
  label: string;
  otherLabel?: string;
  valueFormat?: (v: number) => string;
  onSliceClick?: (key: string) => void;
  className?: string;
};

export function Donut({
  data,
  colorKeys,
  total,
  centerLabel = "Jami",
  centerValue,
  size = 160,
  maxSlices = 6,
  legend = "right",
  label,
  otherLabel = "Boshqa",
  valueFormat = (v) => formatNumber(v),
  onSliceClick,
  className,
}: DonutProps) {
  const slices = collapseOther(data, maxSlices, otherLabel);
  const keys = data.map((d) => d.key);
  const sum = slices.reduce((s, d) => s + d.value, 0);
  const tot = total ?? sum;
  const th = Math.round(size * 0.1); // ~22% radius (r = size/2)
  const r = (size - th) / 2;
  const c = 2 * Math.PI * r;
  const gap = slices.length > 1 ? 2 : 0;
  const colored = slices.map((d) => ({ ...d, color: d.color ?? colorFor(d.key, keys, colorKeys) }));
  const share = (v: number) => (tot > 0 ? formatPercent((v / tot) * 100) : "—");
  const summary = `${label}: ${colored.map((d) => `${d.label} ${valueFormat(d.value)} (${share(d.value)})`).join(", ")}`;

  let offset = 0;
  return (
    <div className={cn("flex items-center gap-6", legend === "bottom" ? "flex-col" : "flex-col sm:flex-row", className)}>
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={summary} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--te-kpi-track)" strokeWidth={th} />
          {sum > 0
            ? colored.map((d) => {
                const len = (d.value / sum) * c;
                const seg = (
                  <circle
                    key={d.key}
                    cx={size / 2}
                    cy={size / 2}
                    r={r}
                    fill="none"
                    stroke={d.color}
                    strokeWidth={th}
                    strokeDasharray={`${Math.max(0, len - gap)} ${c}`}
                    strokeDashoffset={-offset}
                    className={onSliceClick ? "cursor-pointer hover:opacity-80" : undefined}
                    onClick={onSliceClick ? () => onSliceClick(d.key) : undefined}
                  >
                    <title>{`${d.label}: ${valueFormat(d.value)} (${share(d.value)})`}</title>
                  </circle>
                );
                offset += len;
                return seg;
              })
            : null}
        </svg>
        <div aria-hidden className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="te-num text-2xl font-semibold text-fg">{centerValue ?? valueFormat(tot)}</span>
          <span className="text-xs text-muted">{centerLabel}</span>
        </div>
      </div>
      {legend ? (
        <Legend
          direction="column"
          className="w-full min-w-0 sm:w-auto sm:flex-1"
          items={colored.map((d) => ({
            key: d.key,
            color: d.color,
            label: onSliceClick ? (
              <button type="button" className="max-w-full truncate text-left hover:text-fg hover:underline" title={d.label} onClick={() => onSliceClick(d.key)}>
                {d.label}
              </button>
            ) : (
              d.label
            ),
            value: valueFormat(d.value),
            share: share(d.value),
          }))}
        />
      ) : null}
    </div>
  );
}
