/**
 * D-118: tashrif joylashuvi — faqat qurilmaning joriy GPS fix'i (sof funksiyalar, unit test bilan tekshiriladi).
 *
 *  - Lokatsiya MAJBURIY (`online` turidan tashqari).
 *  - Fix vaqti (`position.timestamp`): ≤ 3 daqiqa eski, kelajakda emas (qurilma/server soati farqi uchun 60 s tolerantlik).
 *  - Aniqlik (`coords.accuracy`, m): majburiy, ≤ 100 m.
 *  - Koordinata O'zbekiston chegaralovchi to'rtburchagi (bbox) ichida. Bu aniq davlat chegarasi EMAS: bbox qo'shni davlatlarning
 *    chegara yaqinidagi qismlarini ham o'z ichiga oladi — faqat aniq tashqaridagi nuqtalar rad etiladi.
 *
 * Soxta GPS (Android "mock location", emulyator, DevTools sensors) ni brauzer TO'LIQ aniqlay olmaydi — Geolocation API bunday
 * belgini bermaydi. Shuning uchun faqat statistik signallar "shubhali" belgisi sifatida saqlanadi (rad emas):
 *   `accuracy_tiny`  — aniqlik < 3 m (telefon GPS'ida deyarli uchramaydi; soxta ilovalar ko'pincha 0/1 beradi),
 *   `coords_round`   — lat va lng ikkalasi ≤ 4 kasr xonali (qo'lda terilgan qiymat belgisi; haqiqiy fix ~7+ xona),
 *   `coords_repeat`  — shu tyutorning boshqa tashrifida aynan bir xil koordinata (servis DB'dan tekshiradi),
 *   `geo_late`       — fix tashrif vaqtidan 2 soatdan ko'p farq qiladi (tashrif boshqa paytda kiritilgan).
 */
import { ValidationError } from "../http/errors";

export const GEO_MAX_AGE_MS = 3 * 60_000;
export const GEO_FUTURE_SKEW_MS = 60_000;
export const GEO_MAX_ACCURACY_M = 100;
export const GEO_LATE_MS = 2 * 3600_000;
/** O'zbekiston bbox (≈ 37.18–45.59 N, 55.99–73.13 E) + ~0.05° zaxira. */
export const UZ_BBOX = { minLat: 37.1, maxLat: 45.65, minLng: 55.9, maxLng: 73.2 } as const;

export type GeoInput = { lat: number; lng: number; accuracyM: number; takenAt: string };
export type CheckedGeo = { lat: number; lng: number; accuracyM: number; takenAt: Date; flags: string[] };

export function insideUzbekistan(lat: number, lng: number): boolean {
  return lat >= UZ_BBOX.minLat && lat <= UZ_BBOX.maxLat && lng >= UZ_BBOX.minLng && lng <= UZ_BBOX.maxLng;
}

const decimals = (x: number): number => {
  const s = String(x);
  const i = s.indexOf(".");
  return i < 0 ? 0 : s.length - i - 1;
};

/** Kiritmadan ko'rinadigan signallar (`coords_repeat` — servisda). */
export function geoSignals(g: { lat: number; lng: number; accuracyM: number }, takenAt: Date, visitedAt: Date): string[] {
  const f: string[] = [];
  if (g.accuracyM < 3) f.push("accuracy_tiny");
  if (decimals(g.lat) <= 4 && decimals(g.lng) <= 4) f.push("coords_round");
  if (Math.abs(visitedAt.getTime() - takenAt.getTime()) > GEO_LATE_MS) f.push("geo_late");
  return f;
}

/**
 * Tashrif turi va geo kiritmasini tekshiradi. `online` → geo ixtiyoriy (berilsa ham shu qoidalar); boshqa tur → majburiy.
 * Xato → `ValidationError` (`fields.geo`).
 */
export function checkVisitGeo(kind: string, geo: GeoInput | null | undefined, visitedAt: Date, now: Date): CheckedGeo | null {
  if (!geo) {
    if (kind === "online") return null;
    throw new ValidationError("Joylashuv majburiy", { geo: "Joylashuvni aniqlang (GPS). Onlayn tashrifdan boshqa turlarda joylashuv majburiy." });
  }
  const takenAt = new Date(geo.takenAt);
  if (Number.isNaN(takenAt.getTime())) throw new ValidationError("Joylashuv vaqti noto'g'ri", { geo: "Joylashuv vaqti noto'g'ri" });
  if (takenAt.getTime() > now.getTime() + GEO_FUTURE_SKEW_MS) {
    throw new ValidationError("Joylashuv vaqti kelajakda", { geo: "Joylashuv vaqti kelajakda — qurilma soatini tekshiring va qayta aniqlang" });
  }
  if (now.getTime() - takenAt.getTime() > GEO_MAX_AGE_MS) {
    throw new ValidationError("Joylashuv eskirgan", { geo: "Joylashuv 3 daqiqadan eski — qayta aniqlang" });
  }
  if (!Number.isFinite(geo.accuracyM) || geo.accuracyM < 0) throw new ValidationError("Aniqlik noma'lum", { geo: "Joylashuv aniqligi noma'lum — qayta aniqlang" });
  if (geo.accuracyM > GEO_MAX_ACCURACY_M) {
    throw new ValidationError("Joylashuv aniqligi past", { geo: `Aniqlik ±${Math.round(geo.accuracyM)} m (> ${GEO_MAX_ACCURACY_M} m). Ochiq joyga chiqing / GPS ni yoqing.` });
  }
  if (!insideUzbekistan(geo.lat, geo.lng)) {
    throw new ValidationError("Joylashuv O'zbekistondan tashqarida", { geo: "Koordinata O'zbekiston hududidan tashqarida" });
  }
  return { lat: geo.lat, lng: geo.lng, accuracyM: Math.round(geo.accuracyM), takenAt, flags: geoSignals(geo, takenAt, visitedAt) };
}
