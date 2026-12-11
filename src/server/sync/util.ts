/** B1 — sinxronlash yordamchilari (sof funksiyalar). */
import { FULL_WINDOW } from "./types";

export const TZ = "Asia/Tashkent";

/** HEMIS vaqti: unix soniya (yoki ms), ISO satr → Date; noto'g'ri → null. */
export function hemisTime(v: unknown): Date | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v))) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return null;
    return new Date(n > 1e12 ? n : n * 1000);
  }
  if (typeof v === "string") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Toshkent bo'yicha sana `YYYY-MM-DD`. */
export function tashkentDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function tashkentHour(now: Date = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" }).format(now));
}

/** To'liq sinxron oynasi (00:00–06:00 Toshkent, D-74). */
export function inFullWindow(now: Date = new Date()): boolean {
  const h = tashkentHour(now);
  return h >= FULL_WINDOW.fromHour && h < FULL_WINDOW.toHour;
}

/** O'quv yili: sentabrdan boshlanadi — `2026-2027`. */
export function educationYear(now: Date = new Date()): string {
  const [y, m] = tashkentDate(now).split("-").map(Number);
  return m >= 9 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

/** `{code, name}` yoki oddiy qiymatdan kod. */
export function codeOf(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number") return String(v) || null;
  if (typeof v === "object" && "code" in v) {
    const c = (v as { code?: unknown }).code;
    return c === null || c === undefined || c === "" ? null : String(c);
  }
  return null;
}

/** `{id}` yoki raqam → integer id. */
export function idOf(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const raw = typeof v === "object" ? (v as { id?: unknown }).id : v;
  const n = Number(raw);
  return Number.isInteger(n) && n !== 0 ? n : null;
}

export function nameOf(v: unknown): string | null {
  if (v && typeof v === "object" && "name" in v) {
    const n = (v as { name?: unknown }).name;
    return typeof n === "string" && n.trim() ? n.trim() : null;
  }
  return null;
}

/** Xato matni — qisqa, sirsiz (HEMIS xom javobi kirmaydi; HemisError xabari allaqachon tozalangan). */
export function errorCode(e: unknown): string {
  if (e && typeof e === "object") {
    const o = e as { code?: unknown; name?: unknown };
    if (typeof o.code === "string") return o.code;
    if (typeof o.name === "string" && o.name !== "Error") return o.name;
  }
  return "ERROR";
}
