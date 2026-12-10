/*
 * Kirish xabarlari (UX §4.1.1, ARCHITECTURE §4.6). HEMIS xom xabari hech qachon ko'rsatilmaydi — faqat shu matnlar.
 * Sof ma'lumot (server sahifa va client forma ikkalasi ishlatadi).
 */
export type LoginErrorCode = "state" | "denied" | "oauth" | "hemis_down" | "foreign" | "not_participant" | "blocked" | "rate";

/** `?error=` enum → matn. `retry` — HEMIS tugmasi "Qayta urinish" sifatida ko'rsatiladi. `not_participant` — /pending ga yo'naltiriladi. */
export const LOGIN_ERROR_TEXT: Record<Exclude<LoginErrorCode, "not_participant">, { tone: "danger" | "warning"; text: string; retry?: boolean }> = {
  state: { tone: "warning", text: "Kirish seansi eskirdi yoki buzildi. Qaytadan urinib ko'ring.", retry: true },
  denied: { tone: "warning", text: "Siz HEMIS'da ruxsat bermadingiz. Kirish uchun ruxsat kerak.", retry: true },
  oauth: { tone: "danger", text: "HEMIS bilan bog'lanishda xatolik. Birozdan so'ng urinib ko'ring.", retry: true },
  hemis_down: { tone: "danger", text: "HEMIS hozir javob bermayapti. 5–10 daqiqadan so'ng urinib ko'ring." },
  foreign: { tone: "danger", text: "Bu akkaunt boshqa OTMga tegishli. Navoiy davlat universiteti akkaunti bilan kiring." },
  blocked: { tone: "danger", text: "Akkauntingiz bloklangan. Administrator bilan bog'laning." },
  rate: { tone: "warning", text: "Juda ko'p urinish. Birozdan so'ng qayta urining." },
};

export const rateText = (minutes: number) => `Juda ko'p urinish. ${minutes} daqiqadan so'ng qayta urining.`;

/** Tyutor login/parol (`POST /api/auth/tutor/login`) JSON xato kodlari → matn. */
export const TUTOR_LOGIN_TEXT = {
  INVALID_CREDENTIALS: "Login yoki parol noto'g'ri.",
  RATE_LIMIT: (mmss: string) => `Urinishlar soni oshdi. ${mmss} dan keyin qayta urining yoki HEMIS orqali kiring.`,
  HEMIS_UNAVAILABLE: "HEMIS tyutor xizmati javob bermayapti. HEMIS orqali kirishni sinab ko'ring.",
  CAPTCHA_TITLE: "HEMIS qo'shimcha tekshiruv so'ramoqda",
  CAPTCHA_TEXT: "Parol bilan kirish vaqtincha cheklangan (HEMIS xavfsizlik limiti). Iltimos, HEMIS orqali kiring — bu usul limitga tushmaydi.",
  CAPTCHA_RETRY: (mmss: string) => `Parol bilan qayta urinish: ${mmss} dan keyin`,
  BLOCKED: "Akkauntingiz bloklangan. Administrator bilan bog'laning.",
  VALIDATION: "Login va parolni kiriting.",
  NETWORK: "Internet aloqasi yo'q yoki server javob bermadi. Qayta urinib ko'ring.",
  GENERIC: "Kirishda xatolik yuz berdi. Birozdan so'ng urinib ko'ring.",
} as const;

export function mmss(totalSec: number): string {
  const s = Math.max(0, Math.ceil(totalSec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
