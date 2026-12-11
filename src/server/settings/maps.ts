/**
 * D-118: Yandex Maps JS API 2.1 kaliti — `integration_secrets['yandex.maps']` (shifrlangan, DB > env), zaxira env `YANDEX_MAPS_API_KEY`.
 * Kalit brauzerga FAQAT xarita skriptini yuklash uchun beriladi (Yandex JS kaliti mohiyatan ochiq — himoya Yandex kabinetidagi
 * HTTP Referer cheklovi). Sozlanmagan / ochilmagan / shakli noto'g'ri → `null` (UI "kalit sozlanmagan" holatini ko'rsatadi,
 * boshqa provayderga o'tilmaydi). Jarayon keshi 60 s.
 */
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "../../db/client";
import { integrationSecrets } from "../../db/schema/auth";
import { open } from "../security/secret-box";

const KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TTL_MS = 60_000;
let cache: { v: string | null; at: number } | null = null;

/** Yandex Maps API versiyasi (CSP rejimi qat'iy minor versiyani talab qiladi; choraklik yangilash tavsiya etiladi). */
export const YANDEX_MAPS_VERSION = "2.1.79";

export function clearMapsKeyCache(): void {
  cache = null;
}

export async function yandexMapsKey(): Promise<string | null> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.v;
  let v: string | null = null;
  try {
    const [row] = await db.select({ sealed: integrationSecrets.sealed }).from(integrationSecrets).where(eq(integrationSecrets.key, "yandex.maps")).limit(1);
    if (row) v = open(row.sealed, "integration:yandex.maps")?.trim() ?? null;
  } catch {
    v = null;
  }
  if (!v) v = process.env.YANDEX_MAPS_API_KEY?.trim() || null;
  if (v && !KEY_RE.test(v)) v = null;
  cache = { v, at: Date.now() };
  return v;
}
