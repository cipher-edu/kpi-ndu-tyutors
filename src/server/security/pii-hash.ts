/**
 * PII xeshi (ARCHITECTURE §6 PII): `pinfl_hash = HMAC-SHA256(PII_HASH_KEY, pinfl)` — faqat moslashtirish uchun.
 * PINFL o'zi hech qayerda saqlanmaydi/loglanmaydi. Kalit yo'q: production'da xato, dev/test'da ham xato
 * (soxta xesh moslashtirishni buzadi) — testlar soxta kalit o'rnatadi.
 */
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

const MIN_KEY_LEN = 32;

export class PiiHashError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PiiHashError";
  }
}

function key(): string {
  const k = process.env.PII_HASH_KEY?.trim();
  if (!k) throw new PiiHashError("PII_HASH_KEY o'rnatilmagan");
  if (k.length < MIN_KEY_LEN) throw new PiiHashError(`PII_HASH_KEY kamida ${MIN_KEY_LEN} belgi bo'lishi kerak`);
  return k;
}

/** PINFL: faqat raqamlar, 14 ta. Bo'sh joy/chiziqlar olib tashlanadi. Noto'g'ri — null. */
export function normalizePinfl(raw: unknown): string | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const d = String(raw).replace(/[\s-]/g, "");
  return /^\d{14}$/.test(d) ? d : null;
}

/** HMAC-SHA256 hex. Noto'g'ri PINFL — null (xato matnida qiymat yo'q). */
export function hashPinfl(raw: unknown): string | null {
  const p = normalizePinfl(raw);
  if (!p) return null;
  return createHmac("sha256", key()).update(`pinfl:${p}`, "utf8").digest("hex");
}

/** Umumiy PII xeshi (domen ajratgich bilan: `phone`, `voter` ...). */
export function hashPii(domain: string, value: string): string {
  if (!/^[a-z_]{2,32}$/.test(domain)) throw new PiiHashError("domain noto'g'ri");
  return createHmac("sha256", key()).update(`${domain}:${value}`, "utf8").digest("hex");
}

/** Vaqt bo'yicha xavfsiz solishtirish. */
export function pinflMatches(raw: unknown, hash: string | null | undefined): boolean {
  const h = hashPinfl(raw);
  if (!h || !hash || hash.length !== h.length) return false;
  return timingSafeEqual(Buffer.from(h), Buffer.from(hash));
}
