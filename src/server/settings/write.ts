/**
 * Sozlamalar — YOZISH servislari (B2, §14). Route Handler va Server Action bir xil chaqiradi: `fn(actor, …, meta?)`.
 *
 *  - `setFeatureFlag`     — `PUT /settings/feature-flags/:key` (`settings.manage`). Optimistik qulf: `version` =
 *                           `updated_at` epoch ms (`listFeatureFlags` bilan bir xil); mos kelmasa 409 `currentVersion`.
 *  - `writeIntegration`   — `PUT /settings/integrations/:key` (`integrations.manage`, faqat superadmin).
 *                           Sir FAQAT `seal(value, "integration:<key>")` ko'rinishida yoziladi; javob/audit/logda faqat `hint`.
 *                           DB qiymati env'dan ustun (`getDataConfig`/`getOAuthConfig`, D-05 "DB > env").
 *  - `testIntegration`    — `POST /settings/integrations/:key/test` (`integrations.read`):
 *                           hemis_api → limitator orqali BITTA `version-info` (15 daq jarayon keshi);
 *                           OAuth → faqat konfiguratsiya to'liqligi (tashqi so'rovsiz); telegram/smtp/ai/yandex_maps → aniq "mavjud emas".
 * Sir qiymati hech qachon qaytarilmaydi, log qilinmaydi, audit'ga yozilmaydi.
 */
import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { integrationSecrets, type IntegrationSecretKey, type SecretStatus } from "../../db/schema/auth";
import { FEATURE_FLAG_KEYS, featureFlags, type FeatureFlagKey } from "../../db/schema/settings";
import { ConflictError, FeatureDisabledError, NotFoundError, ValidationError } from "../http/errors";
import { assertVersion } from "../http/lock";
import { audit, type Actor, type RequestMeta } from "../http/service";
import { requirePermission } from "../rbac";
import { seal, secretHint } from "../security/secret-box";
import { clearSettingsCache, isFeatureEnabled } from "./index";
import { clearMapsKeyCache } from "./maps";
import { listIntegrations, type IntegrationView, type IntegrationViewKey } from "./read";

/* ───────────────────────── Feature flaglar ───────────────────────── */

export const SetFeatureFlagInput = z
  .object({
    enabled: z.boolean(),
    /** `updated_at` epoch ms (yozuv yo'q bo'lsa 0). */
    version: z.number().int().nonnegative(),
  })
  .strict();
export type SetFeatureFlagInput = z.infer<typeof SetFeatureFlagInput>;

export type FeatureFlagWriteResult = { key: FeatureFlagKey; enabled: boolean; version: number; updatedAt: string };

function flagKeyOf(raw: string): FeatureFlagKey {
  if (!(FEATURE_FLAG_KEYS as readonly string[]).includes(raw)) throw new NotFoundError("Funksiya kaliti topilmadi");
  return raw as FeatureFlagKey;
}

export async function setFeatureFlag(actor: Actor, rawKey: string, input: SetFeatureFlagInput, meta: RequestMeta = {}): Promise<FeatureFlagWriteResult> {
  requirePermission(actor, "settings.manage");
  const key = flagKeyOf(rawKey);
  const [cur] = await db.select({ enabled: featureFlags.enabled, updatedAt: featureFlags.updatedAt }).from(featureFlags).where(eq(featureFlags.key, key)).limit(1);
  const curVersion = cur ? cur.updatedAt.getTime() : 0;
  assertVersion(input.version, { version: curVersion });

  // Yangi versiya eskisidan qat'iy katta (bir ms ichidagi ikki yozuv ham farqlanadi).
  const at = new Date(Math.max(Date.now(), curVersion + 1));
  let written: { updatedAt: Date } | undefined;
  if (cur) {
    [written] = await db
      .update(featureFlags)
      .set({ enabled: input.enabled, updatedBy: actor.userId, updatedAt: at })
      .where(and(eq(featureFlags.key, key), sql`date_trunc('milliseconds', ${featureFlags.updatedAt}) = ${new Date(curVersion).toISOString()}::timestamptz`))
      .returning({ updatedAt: featureFlags.updatedAt });
  } else {
    [written] = await db
      .insert(featureFlags)
      .values({ key, enabled: input.enabled, updatedBy: actor.userId, updatedAt: at })
      .onConflictDoNothing({ target: featureFlags.key })
      .returning({ updatedAt: featureFlags.updatedAt });
  }
  if (!written) {
    const [now] = await db.select({ updatedAt: featureFlags.updatedAt }).from(featureFlags).where(eq(featureFlags.key, key)).limit(1);
    throw new ConflictError(undefined, { currentVersion: now ? now.updatedAt.getTime() : 0 });
  }
  clearSettingsCache();
  await audit(actor, { action: "settings.feature_flag", entity: "feature_flag", entityId: key, before: { enabled: cur?.enabled ?? false }, after: { enabled: input.enabled } }, meta);
  return { key, enabled: input.enabled, version: written.updatedAt.getTime(), updatedAt: written.updatedAt.toISOString() };
}

