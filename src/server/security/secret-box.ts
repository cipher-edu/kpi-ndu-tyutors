/**
 * Secret-box (ARCHITECTURE §12): AES-256-GCM, format `v1:<iv>:<tag>:<data>` (base64url), `aad` = maydon nomi
 * (masalan `integration:hemis.api_token`, `tutor_token:<userId>`) — boshqa maydonga ko'chirilgan shifr ochilmaydi.
 *
 * Kalit: SECRET_BOX_KEY (≥ 32 belgi) → sha256 → 32 bayt. Rotatsiya: SECRET_BOX_KEY_PREVIOUS bilan ochiladi,
 * `needsRewrap()` true qaytaradi (`npm run secrets:rewrap` — Sprint 2).
 * Kalit yo'q: production'da xato; dev/test'da `plain:` (faqat ogohlantirish bilan).
 * Qiymat hech qachon log/xato matniga chiqmaydi.
 */
import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const MIN_KEY_LEN = 32;

export class SecretBoxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecretBoxError";
  }
}

function deriveKey(raw: string | undefined): Buffer | null {
  const k = raw?.trim();
  if (!k) return null;
  if (k.length < MIN_KEY_LEN) throw new SecretBoxError(`SECRET_BOX_KEY kamida ${MIN_KEY_LEN} belgi bo'lishi kerak`);
  return createHash("sha256").update(k, "utf8").digest();
}

const currentKey = () => deriveKey(process.env.SECRET_BOX_KEY);
const previousKey = () => deriveKey(process.env.SECRET_BOX_KEY_PREVIOUS);
const isProd = () => process.env.NODE_ENV === "production";

export const secretBoxConfigured = (): boolean => currentKey() !== null;

const b64 = (b: Buffer) => b.toString("base64url");
const unb64 = (s: string) => Buffer.from(s, "base64url");

/** Shifrlash. `aad` majburiy — qiymat qaysi maydonga tegishli ekanini bog'laydi. */
export function seal(plain: string, aad: string): string {
  if (!aad) throw new SecretBoxError("aad majburiy");
  const k = currentKey();
  if (!k) {
    if (isProd()) throw new SecretBoxError("SECRET_BOX_KEY o'rnatilmagan");
    return `plain:${b64(Buffer.from(plain, "utf8"))}`;
  }
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", k, iv);
  c.setAAD(Buffer.from(aad, "utf8"));
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1:${b64(iv)}:${b64(c.getAuthTag())}:${b64(enc)}`;
}

function tryOpen(key: Buffer, iv: string, tag: string, data: string, aad: string): string | null {
  try {
    const d = createDecipheriv("aes-256-gcm", key, unb64(iv));
    d.setAAD(Buffer.from(aad, "utf8"));
    d.setAuthTag(unb64(tag));
    return Buffer.concat([d.update(unb64(data)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Ochish. null — ochilmadi (kalit/aad mos emas, buzilgan, prod'da `plain:`). */
export function open(sealed: string | null | undefined, aad: string): string | null {
  if (!sealed) return null;
  if (sealed.startsWith("plain:")) {
    if (isProd()) return null;
    try {
      return unb64(sealed.slice(6)).toString("utf8");
    } catch {
      return null;
    }
  }
  const parts = sealed.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  const [, iv, tag, data] = parts;
  for (const k of [currentKey(), previousKey()]) {
    if (!k) continue;
    const v = tryOpen(k, iv, tag, data, aad);
    if (v !== null) return v;
  }
  return null;
}

/** Joriy kalit bilan ochilmaydigan (eski kalit yoki plain:) — qayta shifrlash kerak. */
export function needsRewrap(sealed: string, aad: string): boolean {
  if (sealed.startsWith("plain:")) return secretBoxConfigured();
  const parts = sealed.split(":");
  const k = currentKey();
  if (parts.length !== 4 || !k) return false;
  return tryOpen(k, parts[1], parts[2], parts[3], aad) === null && open(sealed, aad) !== null;
}

/** UI uchun: oxirgi 4 belgi (qisqa qiymatda — hech narsa). */
export function secretHint(plain: string): string | null {
  return plain.length >= 12 ? `…${plain.slice(-4)}` : null;
}
