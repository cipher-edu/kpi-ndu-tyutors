/** Tashrif turi yorliqlari — server va client komponentlar uchun umumiy (client modul eksporti serverda proxy bo'ladi). */
export const KIND_LABEL: Record<string, string> = { home: "Uyiga", dorm: "TTJ (yotoqxona)", rent: "Ijara", online: "Onlayn", other: "Boshqa" };

/** D-118: joylashuv "shubhali" signallari (soxta GPS'ni brauzer to'liq aniqlay olmaydi — faqat statistik belgilar, rad emas). */
export const GEO_FLAG_LABEL: Record<string, string> = {
  accuracy_tiny: "Aniqlik g'ayritabiiy kichik (< 3 m) — soxta GPS ilovalari belgisi bo'lishi mumkin",
  coords_round: "Koordinata yaxlit (≤ 4 kasr xona) — qo'lda terilgan qiymatga o'xshaydi",
  coords_repeat: "Aynan shu koordinata tyutorning boshqa tashrifida ham bor",
  geo_late: "GPS vaqti tashrif vaqtidan 2 soatdan ko'p farq qiladi",
};

/** D-120: tashrif tasdiqlash holati. */
export const REVIEW_STATUS_LABEL: Record<string, string> = { pending: "Ko'rib chiqish kerak", approved: "Qabul qilingan", rejected: "Rad etilgan" };
export const REVIEW_STATUS_TONE: Record<string, "warning" | "success" | "danger"> = { pending: "warning", approved: "success", rejected: "danger" };
export { REVIEW_FLAG_LABEL } from "@/server/visits/norms-calc";
