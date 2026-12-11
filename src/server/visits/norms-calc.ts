/**
 * D-120: tashrif normalari va avto-qabul — SOF funksiyalar (DB'siz, unit test bilan tekshiriladi).
 *
 *  - `resolveStudentNorm`: talaba qaysi kategoriyalarga tushadi (HEMIS turar joy turi yoki hudud) va chorakdagi normasi.
 *    Bir nechta kategoriya → `max` (standart; eng katta norma, teng bo'lsa ustuvorligi yuqorisi) yoki `priority` (eng yuqori ustuvorlik).
 *    `fallback` kategoriya — boshqa hech biriga tushmaganlar uchun.
 *  - `normFulfillment`: bajarilish % = Σ_talaba min(qabul qilingan tashriflar, norma) / Σ norma × 100; norma 0 → maxrajga kirmaydi;
 *    Σ norma = 0 → `pct=null` (mezon "qo'llanilmaydi").
 *  - `evaluateAutoApprove`: avto-qabul shartlari → `{ approve, reasons }`.
 */

export type NormMatch = { accommodation?: string[]; livingStatus?: string[]; fallback?: boolean };
export type NormCategory = { id: string; code: string; name: string; sortOrder: number; match: NormMatch };
export type NormCell = { count: number; offline: boolean };
export type NormResolveMode = "max" | "priority";

export type StudentAttrs = { accommodation: string | null; livingStatus: string | null };

export type ResolvedNorm = { count: number; offline: boolean; categoryId: string | null; matched: string[] };

const has = (list: string[] | undefined, v: string | null) => !!v && !!list?.length && list.includes(v);

/** Talaba mos keladigan kategoriyalar (ustuvorlik tartibida). Hech biri — `fallback` kategoriya(lar). */
export function matchCategories(cats: readonly NormCategory[], s: StudentAttrs): NormCategory[] {
  const sorted = [...cats].sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
  const direct = sorted.filter((c) => !c.match.fallback && (has(c.match.accommodation, s.accommodation) || has(c.match.livingStatus, s.livingStatus)));
  return direct.length ? direct : sorted.filter((c) => c.match.fallback);
}

/** Talabaning chorakdagi normasi. Norma qatori yo'q kategoriya — 0. */
export function resolveStudentNorm(cats: readonly NormCategory[], norms: ReadonlyMap<string, NormCell>, s: StudentAttrs, mode: NormResolveMode = "max"): ResolvedNorm {
  const matched = matchCategories(cats, s);
  if (!matched.length) return { count: 0, offline: false, categoryId: null, matched: [] };
  const cell = (c: NormCategory) => norms.get(c.id) ?? { count: 0, offline: false };
  let pick = matched[0];
  if (mode === "max") {
    for (const c of matched) if (cell(c).count > cell(pick).count) pick = c; // teng → ustuvorligi yuqorisi qoladi
  }
  const v = cell(pick);
  return { count: Math.max(0, Math.min(10, Math.trunc(v.count))), offline: v.count > 0 && v.offline, categoryId: pick.id, matched: matched.map((c) => c.id) };
}

/** Bitta talaba × chorak: norma va qabul qilingan tashriflar (hammasi / joyida). */
export type FulfillmentRow = { norm: number; offline: boolean; approved: number; approvedOffline: number };

/** Hisobga olinadigan (min(qabul, norma)) tashriflar. */
export function countedVisits(r: FulfillmentRow): number {
  if (r.norm <= 0) return 0;
  return Math.min(r.offline ? r.approvedOffline : r.approved, r.norm);
}

export function normFulfillment(rows: readonly FulfillmentRow[]): { num: number; den: number; pct: number | null } {
  let num = 0;
  let den = 0;
  for (const r of rows) {
    if (r.norm <= 0) continue;
    den += r.norm;
    num += countedVisits(r);
  }
  return { num, den, pct: den > 0 ? Math.round((num / den) * 10000) / 100 : null };
}

/* ───────────────────────── Avto-qabul ───────────────────────── */

export type AutoApproveSettings = {
  enabled: boolean;
  /** GPS aniqligi chegarasi, m (standart 100). */
  maxAccuracyM: number;
  /** Talaba manzilidan uzoqlik chegarasi, km (`visits.far_km`, standart 3). */
  farKm: number;
  /** Talaba manzil koordinatasi yo'q: `pending` (standart) yoki `approve`. */
  noStudentGeo: "pending" | "approve";
  /** `photo_required` bo'lsa jonli surat shart (standart true). */
  requirePhoto: boolean;
  /** `geo_flags` va `capture_flags` bo'sh bo'lishi shart (standart true). */
  requireNoFlags: boolean;
};

export const AUTO_APPROVE_DEFAULTS: AutoApproveSettings = { enabled: true, maxAccuracyM: 100, farKm: 3, noStudentGeo: "pending", requirePhoto: true, requireNoFlags: true };

export type AutoApproveFacts = {
  geo: { lat: number; lng: number; accuracyM: number | null } | null;
  studentGeo: { lat: number; lng: number } | null;
  photoRequired: boolean;
  livePhotos: number;
  geoFlags: string[];
  captureFlags: string[];
  /** D-126: internetsiz yozuv — har doim qo'lda tasdiqlash (sozlamadan qat'i nazar). */
  offlineSync?: boolean;
};

export const REVIEW_FLAG_LABEL: Record<string, string> = {
  auto_off: "Avto-qabul o'chirilgan",
  geo_missing: "Joylashuv yo'q (onlayn yoki GPS'siz)",
  geo_accuracy: "GPS aniqligi past",
  no_student_geo: "Talaba manzil koordinatasi yo'q — masofani tekshirib bo'lmadi",
  far: "Talaba manzilidan uzoq",
  no_photo: "Jonli surat yo'q",
  geo_flags: "Joylashuv shubhali belgilari bor",
  capture_flags: "Surat shubhali belgilari bor",
  edited: "Tyutor tahrirladi — qayta ko'rib chiqish",
  offline_sync: "Internetsiz yozilgan — qo'lda tasdiqlash kerak",
};

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Avto-qabul: barcha shartlar bajarilsa `approve=true`; aks holda sabablar (`REVIEW_FLAG_LABEL` kodlari). */
export function evaluateAutoApprove(f: AutoApproveFacts, s: AutoApproveSettings = AUTO_APPROVE_DEFAULTS): { approve: boolean; reasons: string[] } {
  const r: string[] = [];
  if (!s.enabled) r.push("auto_off");
  if (!f.geo) r.push("geo_missing");
  else {
    if (f.geo.accuracyM == null || f.geo.accuracyM > s.maxAccuracyM) r.push("geo_accuracy");
    if (!f.studentGeo) {
      if (s.noStudentGeo !== "approve") r.push("no_student_geo");
    } else if (km(f.geo, f.studentGeo) > s.farKm) r.push("far");
  }
  if (s.requirePhoto && f.photoRequired && f.livePhotos < 1) r.push("no_photo");
  if (s.requireNoFlags) {
    if (f.geoFlags.length) r.push("geo_flags");
    if (f.captureFlags.length) r.push("capture_flags");
  }
  if (f.offlineSync) r.push("offline_sync");
  return { approve: r.length === 0, reasons: r };
}
