/**
 * Sozlamalar — FAQAT O'QISH ko'rinishlari (BRIEF "FAQAT REAL MA'LUMOT", I-D02). F3 `/settings/{features,integrations}` uchun.
 * Egalik: B2 moduli; F3 qo'shdi (DECISIONS D-114). Mutatsiyalar (PUT/POST) — B2/B3 ishi, bu yerda yo'q.
 *
 *  - `listFeatureFlags()` — `feature_flags` jadvali (seed qilinmagan kalit → `enabled:false`, `isFeatureEnabled` bilan bir xil).
 *  - `listIntegrations()` — `integration_secrets` (faqat `hint`, `status`, `meta.client_id`) + env MAVJUDLIGI (qiymati emas).
 *    Sir qiymati HECH QACHON o'qilmaydi/ochilmaydi (`sealed` tanlanmaydi). HEMIS chaqirilmaydi.
 *    Backend API token holati: so'nggi yakunlangan `sync_runs` natijasi (401/403 → `invalid`, 429/circuit → `rate_limited`).
 */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../../db/client";
import { FEATURE_FLAG_KEYS, type FeatureFlagKey } from "../../db/schema/settings";
import type { IntegrationSecretKey, SecretStatus } from "../../db/schema/auth";

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}
const iso = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const hasEnv = (name: string) => !!process.env[name]?.trim();

export type FeatureFlagView = {
  key: FeatureFlagKey;
  enabled: boolean;
  updatedAt: string | null;
  /** O'zgartirgan foydalanuvchi ismi (yoki null — seed/hech kim). */
  updatedBy: string | null;
  /** Optimistik qulf: `updatedAt` epoch ms (jadvalda alohida versiya ustuni yo'q). */
  version: number;
};

export async function listFeatureFlags(): Promise<FeatureFlagView[]> {
  const rows = rowsOf(
    await db.execute(sql`
      select f.key, f.enabled, f.updated_at, u.name as updated_by
        from feature_flags f left join users u on u.id = f.updated_by`),
  );
  const byKey = new Map(rows.map((r) => [String(r.key), r]));
  return FEATURE_FLAG_KEYS.map((key) => {
    const r = byKey.get(key);
    const at = iso(r?.updated_at);
    return { key, enabled: r?.enabled === true, updatedAt: r ? at : null, updatedBy: (r?.updated_by as string | null) ?? null, version: at ? Date.parse(at) : 0 };
  });
}

export type IntegrationViewKey = "hemis_oauth_employee" | "hemis_oauth_student" | "hemis_api" | "telegram" | "smtp" | "ai" | "yandex_maps" | "yandex_geocoder";

export type IntegrationView = {
  key: IntegrationViewKey;
  configured: boolean;
  hint: string | null;
  source: "env" | "db" | null;
  updatedAt: string | null;
  updatedBy: string | null;
  status: SecretStatus;
  lastCheck: { at: string; ok: boolean; ms: number | null; message: string | null } | null;
  publicConfig?: { clientId?: string | null; label?: string | null };
  lastLoginAt?: string | null;
};

const SPEC: { key: IntegrationViewKey; secret: IntegrationSecretKey; envSecret?: string; envClientId?: string; identity?: "oauth_employee" | "oauth_student" }[] = [
  { key: "hemis_oauth_employee", secret: "hemis.oauth.employee.secret", envSecret: "HEMIS_OAUTH_EMPLOYEE_CLIENT_SECRET", envClientId: "HEMIS_OAUTH_EMPLOYEE_CLIENT_ID", identity: "oauth_employee" },
  { key: "hemis_oauth_student", secret: "hemis.oauth.student.secret", envSecret: "HEMIS_OAUTH_STUDENT_CLIENT_SECRET", envClientId: "HEMIS_OAUTH_STUDENT_CLIENT_ID", identity: "oauth_student" },
  { key: "hemis_api", secret: "hemis.api_token", envSecret: "HEMIS_API_TOKEN" },
  { key: "telegram", secret: "telegram.bot" },
  { key: "smtp", secret: "smtp" },
  { key: "ai", secret: "ai.api_key" },
  /** D-118: Yandex Maps JS API 2.1 kaliti (DB > env `YANDEX_MAPS_API_KEY`). Brauzerga faqat xarita yuklash uchun beriladi. */
  { key: "yandex_maps", secret: "yandex.maps", envSecret: "YANDEX_MAPS_API_KEY" },
  /** D-127: Yandex Geocoder HTTP API (ixtiyoriy) — akt uchun tashrif nuqtasi manzili, server-side; env zaxirasi yo'q. */
  { key: "yandex_geocoder", secret: "yandex.geocoder" },
];

