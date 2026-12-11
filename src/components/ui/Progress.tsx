import { cn } from "./cn";
import { formatNumber } from "./format";
import type { Tone } from "./status";
import { ZONE_VAR, zoneOf, type Zone, type ZoneThresholds } from "./zone";

/*
 * Progress (DESIGN §7.2; UX "ProgressBar" → `Progress`, D-47). Server Component (hook'siz).
 * - `role="progressbar"` (jarayon) yoki `kind="meter"` (o'lchov: "91 / norma 150", mezon balli).
 * - Rang: `zone` (yoki `thresholds` → zoneOf) ustun; aks holda `tone`; standart — primary.
 * - Qiymat `max` dan oshsa chiziq 100% da to'xtaydi, matn haqiqiy qiymatni ko'rsatadi.
 */

export type ProgressProps = {
  value: number | null | undefined;
  max?: number;
  tone?: Tone;
  zone?: Zone;
  thresholds?: ZoneThresholds;
  size?: "xs" | "sm" | "md";
  /** Ko'rinadigan yorliq (chapda). Bo'lmasa `aria-label` majburiy. */
  label?: React.ReactNode;
  "aria-label"?: string;
  /** O'ngda qiymat: `valueText` yoki "value / max" */
  showValue?: boolean;
  /** Screen reader va ko'rinadigan qiymat matni (masalan "10,5 / 12 ball") */
  valueText?: string;
  kind?: "progressbar" | "meter";
  className?: string;
};

const toneVar: Record<Tone, string> = {
  neutral: "var(--te-zone-none)",
  primary: "var(--te-primary)",
  accent: "var(--te-accent)",
  success: "var(--te-success)",
  warning: "var(--te-warning)",
  danger: "var(--te-danger)",
  info: "var(--te-info)",
  violet: "var(--te-violet)",
};

const heightCls = { xs: "h-1", sm: "h-1.5", md: "h-2" } as const;

export function Progress({
  value,
  max = 100,
  tone,
  zone,
  thresholds,
  size = "sm",
  label,
  showValue,
  valueText,
  kind = "progressbar",
  className,
  ...rest
}: ProgressProps) {
  const has = value != null && !Number.isNaN(value) && max > 0;
  const pct = has ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const z = zone ?? (thresholds ? zoneOf(has ? pct : null, thresholds) : undefined);
  const color = z ? ZONE_VAR[z] : toneVar[tone ?? "primary"];
  const text = valueText ?? (has ? `${formatNumber(value)} / ${formatNumber(max)}` : "—");

  return (
    <div className={cn("min-w-0", className)}>
      {label || showValue ? (
        <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
          {label ? <span className="min-w-0 truncate text-muted" title={typeof label === "string" ? label : undefined}>{label}</span> : <span />}
          {showValue ? <span className="te-num shrink-0 font-medium text-fg">{text}</span> : null}
        </div>
      ) : null}
      <div
        role={kind}
        aria-label={typeof label === "string" ? label : rest["aria-label"]}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={has ? value : undefined}
        aria-valuetext={text}
        className={cn("w-full overflow-hidden rounded-full bg-sunken", heightCls[size])}
      >
        <div className="h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  );
}
