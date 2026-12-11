/**
 * D-125 · Yashash joyi — sof qoidalar (DB'siz, unit test bilan): telefon normallashtirish, manzil, SOATO mosligi,
 * tarix farqi (PII qiymatsiz) va "to'ldirilgan" ta'rifi.
 */

export const ADDRESS_MAX = 300;

/** "+998 90 123-45-67", "998901234567", "90 123 45 67" → "+998901234567"; noto'g'ri → null. */
export function normalizeUzPhone(raw: string): string | null {
  const d = raw.replace(/[^\d+]/g, "");
  const digits = d.replace(/\+/g, "");
  if (d.indexOf("+") > 0 || (d.match(/\+/g)?.length ?? 0) > 1) return null;
  let n = digits;
  if (n.length === 9) n = `998${n}`;
  if (!/^998\d{9}$/.test(n)) return null;
  return `+${n}`;
}

/** Ko'rsatish uchun yashirilgan telefon: +998 90 *** ** 67. */
export function maskPhone(p: string | null): string | null {
  if (!p || !/^\+998\d{9}$/.test(p)) return p ? "***" : null;
  return `+998 ${p.slice(4, 6)} *** ** ${p.slice(11)}`;
}

/** Manzil matni: bo'shliqlar siqiladi, boshqaruv belgilari olib tashlanadi; bo'sh → null. */
export function cleanAddress(raw: string): string | null {
  const s = raw.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
  return s ? s : null;
}

/** SOATO: viloyat — 4 xona, tuman — 7 xona va viloyat kodi bilan boshlanadi (HEMIS `h_soato`). */
export function districtMatchesProvince(province: string | null, district: string | null): boolean {
  if (!district) return true;
  if (!province) return false;
  return district.startsWith(province);
}

export type LivingSnapshot = {
  accommodationCode: string | null;
  provinceCode: string | null;
  districtCode: string | null;
  /** Shifrlangan qiymatlar o'rniga faqat "bor/yo'q" va o'zgarish belgisi solishtiriladi. */
  address: string | null;
  landlordPhone: string | null;
  geo: { lat: number; lng: number; accuracyM: number | null; source: string | null } | null;
};

const PII = new Set(["address", "landlordPhone"]);

/** Tarix yozuvi: o'zgargan maydonlar. PII maydonlari faqat `{ changed: true, set: bool }` (qiymat yozilmaydi). */
export function livingDiff(before: LivingSnapshot | null, after: LivingSnapshot): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const b = before ?? { accommodationCode: null, provinceCode: null, districtCode: null, address: null, landlordPhone: null, geo: null };
  for (const k of ["accommodationCode", "provinceCode", "districtCode", "address", "landlordPhone"] as const) {
    if ((b[k] ?? null) === (after[k] ?? null)) continue;
    out[k] = PII.has(k) ? { changed: true, set: after[k] !== null } : { from: b[k] ?? null, to: after[k] ?? null };
  }
  const g0 = b.geo;
  const g1 = after.geo;
  const same = (g0 === null && g1 === null) || (g0 !== null && g1 !== null && g0.lat === g1.lat && g0.lng === g1.lng);
  if (!same) out.geo = { changed: true, set: g1 !== null, source: g1?.source ?? null, accuracyM: g1?.accuracyM ?? null };
  return out;
}

/** "To'ldirilgan": ERP'da yashash turi VA xarita nuqtasi bor (manzil matni/telefon — ixtiyoriy). */
export function livingComplete(x: { accommodationCode: string | null; hasGeo: boolean } | null): boolean {
  return !!x && !!x.accommodationCode && x.hasGeo;
}

/** Bir xil SQL ta'rifi (`sl` — `student_living` aliasi). */
export const LIVING_COMPLETE_SQL_TEXT = "sl.accommodation_code is not null and sl.geo_lat is not null";
