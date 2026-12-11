/**
 * Sozlamalar servisi (B2, §14). `next/headers`siz — worker ham chaqiradi (B3 so'rovi).
 *   isFeatureEnabled(key) — `feature_flags.enabled` (yo'q → false), 30 s jarayon keshi.
 *   isMaintenance()       — `MAINTENANCE_MODE=1` yoki `app_settings['maintenance'] = {enabled:true}`.
 */
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "../../db/client";
import { appSettings, featureFlags, type FeatureFlagKey } from "../../db/schema/settings";

/**
 * I-42: HEMIS OAuth redirect_uri (faqat `APP_ORIGIN` + qat'iy yo'l, HEMIS chaqiruvi YO'Q) — UI (`src/components/settings/**`)
 * `@/server/hemis/*` ni to'g'ridan-to'g'ri import qilmasin (§3.1), shu yerdan olsin.
 */
export { oauthRedirectUri } from "../hemis/config";

/** F3 sozlamalar sahifalari uchun faqat-o'qish ko'rinishlari (real DB, sirsiz). */
export { listFeatureFlags, listIntegrations, type FeatureFlagView, type IntegrationView, type IntegrationViewKey } from "./read";
export type { FeatureFlagKey } from "../../db/schema/settings";
export { yandexMapsKey, YANDEX_MAPS_VERSION } from "./maps";

const TTL_MS = 30_000;
const cache = new Map<string, { v: boolean; at: number }>();

async function cached(key: string, load: () => Promise<boolean>): Promise<boolean> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.v;
  const v = await load().catch(() => false);
  cache.set(key, { v, at: Date.now() });
  return v;
}

export function clearSettingsCache(): void {
  cache.clear();
}

export async function isFeatureEnabled(key: FeatureFlagKey): Promise<boolean> {
  return cached(`flag:${key}`, async () => {
    const [r] = await db.select({ enabled: featureFlags.enabled }).from(featureFlags).where(eq(featureFlags.key, key)).limit(1);
    return r?.enabled === true;
  });
}

export async function isMaintenance(): Promise<boolean> {
  if (process.env.MAINTENANCE_MODE === "1") return true;
  return cached("maintenance", async () => {
    const [r] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "maintenance")).limit(1);
    const v = r?.value as { enabled?: unknown } | boolean | undefined;
    return v === true || (typeof v === "object" && v !== null && v.enabled === true);
  });
}