/** Sync xato kodi → token holati (B2 `HemisError.code`). */
function statusFromRun(status: string, code: string | null): SecretStatus {
  if (status === "success" || status === "partial") return "ok";
  if (code === "UNAUTHORIZED") return "invalid";
  if (code === "RATE_LIMITED" || code === "CIRCUIT_OPEN") return "rate_limited";
  return "unknown";
}

export async function listIntegrations(): Promise<IntegrationView[]> {
  const [secretsRes, loginsRes, runRes] = await Promise.all([
    db.execute(sql`
      select s.key, s.hint, s.meta, s.status, s.last_checked_at, s.updated_at, u.name as updated_by
        from integration_secrets s left join users u on u.id = s.updated_by`),
    db.execute(sql`select provider, max(last_seen_at) as at from user_identities group by provider`),
    db.execute(sql`
      select status, error, finished_at, started_at from sync_runs
       where status in ('success', 'partial', 'failed') and finished_at is not null
       order by finished_at desc limit 1`),
  ]);
  const secrets = new Map(rowsOf(secretsRes).map((r) => [String(r.key), r]));
  const logins = new Map(rowsOf(loginsRes).map((r) => [String(r.provider), iso(r.at)]));
  const run = rowsOf(runRes)[0];

  return SPEC.map((s) => {
    const row = secrets.get(s.secret);
    const meta = (row?.meta ?? {}) as Record<string, unknown>;
    const envOk = s.envSecret ? hasEnv(s.envSecret) : false;
    const source: IntegrationView["source"] = row ? "db" : envOk ? "env" : null;
    let status: SecretStatus = row ? ((row.status as SecretStatus) ?? "unknown") : "unknown";
    const checkedAt = iso(row?.last_checked_at);
    let lastCheck: IntegrationView["lastCheck"] = checkedAt ? { at: checkedAt, ok: status === "ok", ms: null, message: null } : null;

    if (s.key === "hemis_api" && run && source) {
      const at = iso(run.finished_at);
      if (at && (!checkedAt || at > checkedAt)) {
        const code = (run.error as string | null) ?? null;
        status = statusFromRun(String(run.status), code);
        lastCheck = { at, ok: run.status !== "failed", ms: null, message: run.status === "failed" ? `sinxron xatosi: ${code ?? "noma'lum"}` : "oxirgi sinxron muvaffaqiyatli" };
      }
    }

    const clientId = typeof meta.client_id === "string" && meta.client_id.trim() ? meta.client_id.trim() : s.envClientId && hasEnv(s.envClientId) ? process.env[s.envClientId]!.trim() : null;
    const label = typeof meta.label === "string" ? meta.label : null;
    return {
      key: s.key,
      configured: source !== null,
      hint: (row?.hint as string | null) ?? null,
      source,
      updatedAt: iso(row?.updated_at),
      updatedBy: (row?.updated_by as string | null) ?? null,
      status,
      lastCheck,
      ...(s.envClientId ? { publicConfig: { clientId } } : label ? { publicConfig: { label } } : {}),
      ...(s.identity ? { lastLoginAt: logins.get(s.identity) ?? null } : {}),
    };
  });
}
