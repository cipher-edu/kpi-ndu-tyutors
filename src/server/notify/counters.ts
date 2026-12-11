/**
 * D-121 · Jarayon ichidagi oddiy hisoblagichlar (importsiz — `http/handler` va boshqa modullar xavfsiz chaqiradi):
 * 5xx javoblar va fayl yuklash/disk xatolari. Sirpanuvchi oyna (≤ 1 soat, ≤ 5000 belgi). Ko'p jarayonli prodda har jarayon
 * o'z hisobini yuritadi (oddiy hisoblagich — taklifdagi kabi); monitoring sikli shu jarayon ichida o'qiydi.
 */
type Counter = number[];
const g = globalThis as unknown as { __teCounters?: Record<string, Counter> };
const store = () => (g.__teCounters ??= {});

const KEEP_MS = 3600_000;

function push(name: string, at = Date.now()): void {
  const c = (store()[name] ??= []);
  c.push(at);
  if (c.length > 5000) c.splice(0, c.length - 5000);
}

export function countSince(name: string, sinceMs: number, now = Date.now()): number {
  const c = store()[name];
  if (!c) return 0;
  while (c.length && now - c[0] > KEEP_MS) c.shift();
  return c.filter((t) => t >= sinceMs).length;
}

/** 5xx javob (kutilmagan server xatosi). */
export function record5xx(at?: number): void {
  push("http_5xx", at);
}

/** Fayl yuklash / disk yozish xatosi (yuklash servislari chaqirishi mumkin). */
export function recordUploadError(at?: number): void {
  push("upload_error", at);
}

export function resetCounters(): void {
  g.__teCounters = {};
}
