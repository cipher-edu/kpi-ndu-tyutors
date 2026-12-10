/**
 * B1 — standart feature flaglar (§14) va `app_settings` qiymatlari.
 * Seed faqat YO'Q kalitlarni qo'shadi (`ON CONFLICT DO NOTHING`) — admin o'zgartirgan qiymatlar qayta yozilmaydi.
 */
import type { FeatureFlagKey } from "../schema/settings";
import { DEFAULT_SYNC_SCHEDULE } from "../../server/sync/schedule";

export const FLAG_DEFAULTS: Record<FeatureFlagKey, { enabled: boolean; description: string }> = {
  "export.excel": { enabled: true, description: "Excel (CSV) eksport" },
  "export.pdf": { enabled: true, description: "PDF / bosma hisobot" },
  "integration.hemis": { enabled: true, description: "HEMIS sinxronlash (worker)" },
  "visits.push_to_hemis": { enabled: false, description: "ERP tashriflarini HEMIS'ga yuborish" },
  "kpi.dean_precheck": { enabled: false, description: "Dekanat oldindan tekshiruvi" },
  "kpi.allow_return": { enabled: true, description: "Dalilni qayta ishlashga qaytarish" },
  "kpi.tutor_upload": { enabled: true, description: "Tyutor dalil yuklaydi" },
  "kpi.tutor_edit": { enabled: true, description: "Tyutor dalilni tahrirlaydi (yuborilgunga qadar)" },
  "kpi.tutor_delete": { enabled: true, description: "Tyutor dalilni o'chiradi (yuborilgunga qadar)" },
  "rating.visible_to_tutors": { enabled: false, description: "Reyting tyutorlarga ko'rinadi" },
  "ai.summary": { enabled: false, description: "AI matnli xulosa (Q-14)" },
  "anomaly.check": { enabled: true, description: "Anomaliya tekshiruvi" },
  "jobs.nightly_recalc": { enabled: true, description: "Tungi KPI qayta hisob" },
  "surveys.enabled": { enabled: true, description: "Talabalar so'rovnomasi" },
  "surveys.student_oauth": { enabled: false, description: "So'rovnomaga talaba OAuth bilan kirish (Q-11)" },
  "notify.email": { enabled: false, description: "Email bildirishnomalar" },
  "notify.telegram": { enabled: false, description: "Telegram bildirishnomalar" },
  "contest.enabled": { enabled: false, description: "\"Eng yaxshi tyutor\" tanlovi" },
};

/** `app_settings` standartlari. Sirlar BU YERDA EMAS. `maintenance` shakli — B2 (`isMaintenance`), bu yerda seed qilinmaydi. */
export const SETTINGS_DEFAULTS: Record<string, unknown> = {
  "sync.schedule": DEFAULT_SYNC_SCHEDULE,
  /** Qo'shimcha tyutor lavozim kodlari (nomida "tyutor" bo'lmasa). */
  "sync.tutor_position_codes": [],
  /** B3 javobi (QUESTIONS, D1 savoli): hudud chegaralari, DESIGN.md §3. */
  "monitoring.zones": {
    coverage: { green: 80, yellow: 50 },
    attendance: { green: 85, yellow: 75 },
    gpa: { green: 3.5, yellow: 3.0 },
    contract: { green: 100, yellow: 50 },
    load: { min: 120, max: 150 },
  },
};
