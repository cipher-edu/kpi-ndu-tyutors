/**
 * D-119: tashrif fotosi FAQAT ilova ichidagi jonli kameradan (`getUserMedia` → canvas → JPEG). Server tekshiruvi (sof funksiyalar):
 *
 *  - `source = live_camera` majburiy (boshqa manba / yo'q → 400).
 *  - `capturedAt` (suratga olish momenti, qurilma soati) tashrif YARATILGAN vaqtdan −15 daqiqa … +24 soat oralig'ida, kelajakda emas
 *    (60 s tolerantlik) — aks holda 400.
 *  - Bir martalik capture token (HMAC): sahifa yuklanganda server beradi (`issueCaptureToken`), foydalanuvchi + tashrifga
 *    (yoki "new" — yangi tashrif formasi: tashrif token'dan KEYIN yaratilgan bo'lishi shart) bog'langan, 24 soat yaroqli.
 *    Token ichidagi `n` — `visit_files.capture_nonce`; boshqa tashrifda qayta ishlatilsa rad (servis DB'dan tekshiradi).
 *  - Surat GPS'i (oxirgi fix) tashrif nuqtasidan > 300 m → rad EMAS, "shubhali" `photo_far`; GPS yo'q → `photo_no_gps`.
 *
 * MUHIM CHEKLOV: bularning hammasi klient ma'lumoti. Brauzer DevTools / maxsus skript bilan galereyadagi faylni "kamera surati"
 * qilib yuborish, vaqt va GPS'ni soxtalash mumkin — bu KAFOLAT EMAS, faqat oddiy foydalanuvchi uchun galereyani yopadi va
 * tayyor faylni API'ga to'g'ridan yuborishni qiyinlashtiradi (token sahifadan olinishi, vaqt oynasi, bir tashrifga bog'liqlik).
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ValidationError } from "../http/errors";
import { inOfflineCaptureWindow } from "./offline";

export const PHOTO_SOURCE_LIVE = "live_camera";
export const CAPTURE_BEFORE_MS = 15 * 60_000;
export const CAPTURE_AFTER_MS = 24 * 3600_000;
export const CAPTURE_FUTURE_SKEW_MS = 60_000;
export const CAPTURE_TOKEN_TTL_MS = 24 * 3600_000;
export const PHOTO_FAR_M = 300;
/** Yangi tashrif formasi token'i (tashrif hali yo'q). */
export const CAPTURE_SCOPE_NEW = "new";

const TOKEN_RE = /^c1\.([A-Za-z0-9_-]{20,400})\.([A-Za-z0-9_-]{43})$/;

/* ───────── kalit ───────── */

const G = globalThis as unknown as { __visitCaptureDevKey?: string };

/**
 * `VISIT_CAPTURE_KEY` (≥ 32) yoki `PII_HASH_KEY` (domen ajratgich `visit_capture:` bilan). Production'da ikkalasi yo'q → xato;
 * dev/test — jarayon uchun tasodifiy kalit (server qayta yoqilsa eski token'lar yaroqsiz bo'ladi — sahifani yangilash kifoya).
 */
function key(): string {
  for (const k of [process.env.VISIT_CAPTURE_KEY, process.env.PII_HASH_KEY]) {
    const v = k?.trim();
    if (v && v.length >= 32) return v;
  }
  if (process.env.NODE_ENV === "production") throw new Error("VISIT_CAPTURE_KEY yoki PII_HASH_KEY o'rnatilmagan");
  return (G.__visitCaptureDevKey ??= randomBytes(32).toString("hex"));
}

const mac = (data: string) => createHmac("sha256", key()).update(`visit_capture:${data}`, "utf8").digest("base64url");

type TokenPayload = { u: string; s: string; iat: number; n: string };

/** Sahifa yuklanishida: foydalanuvchi + tashrif (yoki `"new"`) uchun bir martalik token. */
export function issueCaptureToken(userId: string, scope: string, now = new Date()): string {
  const p: TokenPayload = { u: userId, s: scope, iat: now.getTime(), n: randomBytes(12).toString("base64url") };
  const body = Buffer.from(JSON.stringify(p), "utf8").toString("base64url");
  return `c1.${body}.${mac(body)}`;
}

const tokenErr = (msg: string) => new ValidationError(msg, { captureToken: msg });
export const CAPTURE_TOKEN_INVALID = "Surat sessiyasi yaroqsiz — sahifani yangilang va suratni qayta oling";

/**
 * Token imzosi, egasi, muddati va tashrifga bog'liqligi. Yaroqli → `{ nonce, issuedAt }`.
 * D-126: `at` — muddat qaysi momentga nisbatan tekshiriladi (internetsiz surat: suratga olish momenti; standart — `now`).
 */
