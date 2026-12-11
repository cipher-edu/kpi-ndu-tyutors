/**
 * D-127 · Tashrif akti: "Tashrif joyi" va "Manzil" bloklari uchun sof funksiyalar (server/klient/test uchun umumiy).
 *
 *  - Koordinata: o'nlik (6 xona ≈ 0,1 m) + gradus-daqiqa-soniya (soniya 0,1 aniqlikda, yarim shar harfi bilan).
 *  - Manzil zanjiri: ERP yashash manzili (`student_living`) → HEMIS joriy manzili → viloyat/tuman nomlari (ERP kodlari, keyin HEMIS
 *    kodlari, `h_soato` klassifikatori). Manba belgisi bilan. `students.read_sensitive` yo'q → matn qisqartiriladi (`shortAddress`).
 */
import { shortAddress } from "./act-code";

export type AddressSource = "living" | "hemis" | "living_region" | "hemis_region";

export const ADDRESS_SOURCE_LABEL: Record<AddressSource, string> = {
  living: "ERP yashash ma'lumoti",
  hemis: "HEMIS",
  living_region: "ERP yashash ma'lumoti: faqat viloyat/tuman",
  hemis_region: "HEMIS: faqat viloyat/tuman",
};

export type ResolvedAddress = {
  text: string | null;
  source: AddressSource | null;
  shortened: boolean;
};

export type AddressInput = {
  living?: string | null;
  hemis?: string | null;
  livingRegion?: { province?: string | null; district?: string | null } | null;
  hemisRegion?: { province?: string | null; district?: string | null } | null;
};

const clean = (s: string | null | undefined) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");

function regionText(r: AddressInput["hemisRegion"]): string | null {
  if (!r) return null;
  const parts = [clean(r.province), clean(r.district)].filter(Boolean);
  // Tuman nomi viloyat nomini takrorlasa (masalan, viloyat markazi) — bir marta.
  const uniq = parts.filter((p, i) => parts.indexOf(p) === i);
  return uniq.length ? uniq.join(", ") : null;
}

/** Manbalar zanjiri bo'yicha birinchi mavjud manzil; `full=false` → to'liq matn qisqartiriladi (viloyat/tuman o'zi qisqa). */
export function resolveAddress(a: AddressInput, full: boolean): ResolvedAddress {
  const living = clean(a.living);
  if (living)
    return {
      text: full ? living : shortAddress(living),
      source: "living",
      shortened: !full,
    };
  const hemis = clean(a.hemis);
  if (hemis)
    return {
      text: full ? hemis : shortAddress(hemis),
      source: "hemis",
      shortened: !full,
    };
  const lr = regionText(a.livingRegion);
  if (lr) return { text: lr, source: "living_region", shortened: false };
  const hr = regionText(a.hemisRegion);
  if (hr) return { text: hr, source: "hemis_region", shortened: false };
  return { text: null, source: null, shortened: false };
}

/** Bitta o'q: 40.123456 → `40°07′24.4″ N`. Soniya yaxlitlanganda 60 bo'lib qolmaydi (o'nlik soniyalarda hisoblanadi). */
export function toDms(value: number, axis: "lat" | "lng"): string {
  const hemi = axis === "lat" ? (value < 0 ? "S" : "N") : value < 0 ? "W" : "E";
  const tenths = Math.round(Math.abs(value) * 36000); // 1° = 3600″ = 36000 o'ndan soniya
  const deg = Math.floor(tenths / 36000);
  const min = Math.floor((tenths % 36000) / 600);
  const sec = (tenths % 600) / 10;
  return `${deg}°${String(min).padStart(2, "0")}′${sec.toFixed(1).padStart(4, "0")}″ ${hemi}`;
}

export function formatDecimal(lat: number, lng: number): string {
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

export function formatDms(lat: number, lng: number): string {
  return `${toDms(lat, "lat")}, ${toDms(lng, "lng")}`;
}

/** Haversine, km (1 xona). */
export function distanceKm1(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const rad = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))) * 10) / 10;
}
