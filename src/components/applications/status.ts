import type { Tone } from "@/components/ui";
import type { AppStatus } from "@/server/applications";

/** Ariza holati yorliqlari (server va client komponentlar uchun umumiy, P6 §3). */
export const STATUS_LABEL: Record<AppStatus, { label: string; tone: Tone }> = {
  draft: { label: "Qoralama", tone: "neutral" },
  submitted: { label: "Yuborildi", tone: "info" },
  in_review: { label: "Baholanmoqda", tone: "warning" },
  approved: { label: "Tasdiqlandi", tone: "success" },
  rejected: { label: "Rad etildi", tone: "danger" },
  other: { label: "Noma'lum holat", tone: "neutral" },
};