export function verifyCaptureToken(
  token: string | null | undefined,
  ctx: { userId: string; visitId: string; visitCreatedAt: Date; now: Date; at?: Date },
): { nonce: string; issuedAt: Date } {
  const m = typeof token === "string" ? TOKEN_RE.exec(token) : null;
  if (!m) throw tokenErr(CAPTURE_TOKEN_INVALID);
  const want = Buffer.from(mac(m[1]));
  const got = Buffer.from(m[2]);
  if (want.length !== got.length || !timingSafeEqual(want, got)) throw tokenErr(CAPTURE_TOKEN_INVALID);
  let p: TokenPayload;
  try {
    p = JSON.parse(Buffer.from(m[1], "base64url").toString("utf8")) as TokenPayload;
  } catch {
    throw tokenErr(CAPTURE_TOKEN_INVALID);
  }
  if (typeof p?.u !== "string" || typeof p.s !== "string" || typeof p.n !== "string" || !Number.isFinite(p.iat)) throw tokenErr(CAPTURE_TOKEN_INVALID);
  if (p.u !== ctx.userId) throw tokenErr(CAPTURE_TOKEN_INVALID);
  const t = (ctx.at ?? ctx.now).getTime();
  if (p.iat > ctx.now.getTime() + CAPTURE_FUTURE_SKEW_MS || t - p.iat > CAPTURE_TOKEN_TTL_MS) throw tokenErr("Surat sessiyasi muddati tugagan (24 soat) — sahifani yangilang");
  if (p.s === CAPTURE_SCOPE_NEW) {
    // Yangi tashrif formasi: tashrif token berilgandan KEYIN yaratilgan bo'lishi kerak.
    if (ctx.visitCreatedAt.getTime() < p.iat - CAPTURE_FUTURE_SKEW_MS) throw tokenErr(CAPTURE_TOKEN_INVALID);
  } else if (p.s !== ctx.visitId) throw tokenErr(CAPTURE_TOKEN_INVALID);
  return { nonce: p.n, issuedAt: new Date(p.iat) };
}

/* ───────── metadata ───────── */

export type PhotoCaptureInput = {
  source: string | null;
  capturedAt: string | null;
  lat?: number | null;
  lng?: number | null;
  accuracyM?: number | null;
  token: string | null;
};

export type CheckedPhotoCapture = {
  capturedAt: Date;
  nonce: string;
  gps: { lat: number; lng: number; accuracyM: number } | null;
  distanceM: number | null;
  flags: string[];
};

/** Haversine, metr. */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const r = (x: number) => (x * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

const fieldErr = (msg: string) => new ValidationError(msg, { file: msg });
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/**
 * Foto yuklovi metadata'si. `visit.geo` — tashrif nuqtasi (onlayn tashrifda null → masofa tekshirilmaydi).
 * Xato → `ValidationError` (400); masofa — faqat belgi.
 */
export function checkPhotoCapture(
  input: PhotoCaptureInput | null | undefined,
  ctx: { userId: string; visit: { id: string; createdAt: Date; geo: { lat: number; lng: number } | null; offlineRecordedAt?: Date | null }; now: Date },
): CheckedPhotoCapture {
  if (!input || input.source !== PHOTO_SOURCE_LIVE) {
    throw fieldErr("Surat faqat ilova ichidagi kamerada olinadi (source=live_camera) — galereya yoki fayldan yuklab bo'lmaydi");
  }
  const capturedAt = input.capturedAt ? new Date(input.capturedAt) : null;
  if (!capturedAt || Number.isNaN(capturedAt.getTime())) throw fieldErr("Suratga olish vaqti (capturedAt) yo'q yoki noto'g'ri");
  const t = capturedAt.getTime();
  if (t > ctx.now.getTime() + CAPTURE_FUTURE_SKEW_MS) throw fieldErr("Suratga olish vaqti kelajakda — qurilma soatini tekshiring");
  const created = ctx.visit.createdAt.getTime();
  const onlineOk = t >= created - CAPTURE_BEFORE_MS && t <= created + CAPTURE_AFTER_MS;
  // D-126: internetsiz yozuv — surat qurilmada yozuv saqlanishidan oldin olingan (oyna `recordedAt` ga nisbatan).
  const rec = ctx.visit.offlineRecordedAt ?? null;
  const offlineMode = !onlineOk && !!rec && inOfflineCaptureWindow(capturedAt, rec, CAPTURE_BEFORE_MS);
  if (!onlineOk && !offlineMode) {
    throw fieldErr("Surat tashrif vaqtida olinmagan: tashrif saqlanishidan 15 daqiqa oldin — 24 soat keyin oralig'ida olingan bo'lishi kerak. Suratni qayta oling.");
  }
  const { nonce, issuedAt } = verifyCaptureToken(input.token, {
    userId: ctx.userId,
    visitId: ctx.visit.id,
    visitCreatedAt: offlineMode && rec ? rec : ctx.visit.createdAt,
    now: ctx.now,
    // Internetsiz: token surat olingan PAYTDA yaroqli bo'lgani tekshiriladi (yuborish ≤ 72 soat — tashrif yaratishda).
    at: offlineMode ? capturedAt : undefined,
  });
  // Surat sahifa (token) yuklanganidan keyin olingan bo'lishi kerak.
  if (t < issuedAt.getTime() - CAPTURE_FUTURE_SKEW_MS) throw tokenErr("Surat ushbu sahifa ochilishidan oldin olingan — suratni qayta oling");

  const gps =
    finite(input.lat) && finite(input.lng) && Math.abs(input.lat) <= 90 && Math.abs(input.lng) <= 180
      ? { lat: Math.round(input.lat * 1e6) / 1e6, lng: Math.round(input.lng * 1e6) / 1e6, accuracyM: finite(input.accuracyM) && input.accuracyM >= 0 ? Math.round(input.accuracyM) : 0 }
      : null;
  const flags: string[] = [];
  let dist: number | null = null;
  if (ctx.visit.geo) {
    if (!gps) flags.push("photo_no_gps");
    else {
      dist = Math.round(distanceM(gps, ctx.visit.geo));
      if (dist > PHOTO_FAR_M) flags.push("photo_far");
    }
  }
  return { capturedAt, nonce, gps, distanceM: dist, flags };
}
