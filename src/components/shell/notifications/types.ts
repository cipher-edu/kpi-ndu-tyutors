import type { IconName } from "@/components/ui/icons";
import type { Tone } from "@/components/ui/status";

/*
 * Bildirishnoma shartnomasi — ARCHITECTURE §6 (62: `notifications` user_id, kind, title, body, link, read_at) va §9.2
 * (`GET /api/v1/notifications` → `{data: NotificationDto[], meta: {page,size,total, unread}}`, `POST /notifications/read`).
 * Ma'lumot — B3 `server/notify` (real hodisalar, D-62d); `NotificationDto` B3 tipi bilan bir xil shakl.
 */

export const NOTIFICATION_KINDS = ["sla", "returned", "review", "result", "period", "sync_error", "anomaly", "report", "role", "system", "attendance", "visit", "digest", "monitoring"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export type NotificationDto = {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string | null;
  /** Ichki nisbiy yo'l (`/kpi/review?sla=overdue`) */
  link: string | null;
  readAt: string | null;
  createdAt: string;
};

export type NotificationList = {
  items: NotificationDto[];
  total: number;
  unread: number;
  page: number;
  size: number;
  /** O'qilgan belgisi saqlanadimi (B3 `notifications` jadvali hali yo'q → false: hammasi faol hodisa, "o'qilgan qilish" yo'q) */
  readTracking: boolean;
};

/** UX §4.1.4 filtr guruhlari: SLA, qaytarilgan dalil, natija, sinxron xatosi, anomaliya, tizim. */
export const NOTIFICATION_FILTERS: { value: string; label: string; kinds: NotificationKind[] }[] = [
  { value: "sla", label: "SLA", kinds: ["sla", "review"] },
  { value: "returned", label: "Qaytarilgan dalil", kinds: ["returned"] },
  { value: "result", label: "Natija", kinds: ["result", "period"] },
  { value: "sync", label: "Sinxron xatosi", kinds: ["sync_error"] },
  { value: "anomaly", label: "Anomaliya", kinds: ["anomaly"] },
  { value: "visit", label: "Tashrif va davomat", kinds: ["visit", "attendance"] },
  { value: "digest", label: "Xulosa", kinds: ["digest"] },
  { value: "monitoring", label: "Monitoring", kinds: ["monitoring"] },
  { value: "system", label: "Tizim", kinds: ["system", "role", "report"] },
];

export const KIND_META: Record<NotificationKind, { icon: IconName; tone: Tone; label: string }> = {
  sla: { icon: "clipboardCheck", tone: "warning", label: "SLA" },
  review: { icon: "inbox", tone: "info", label: "Navbat" },
  returned: { icon: "refresh", tone: "warning", label: "Qaytarilgan dalil" },
  result: { icon: "trophy", tone: "success", label: "Natija" },
  period: { icon: "calendar", tone: "primary", label: "Davr" },
  sync_error: { icon: "alert", tone: "danger", label: "Sinxron xatosi" },
  anomaly: { icon: "shield", tone: "danger", label: "Anomaliya" },
  report: { icon: "fileText", tone: "neutral", label: "Hisobot" },
  role: { icon: "userCheck", tone: "success", label: "Rol" },
  system: { icon: "info", tone: "neutral", label: "Tizim" },
  attendance: { icon: "calendar", tone: "warning", label: "Davomat" },
  visit: { icon: "mapPin", tone: "info", label: "Tashrif" },
  digest: { icon: "barChart", tone: "primary", label: "Xulosa" },
  monitoring: { icon: "activity", tone: "danger", label: "Monitoring" },
};

export function kindsForFilter(filter: string | undefined): NotificationKind[] | null {
  return NOTIFICATION_FILTERS.find((f) => f.value === filter)?.kinds ?? null;
}
