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

/**
 * Sabab bo'yicha keyingi qadam (I-QW12): faqat HEMIS ma'lumoti yo'q/eskirgan bo'lsa "Sinxronlash holati" tugmasi;
 * ERP ichida hisoblanadigan (KPI, risk) yoki tyutor kirishiga bog'liq sabablarda — sinxron emas, haqiqiy sabab.
 */
const HINT: Partial<Record<ReasonCode, string>> = {
  not_synced: "Ma'lumot navbatdagi tungi HEMIS sinxronidan keyin paydo bo'ladi.",
  stale: "Ma'lumot navbatdagi tungi HEMIS sinxronidan keyin yangilanadi.",
  module_not_configured: "KPI modeli va davri KPI bo'limida sozlanadi — HEMIS sinxroniga bog'liq emas.",
  not_computed: "Ko'rsatkich ERP ichida hisoblanadi (hisoblash ishga tushirilgach paydo bo'ladi) — HEMIS sinxroniga bog'liq emas.",
  tutor_api_not_connected: "Tyutor HEMIS login/paroli bilan ERP'ga kirganda yuklanadi.",
  partial_tutor_api: "Har bir tyutor HEMIS login/paroli bilan ERP'ga kirganda yuklanadi.",
  no_tutor_links: "Biriktirishlar tyutor HEMIS orqali ERP'ga kirganda yoki administrator biriktirganda paydo bo'ladi.",
  no_erp_account: "Tyutor ERP'ga birinchi marta kirgach paydo bo'ladi.",
  hemis_field_absent: "HEMIS API bu ma'lumotni bermaydi.",
  mapping_missing: "Administrator klassifikator moslamasini sozlashi kerak.",
  semester_not_closed: "Semestr yopilgach HEMIS'da paydo bo'ladi.",
};
const SYNC_REASONS: ReadonlySet<ReasonCode> = new Set<ReasonCode>(["not_synced", "stale"]);

/** Blok/sahifa darajasidagi bo'sh holat: "<holat>: <sabab>" + keyingi qadam; `/settings/sync` havolasi faqat sinxron sababida va `sync.run` egasiga. */
export function NotSynced({ reason, title, canSync = false, compact = true }: { reason: ReasonCode; title?: string; canSync?: boolean; compact?: boolean }) {
  const computed = reason === "not_computed" || reason === "module_not_configured";
  const showSync = canSync && SYNC_REASONS.has(reason);
  return (
    <EmptyState
      icon="refresh"
      compact={compact}
      title={title ?? `${computed ? "Hisoblanmagan" : "Sinxronlanmagan"}: ${reasonText(reason)}`}
      description={showSync ? undefined : HINT[reason]}
      action={
        showSync ? (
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
  const state = reason === "not_computed" || reason === "module_not_configured" ? "Hisoblanmagan" : reason === "hemis_field_absent" ? "Ma'lumot yo'q" : "Sinxronlanmagan";
  const t = reason ? `${state}: ${reasonText(reason)}` : "Ma'lumot yo'q";
  return (
    <span className="text-subtle" title={t}>
      —<span className="sr-only"> ({t})</span>
    </span>
  );
}
