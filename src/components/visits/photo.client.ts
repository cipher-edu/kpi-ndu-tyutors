/**
 * D-119: tashrif surati FAQAT jonli kameradan — `<video>` (getUserMedia oqimi) joriy kadri canvas'ga chiziladi va JPEG 0.85,
 * uzun tomoni ≤ 2048 px. Galereya/fayl tanlash yo'q. Metadata (`capturedAt`, oxirgi GPS fix, `source=live_camera`) alohida
 * forma maydonlari bilan yuboriladi (canvas JPEG'da EXIF yo'q).
 */

export const PHOTO_MAX_PX = 2048;
export const PHOTO_QUALITY = 0.85;
/** Kamera ochilgandan keyin shuncha vaqt o'tmaguncha suratga olinmaydi (oqim/avto-ekspozitsiya barqarorlashishi). */
export const CAMERA_WARMUP_MS = 300;
export const PHOTO_SOURCE_LIVE = "live_camera";

export type CaptureGps = { lat: number; lng: number; accuracy: number };
export type CaptureMeta = { source: typeof PHOTO_SOURCE_LIVE; capturedAt: number; gps: CaptureGps | null };

/** Kadr real va kamera yetarlicha ochiq turibdimi. */
export function frameReady(video: HTMLVideoElement | null, openedAt: number | null, now = Date.now()): boolean {
  return !!video && openedAt !== null && now - openedAt >= CAMERA_WARMUP_MS && video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= 2;
}

/** Joriy video kadri → JPEG (uzun tomoni ≤ max). */
export async function grabFrame(video: HTMLVideoElement, max = PHOTO_MAX_PX, quality = PHOTO_QUALITY): Promise<Blob> {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const k = Math.min(1, max / Math.max(vw, vh));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(vw * k));
  c.height = Math.max(1, Math.round(vh * k));
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.drawImage(video, 0, 0, c.width, c.height);
  return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("toBlob"))), "image/jpeg", quality));
}

/** Yuklash formasi maydonlari (server: `src/server/visits/capture.ts`). */
export function appendCapture(fd: FormData, meta: CaptureMeta, token: string | null): void {
  fd.set("source", meta.source);
  fd.set("capturedAt", new Date(meta.capturedAt).toISOString());
  if (meta.gps) {
    fd.set("captureLat", String(meta.gps.lat));
    fd.set("captureLng", String(meta.gps.lng));
    fd.set("captureAccuracyM", String(meta.gps.accuracy));
  }
  if (token) fd.set("captureToken", token);
}
