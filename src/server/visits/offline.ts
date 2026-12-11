/**
 * D-126 · Internetsiz (offline) tashrif — sof qoidalar (DB'siz, unit test qilinadi).
 *
 * Qurilmada internet yo'q bo'lsa forma IndexedDB navbatiga saqlanadi: GPS fix, jonli kamera suratlari (blob) va ularning
 * `capturedAt` vaqtlari, hamda yozuv saqlangan moment (`recordedAt`, qurilma soati). Internet qaytganda klient avval tashrifni
 * (`offline.recordedAt` bilan), keyin suratlarni yuboradi. Server qoidalari:
 *
 *  - `recordedAt` kelajakda emas (60 s) va yuborish ≤ 72 soat ichida (`OFFLINE_MAX_DELAY_MS`) — aks holda 400.
 *  - D-118 GPS fix (≤ 3 daq) — `recordedAt` ga nisbatan tekshiriladi (server vaqtiga emas).
 *  - D-119 surat: `capturedAt` ∈ [recordedAt − 15 daq, recordedAt + 60 s]; capture token surat olingan paytda yaroqli bo'lgan
 *    (token berilganidan ≤ 24 soat o'tib olingan) — token sahifa internet bilan ochilganda oldindan olingan bo'ladi.
 *  - Tashrif `offline_recorded_at` bilan saqlanadi va HECH QACHON avto-qabul qilinmaydi: `review_flags` → `offline_sync`,
 *    holat `pending` (inson tekshiradi). Xavfsizlik pasaymaydi: vaqt/GPS klient ma'lumoti bo'lgani uchun internetsiz yozuv
 *    "server vaqtiga yaqin" kafolatini bermaydi — shuning uchun faqat qo'lda tasdiqlash.
 */
import { ValidationError } from "../http/errors";

export const OFFLINE_MAX_DELAY_MS = 72 * 3600_000;
export const OFFLINE_FUTURE_SKEW_MS = 60_000;
/** Avto-qabul qilinmaslik sababi (D-120 `review_flags` kodi). */
export const OFFLINE_REVIEW_FLAG = "offline_sync";

/** `recordedAt` (ISO) → Date; qoidaga zid → `ValidationError` (`fields.offline`). */
export function checkOfflineRecordedAt(iso: string, now: Date): Date {
  const d = new Date(iso);
  const err = (m: string) => new ValidationError(m, { offline: m });
  if (Number.isNaN(d.getTime())) throw err("Internetsiz yozuv vaqti noto'g'ri");
  if (d.getTime() > now.getTime() + OFFLINE_FUTURE_SKEW_MS) throw err("Internetsiz yozuv vaqti kelajakda — qurilma soatini tekshiring");
  if (now.getTime() - d.getTime() > OFFLINE_MAX_DELAY_MS) throw err("Internetsiz yozuv 72 soatdan kech yuborildi — tashrifni qabul qilib bo'lmaydi");
  return d;
}

/**
 * Offline tashrif surati: `capturedAt` yozuv saqlanishidan 15 daqiqa oldin … 60 s keyin oralig'idami
 * (surat formada, saqlashdan oldin olinadi). `true` → offline oynasi qo'llanadi.
 */
export function inOfflineCaptureWindow(capturedAt: Date, recordedAt: Date, beforeMs: number): boolean {
  const t = capturedAt.getTime();
  const r = recordedAt.getTime();
  return t >= r - beforeMs && t <= r + OFFLINE_FUTURE_SKEW_MS;
}