/* ───────────────────────── Integratsiyalar ───────────────────────── */

const SECRET_OF: Record<IntegrationViewKey, IntegrationSecretKey> = {
  hemis_oauth_employee: "hemis.oauth.employee.secret",
  hemis_oauth_student: "hemis.oauth.student.secret",
  hemis_api: "hemis.api_token",
  telegram: "telegram.bot",
  smtp: "smtp",
  ai: "ai.api_key",
  yandex_maps: "yandex.maps",
  yandex_geocoder: "yandex.geocoder",
};
const OAUTH_PORTAL: Partial<Record<IntegrationViewKey, "employee" | "student">> = { hemis_oauth_employee: "employee", hemis_oauth_student: "student" };

function integrationKeyOf(raw: string): IntegrationViewKey {
  if (!Object.prototype.hasOwnProperty.call(SECRET_OF, raw)) throw new NotFoundError("Integratsiya topilmadi");
  return raw as IntegrationViewKey;
}

/** AAD — `getDataConfig`/`getOAuthConfig`/`loadTelegramConfig` bilan bir xil. */
export const secretAad = (k: IntegrationSecretKey) => `integration:${k}`;

export const WriteIntegrationInput = z.union([
  z
    .object({
      secret: z
        .string()
        .trim()
        .min(8, "Kamida 8 belgi")
        .max(4096, "Juda uzun")
        .refine((v) => ![...v].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f), "Boshqaruv belgilari bo'lmasin"),
    })
    .strict(),
  z.object({ clientId: z.string().trim().regex(/^[A-Za-z0-9._-]{1,200}$/, "client_id noto'g'ri") }).strict(),
]);
export type WriteIntegrationInput = z.infer<typeof WriteIntegrationInput>;

async function viewOf(key: IntegrationViewKey): Promise<IntegrationView> {
  const v = (await listIntegrations()).find((x) => x.key === key);
  if (!v) throw new NotFoundError("Integratsiya topilmadi");
  return v;
}

/** `hemis_api` tekshiruvi keshi (jarayon ichida, 15 daq): HEMIS'ga ko'pi bilan 15 daqiqada 1 so'rov. */
export const TEST_COOLDOWN_MS = 15 * 60_000;
type CheckResult = { at: string; ok: boolean; ms: number | null; message: string; status: SecretStatus };
function checkCache(): Map<IntegrationViewKey, CheckResult> {
  const g = globalThis as unknown as { __integrationChecks?: Map<IntegrationViewKey, CheckResult> };
  g.__integrationChecks ??= new Map();
  return g.__integrationChecks;
}
export function clearIntegrationCheckCache(): void {
  checkCache().clear();
}

const YANDEX_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function writeIntegration(actor: Actor, rawKey: string, input: WriteIntegrationInput, meta: RequestMeta = {}): Promise<IntegrationView> {
  requirePermission(actor, "integrations.manage");
  const key = integrationKeyOf(rawKey);
  const secretKey = SECRET_OF[key];
  const now = new Date();

  // D-118: Yandex JS API kaliti — UUID shakli (skript URL'iga qo'yiladi; boshqa shakl rad).
  if (key === "yandex_maps" && "secret" in input && !YANDEX_KEY_RE.test(input.secret)) {
    throw new ValidationError(undefined, { secret: "Yandex JS API kaliti shakli: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" });
  }
  // D-127: Yandex Geocoder HTTP API kaliti — ham UUID shakli (so'rov URL'iga qo'yiladi).
  if (key === "yandex_geocoder" && "secret" in input && !YANDEX_KEY_RE.test(input.secret)) {
    throw new ValidationError(undefined, { secret: "Yandex Geocoder kaliti shakli: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" });
  }

  if ("clientId" in input) {
    if (!OAUTH_PORTAL[key]) throw new ValidationError(undefined, { clientId: "Bu integratsiyada client_id yo'q" });
    const [row] = await db.select({ meta: integrationSecrets.meta }).from(integrationSecrets).where(eq(integrationSecrets.key, secretKey)).limit(1);
    if (!row) throw new ValidationError("Avval client secret'ni saqlang", { clientId: "Client secret saqlanmagan" });
    const before = typeof row.meta?.client_id === "string" ? row.meta.client_id : null;
    await db
      .update(integrationSecrets)
      .set({ meta: { ...(row.meta ?? {}), client_id: input.clientId }, status: "unknown", lastCheckedAt: null, updatedBy: actor.userId, updatedAt: now })
      .where(eq(integrationSecrets.key, secretKey));
    checkCache().delete(key);
    await audit(actor, { action: "integration.client_id", entity: "integration", entityId: key, before: { clientId: before }, after: { clientId: input.clientId } }, meta);
    return viewOf(key);
  }

  const sealed = seal(input.secret, secretAad(secretKey));
  const hint = secretHint(input.secret);
  await db
    .insert(integrationSecrets)
    .values({ key: secretKey, sealed, hint, status: "unknown", lastCheckedAt: null, updatedBy: actor.userId, updatedAt: now })
    .onConflictDoUpdate({ target: integrationSecrets.key, set: { sealed, hint, status: "unknown", lastCheckedAt: null, updatedBy: actor.userId, updatedAt: now } });
  checkCache().delete(key);
  if (key === "yandex_maps") clearMapsKeyCache();
  // Audit: faqat fakt (qiymat ham, hint ham yozilmaydi).
  await audit(actor, { action: "integration.secret", entity: "integration", entityId: key, after: { field: "secret", source: "db" } }, meta);
  return viewOf(key);
}

