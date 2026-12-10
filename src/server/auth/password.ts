/**
 * Favqulodda lokal parol (scrypt, paketsiz). Format: `scrypt$N$r$p$salt$hash` (base64url).
 * Parol hech qachon log/audit/javobga chiqmaydi.
 */
import "server-only";
import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 32;

function scrypt(pw: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(pw, salt, keylen, { ...opts, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function hashPassword(pw: string): Promise<string> {
  if (pw.length < 12 || pw.length > 256) throw new Error("parol uzunligi 12–256");
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

/** Hash yo'q bo'lsa ham bir xil vaqt sarflanadi (foydalanuvchi mavjudligi oshkor bo'lmasin). */
export async function verifyPassword(pw: string, stored: string | null | undefined): Promise<boolean> {
  const parts = stored?.split("$") ?? [];
  const ok = parts.length === 6 && parts[0] === "scrypt";
  const n = ok ? Number(parts[1]) : N;
  const r = ok ? Number(parts[2]) : R;
  const p = ok ? Number(parts[3]) : P;
  if (!(n >= 1024 && n <= 1 << 20 && r >= 1 && r <= 32 && p >= 1 && p <= 16)) return false;
  const salt = ok ? Buffer.from(parts[4], "base64url") : randomBytes(16);
  const expected = ok ? Buffer.from(parts[5], "base64url") : randomBytes(KEYLEN);
  const key = await scrypt(pw.slice(0, 256), salt, expected.length || KEYLEN, { N: n, r, p });
  return ok && key.length === expected.length && timingSafeEqual(key, expected);
}
