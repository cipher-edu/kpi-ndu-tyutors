import { cn } from "./cn";
import { formatScore } from "./format";
import { Icon } from "./icons";
import { KPI_CATEGORY, KPI_TIER_VAR, kpiCategory } from "./kpi";

/*
 * KpiRing (DESIGN §7.3). Sof SVG, Server Component.
 * Trek `--te-kpi-track`, yoy — tier solid rangi, uchi yumaloq, 12 soatdan soat yo'nalishida.
 * Markazda ball (2 xona) va toifa nomi; `forced` → yoy `kpi-low` + lock (ball o'zgarmaydi, DESIGN §5).
 */

export type KpiRingProps = {
  value: number | null | undefined;
  max?: number;
  /** `category_code` (excellent|good|…|not_evaluated) */
  category?: string | null;
  forced?: boolean;
  size?: "sm" | "md" | "lg";
  thickness?: number;
  /** Markazdagi toifa yorlig'ini almashtirish */
  label?: React.ReactNode;
  /** Ostidagi kichik matn ("#3 reyting") */
  sublabel?: React.ReactNode;
  className?: string;
};

const DIM = { sm: 56, md: 96, lg: 140 } as const;
const VALUE_CLS = { sm: "text-sm", md: "text-xl", lg: "text-4xl" } as const;

export function KpiRing({ value, max = 100, category, forced, size = "md", thickness, label, sublabel, className }: KpiRingProps) {
  const d = DIM[size];
  const t = thickness ?? Math.max(5, Math.round(d * 0.1));
  const r = (d - t) / 2;
  const c = 2 * Math.PI * r;
  const has = value != null && !Number.isNaN(value) && max > 0;
  const frac = has ? Math.min(1, Math.max(0, value / max)) : 0;
  const cat = kpiCategory(category ?? (has ? null : "not_evaluated"));
  const tier = forced ? "low" : cat.tier;
  const colors = KPI_TIER_VAR[tier];
  const catLabel = label ?? (forced ? KPI_CATEGORY.unsatisfactory.label : cat.label);
  const scoreText = formatScore(has ? value : null);
  const aria = `KPI ${scoreText} / ${max}${category || forced ? `, ${typeof catLabel === "string" ? catLabel : cat.label}` : ""}${forced ? " (chegaraviy talab buzildi)" : ""}`;

  return (
    <div className={cn("inline-flex flex-col items-center gap-1", className)}>
      <div
        role="meter"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={has ? value : undefined}
        aria-valuetext={aria}
        aria-label="KPI ball"
        className="relative"
        style={{ width: d, height: d }}
      >
        <svg width={d} height={d} viewBox={`0 0 ${d} ${d}`} aria-hidden className="-rotate-90">
          <circle cx={d / 2} cy={d / 2} r={r} fill="none" stroke="var(--te-kpi-track)" strokeWidth={t} />
          {frac > 0 ? (
            <circle
              cx={d / 2}
              cy={d / 2}
              r={r}
              fill="none"
              stroke={colors.solid}
              strokeWidth={t}
              strokeLinecap="round"
              strokeDasharray={`${frac * c} ${c}`}
            />
          ) : null}
        </svg>
        <div aria-hidden className="absolute inset-0 flex flex-col items-center justify-center text-center leading-tight">
          <span className={cn("te-num font-semibold text-fg", VALUE_CLS[size])}>{scoreText}</span>
          {size !== "sm" ? (
            <span className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium" style={{ color: colors.fg }}>
              {forced ? <Icon name="lock" size={11} /> : null}
              {catLabel}
            </span>
          ) : null}
        </div>
      </div>
      {sublabel ? <span className="text-xs text-muted">{sublabel}</span> : null}
    </div>
  );
}
