import type { Tone } from "@/components/ui";

export const SURVEY_STATUS: Record<"draft" | "open" | "closed", { t: string; tone: Tone }> = {
  draft: { t: "Qoralama", tone: "neutral" },
  open: { t: "Ochiq", tone: "success" },
  closed: { t: "Yopilgan", tone: "info" },
};