async function persistCheck(secretKey: IntegrationSecretKey, r: CheckResult): Promise<void> {
  // Yozuv bo'lmasa (manba — env) holat faqat jarayon keshida qoladi.
  await db.update(integrationSecrets).set({ status: r.status, lastCheckedAt: new Date(r.at) }).where(eq(integrationSecrets.key, secretKey));
}

const withCheck = (v: IntegrationView, r: CheckResult): IntegrationView => ({ ...v, status: r.status, lastCheck: { at: r.at, ok: r.ok, ms: r.ms, message: r.message } });

async function checkHemisApi(): Promise<CheckResult> {
  const { createHemisDataSource } = await import("../sync/source");
  const t0 = Date.now();
  try {
    await createHemisDataSource().versionInfo();
    return { at: new Date().toISOString(), ok: true, ms: Date.now() - t0, status: "ok", message: "HEMIS API javob berdi (version-info)" };
  } catch (e) {
    const code = (e as { name?: string; code?: string })?.name === "HemisError" ? String((e as { code?: string }).code) : "ERROR";
    const ms = Date.now() - t0;
    const at = new Date().toISOString();
    switch (code) {
      case "UNAUTHORIZED":
        return { at, ok: false, ms, status: "invalid", message: "Token yaroqsiz (401/403)" };
      case "RATE_LIMITED":
      case "CIRCUIT_OPEN":
        return { at, ok: false, ms, status: "rate_limited", message: "HEMIS so'rovlar limiti (429) — pauza tugashini kuting" };
      case "CONFIG":
        return { at, ok: false, ms: null, status: "unknown", message: "Sozlanmagan: token yoki HEMIS_API_BASE_URL yo'q" };
      default:
        return { at, ok: false, ms, status: "unknown", message: `HEMIS javobi: ${code}` };
    }
  }
}

async function checkOAuth(portal: "employee" | "student"): Promise<CheckResult> {
  const { getOAuthConfig } = await import("../hemis/config");
  const at = new Date().toISOString();
  try {
    await getOAuthConfig(portal);
    return { at, ok: true, ms: null, status: "ok", message: "Konfiguratsiya to'liq (portal URL, client_id, secret, redirect_uri) — HEMIS'ga so'rov yuborilmadi" };
  } catch (e) {
    // HemisError("CONFIG") xabari sirsiz ("… sozlanmagan" / "APP_ORIGIN …"); boshqa xato matni chiqarilmaydi.
    const msg = (e as { name?: string })?.name === "HemisError" && e instanceof Error ? e.message : "Konfiguratsiyani o'qib bo'lmadi";
    return { at, ok: false, ms: null, status: "invalid", message: `To'liq emas: ${msg}` };
  }
}

export async function testIntegration(actor: Actor, rawKey: string, meta: RequestMeta = {}): Promise<IntegrationView> {
  requirePermission(actor, "integrations.read");
  const key = integrationKeyOf(rawKey);
  const secretKey = SECRET_OF[key];
  const cur = await viewOf(key);

  if (key === "telegram" || key === "smtp" || key === "ai" || key === "yandex_maps" || key === "yandex_geocoder") {
    const message = cur.configured ? "Bu integratsiya uchun ulanish tekshiruvi hozircha mavjud emas" : "Sozlanmagan";
    return { ...cur, lastCheck: { at: new Date().toISOString(), ok: false, ms: null, message } };
  }

  let r: CheckResult;
  const portal = OAUTH_PORTAL[key];
  if (portal) {
    r = await checkOAuth(portal);
  } else {
    if (!(await isFeatureEnabled("integration.hemis"))) throw new FeatureDisabledError("HEMIS integratsiyasi o'chirilgan");
    const cached = checkCache().get(key);
    if (cached && Date.now() - Date.parse(cached.at) < TEST_COOLDOWN_MS) {
      return withCheck(cur, { ...cached, message: `${cached.message} (oxirgi tekshiruv; keyingisi 15 daqiqadan so'ng)` });
    }
    r = await checkHemisApi();
    // Konfiguratsiya/circuit xatosida HEMIS'ga borilmagan — keshlanmaydi (tuzatgach darhol qayta tekshirish mumkin).
    if (r.status !== "unknown" || r.ms !== null) checkCache().set(key, r);
  }
  await persistCheck(secretKey, r);
  await audit(actor, { action: "integration.test", entity: "integration", entityId: key, after: { status: r.status, ok: r.ok, ms: r.ms } }, meta);
  return withCheck(await viewOf(key), r);
}
