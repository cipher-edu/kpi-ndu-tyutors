import type { KpiPeriodStatus } from "@/db/schema/kpi";
import type { Tone } from "@/components/ui";

/** Davr holati: yorliq, ton (Badge) va Gantt rangi (`--te-*` token). */
export const PERIOD_STATUS: Record<KpiPeriodStatus, { label: string; tone: Tone; bar: string }> = {
  draft: { label: "Qoralama", tone: "neutral", bar: "neutral-soft" },
  open: { label: "Ochiq", tone: "success", bar: "success-soft" },
  review: { label: "Ko'rib chiqish", tone: "warning", bar: "warning-soft" },
  closed: { label: "Yopilgan", tone: "info", bar: "info-soft" },
  archived: { label: "Arxiv", tone: "neutral", bar: "line" },
};

export const PERIOD_STEPS: KpiPeriodStatus[] = ["draft", "open", "review", "closed", "archived"];
