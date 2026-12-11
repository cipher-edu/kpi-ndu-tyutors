/**
 * S-W4-01: joriy so'rovning CSP nonce'i (middleware `x-nonce` so'rov sarlavhasiga qo'yadi). Ilovaning o'z inline/`<Script>`
 * skriptlari `nonce={await cspNonce()}` bilan beriladi; Next freymvork skriptlariga nonce'ni o'zi qo'yadi.
 * `headers()` o'qilgani uchun chaqirgan segment dinamik render bo'ladi (nonce statik HTML'da ishlamaydi).
 */
import "server-only";
import { headers } from "next/headers";
import { isValidNonce, NONCE_HEADER } from "./headers";

export async function cspNonce(): Promise<string | undefined> {
  const v = (await headers()).get(NONCE_HEADER);
  return isValidNonce(v) ? v : undefined;
}
