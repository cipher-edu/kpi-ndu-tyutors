import type { FeatureFlagKey, IntegrationKey, RoleCode } from "./types";

/** Rol nomlari (ARCHITECTURE §5.1). `rbac.ts` client bundle'ga tortilmasligi uchun lokal (matnlar bir xil). */
export const ROLE_LABEL: Record<RoleCode, string> = {
  superadmin: "Superadmin",
  admin: "Administrator",
  leadership: "Rahbariyat",
  commission: "Komissiya a'zosi",
  commission_chair: "Komissiya raisi",
  prevention_inspector: "Profilaktika inspektori",
  dean: "Dekan",
  tutor: "Tyutor",
};

/** Rol berishda asos hujjati majburiy (UX §4.11.5). */
export const ROLES_REQUIRING_BASIS: readonly RoleCode[] = ["commission", "commission_chair"];

export const INTEGRATION_LABEL: Record<IntegrationKey, string> = {
  hemis_oauth_employee: "HEMIS OAuth — xodim portali",
  hemis_oauth_student: "HEMIS OAuth — talaba portali",
  hemis_api: "HEMIS Backend API token",
  telegram: "Telegram bot",
  smtp: "SMTP (e-pochta)",
  ai: "AI xulosa provayderi",
  yandex_maps: "Yandex xarita (JS API)",
  yandex_geocoder: "Yandex Geocoder (akt manzili)",
};

export type FlagMeta = { label: string; description: string; danger?: string };

/** UX §4.11.1 guruhlari va o'zbekcha nomlari. */
export const FLAG_GROUPS: { id: string; title: string; flags: FeatureFlagKey[] }[] = [
  { id: "export", title: "Eksport", flags: ["export.excel", "export.pdf"] },
  { id: "kpi", title: "KPI", flags: ["kpi.dean_precheck", "kpi.allow_return", "kpi.tutor_upload", "kpi.tutor_edit", "kpi.tutor_delete", "rating.visible_to_tutors", "jobs.nightly_recalc"] },
  { id: "integration", title: "Integratsiya", flags: ["integration.hemis", "visits.push_to_hemis"] },
  { id: "analytics", title: "Tahlil", flags: ["ai.summary", "anomaly.check"] },
  { id: "surveys", title: "So'rovnoma", flags: ["surveys.enabled", "surveys.student_oauth"] },
  { id: "notify", title: "Bildirishnoma", flags: ["notify.email", "notify.telegram"] },
  { id: "contest", title: "Tanlov", flags: ["contest.enabled"] },
];

export const FLAG_META: Record<FeatureFlagKey, FlagMeta> = {
  "export.excel": { label: "Excel eksport", description: "Ro'yxat va hisobotlarni .xlsx ko'rinishida yuklab olish." },
  "export.pdf": { label: "PDF eksport", description: "KPI bayonnomasi va tahlil panelini PDF qilib yuklab olish." },
  "kpi.dean_precheck": { label: "Dekan dastlabki tekshiruvi", description: "Dalillar komissiyadan oldin dekan navbatidan o'tadi." },
  "kpi.allow_return": { label: "Dalilni qaytarish", description: "Baholovchi dalilni tuzatish uchun tyutorga qaytara oladi." },
  "kpi.tutor_upload": { label: "Tyutor dalil yuklaydi", description: "Ochiq davrda tyutor o'z dalillarini yuklay oladi." },
  "kpi.tutor_edit": { label: "Tyutor dalilni tahrirlaydi", description: "Qoralama va qaytarilgan dalillarni tahrirlash." },
  "kpi.tutor_delete": { label: "Tyutor dalilni o'chiradi", description: "Faqat qoralama holatidagi dalillar." },
  "rating.visible_to_tutors": { label: "Reyting tyutorlarga ochiq", description: "Tyutorlar umumiy reytingni ko'radi (aks holda faqat o'z o'rni)." },
  "jobs.nightly_recalc": { label: "Tungi qayta hisob", description: "Har kecha ochiq davr natijalarini qayta hisoblash." },
  "integration.hemis": {
    label: "HEMIS integratsiyasi",
    description: "Barcha HEMIS chaqiruvlari (sinxronlash, tyutor API). O'chirilsa ma'lumot yangilanmaydi.",
    danger: "HEMIS bilan barcha sinxronlash to'xtaydi; topbardagi \"ma'lumot yangilangan\" vaqti eskiradi. Kirish (OAuth) ishlashda davom etadi.",
  },
  "visits.push_to_hemis": { label: "Tashriflarni HEMIS'ga yuborish", description: "ERP'da kiritilgan tashriflar navbat orqali HEMIS'ga yoziladi." },
  "ai.summary": { label: "AI xulosa", description: "Monitoring sahifasida AI tomonidan tayyorlangan qisqa xulosa." },
  "anomaly.check": { label: "Anomaliya tekshiruvi", description: "Sinxrondan keyin ma'lumot sifati qoidalari ishga tushadi." },
  "surveys.enabled": { label: "So'rovnomalar", description: "Talabalar so'rovnomasi (anonim havola / QR)." },
  "surveys.student_oauth": { label: "Talaba OAuth orqali so'rovnoma", description: "Talaba portali orqali kirib so'rovnoma to'ldirish." },
  "notify.email": { label: "E-pochta xabarlari", description: "Bildirishnomalar SMTP orqali ham yuboriladi." },
  "notify.telegram": { label: "Telegram xabarlari", description: "Bildirishnomalar va 429 ogohlantirishlari Telegram bot orqali." },
  "contest.enabled": { label: "\"Eng yaxshi tyutor\" tanlovi", description: "Tanlov bo'limi va ariza topshirish." },
};
