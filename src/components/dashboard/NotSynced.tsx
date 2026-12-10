import { ButtonLink, EmptyState } from "@/components/ui";
import type { ReasonCode } from "@/server/monitoring";

/*
 * "Sinxronlanmagan: <sabab>" holati (D-62d, SOURCE-MAP §7). Manba yo'q joyda soxta 0 EMAS — sabab ko'rsatiladi.
 * Sabab kodlari B3 `reasons.ts` dan (`{ value: null, reason }`).
 */

export const REASON_TEXT: Record<ReasonCode, string> = {
  not_synced: "HEMIS'dan bu ma'lumot hali yuklanmagan",
  no_tutor_links: "tyutor ↔ talaba biriktirishlari yo'q (tyutor HEMIS orqali kirganda yuklanadi)",
  tutor_api_not_connected: "HEMIS tyutor kabineti birorta tyutorda ulanmagan",
  partial_tutor_api: "HEMIS tyutor kabineti faqat ayrim tyutorlarda ulangan",
  hemis_field_absent: "HEMIS bu maydonni bermaydi",
  stale: "oxirgi sinxron eskirgan",
  module_not_configured: "KPI moduli hali sozlanmagan",
  not_computed: "ko'rsatkich hali hisoblanmagan",
  no_erp_account: "tyutor ERP'ga hali kirmagan",
  mapping_missing: "klassifikator moslamasi (mapping) sozlanmagan",
  semester_not_closed: "semestr hali yopilmagan (HEMIS'da yakuniy natija yo'q)",
};

export const reasonText = (r: ReasonCode | null | undefined): string => (r ? (REASON_TEXT[r] ?? r) : "");

/** Blok/sahifa darajasidagi bo'sh holat: "Sinxronlanmagan: <sabab>" + `/settings/sync` havolasi (faqat `sync.run` egasiga). */
export function NotSynced({ reason, title, canSync = false, compact = true }: { reason: ReasonCode; title?: string; canSync?: boolean; compact?: boolean }) {
  const computed = reason === "not_computed" || reason === "module_not_configured";
  return (
    <EmptyState
      icon="refresh"
      compact={compact}
      title={title ?? `${computed ? "Hisoblanmagan" : "Sinxronlanmagan"}: ${reasonText(reason)}`}
      description={canSync ? undefined : "Administrator HEMIS sinxronini sozlashi kerak."}
      action={
        canSync ? (
          <ButtonLink href="/settings/sync" size="sm" variant="secondary">
            Sinxronlash holati
          </ButtonLink>
        ) : undefined
      }
    />
  );
}

/** Katak/karta ichidagi "—" + sabab (tooltip va ekran o'quvchi matni). */
export function Dash({ reason }: { reason?: ReasonCode | null }) {
  const t = reason ? `Sinxronlanmagan: ${reasonText(reason)}` : "Ma'lumot yo'q";
  return (
    <span className="text-subtle" title={t}>
      —<span className="sr-only"> ({t})</span>
    </span>
  );
}
