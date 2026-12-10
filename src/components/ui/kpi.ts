import type { IconName } from "./icons";

/*
 * KPI toifa → tier xaritasi (DESIGN §5 — YAGONA MANBA). Chegaralar (86/71/56, 85/70/50) bu yerda YO'Q:
 * ular model versiyasidan keladi; UI faqat `category_code` → rang/ikon/matnni biladi.
 */

export type KpiTier = "top" | "good" | "mid" | "low" | "none";

export type KpiCategoryCode =
  | "excellent"
  | "good"
  | "satisfactory"
  | "unsatisfactory"
  | "high"
  | "effective"
  | "not_evaluated";

export type KpiCategoryDef = { tier: KpiTier; label: string; icon: IconName };

export const KPI_CATEGORY: Record<KpiCategoryCode, KpiCategoryDef> = {
  excellent: { tier: "top", label: "A'lo", icon: "trophy" },
  high: { tier: "top", label: "Yuqori", icon: "trophy" },
  good: { tier: "good", label: "Yaxshi", icon: "trendUp" },
  effective: { tier: "good", label: "Samarali", icon: "trendUp" },
  satisfactory: { tier: "mid", label: "Qoniqarli", icon: "minus" },
  unsatisfactory: { tier: "low", label: "Qoniqarsiz", icon: "alert" },
  not_evaluated: { tier: "none", label: "Baholanmagan", icon: "circleDashed" },
};

/** Noma'lum kod → `none` (xom kod yorliq sifatida). */
export function kpiCategory(code: string | null | undefined): KpiCategoryDef {
  if (code && Object.prototype.hasOwnProperty.call(KPI_CATEGORY, code)) return KPI_CATEGORY[code as KpiCategoryCode];
  return { tier: "none", label: code || KPI_CATEGORY.not_evaluated.label, icon: "circleDashed" };
}

/** Tier → CSS o'zgaruvchilar (SVG `stroke`/`fill` uchun; Tailwind klasslari: `bg-kpi-<tier>` va h.k.). */
export const KPI_TIER_VAR: Record<KpiTier, { solid: string; soft: string; fg: string }> = {
  top: { solid: "var(--te-kpi-top)", soft: "var(--te-kpi-top-soft)", fg: "var(--te-kpi-top-fg)" },
  good: { solid: "var(--te-kpi-good)", soft: "var(--te-kpi-good-soft)", fg: "var(--te-kpi-good-fg)" },
  mid: { solid: "var(--te-kpi-mid)", soft: "var(--te-kpi-mid-soft)", fg: "var(--te-kpi-mid-fg)" },
  low: { solid: "var(--te-kpi-low)", soft: "var(--te-kpi-low-soft)", fg: "var(--te-kpi-low-fg)" },
  none: { solid: "var(--te-kpi-none)", soft: "var(--te-kpi-none-soft)", fg: "var(--te-kpi-none-fg)" },
};
