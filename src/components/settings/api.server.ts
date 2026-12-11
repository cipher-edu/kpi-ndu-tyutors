import "server-only";
import type { SessionContext } from "@/server/auth";
import { facultyOptions, getHemisRequests, getSyncStatus } from "@/server/monitoring";
import { listUsers } from "@/server/org";
import { isFeatureEnabled, listFeatureFlags, listIntegrations } from "@/server/settings";
import type { FacultyOption, FeatureFlagDto, HemisRequestsDto, IntegrationDto, Loaded, SyncOverviewDto, UserDto } from "./types";

/**
 * F3 · Sozlamalar o'qish qatlami (ARCHITECTURE §9.2) — FAQAT REAL ma'lumot (BRIEF, D-62, I-D02):
 * lokal bazadagi HEMIS sinxroni natijasi va B2/B3 servislari. HEMIS bu yerda chaqirilmaydi (BRIEF 2).
 * Xato → `{ ok:false }` (sahifada `EmptyState` "error"); soxta/zaxira raqam qaytarilmaydi.
 */
const ok = <T>(data: T): Loaded<T> => ({ ok: true, data, asOf: new Date().toISOString() });

function fail(module: string, e: unknown, message: string): Loaded<never> {
  const status = typeof e === "object" && e && "status" in e && typeof e.status === "number" ? e.status : 500;
  const code = typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : e instanceof Error ? e.name : "Error";
  console.error(JSON.stringify({ level: "error", module: `settings.${module}`, event: "load_failed", status, code }));
  return { ok: false, status, message };
}

/** Integratsiyalar holati: `integration_secrets` (faqat hint/holat) + env mavjudligi; sir qiymati hech qachon. */
export async function loadIntegrations(): Promise<Loaded<IntegrationDto[]>> {
  try {
    return ok(await listIntegrations());
  } catch (e) {
    return fail("integrations", e, "Integratsiyalar holatini yuklab bo'lmadi.");
  }
}

/** HEMIS so'rovlari/daq, oxirgi 429, circuit (`hemis_request_log`, `hemis_rate_state`). Ruxsat `integrations.read`. */
export async function loadHemisRequests(actor: SessionContext, minutes = 60): Promise<Loaded<HemisRequestsDto>> {
  try {
    return ok(await getHemisRequests(actor, { minutes }));
  } catch (e) {
    return fail("hemis_requests", e, "HEMIS so'rovlari statistikasini yuklab bo'lmadi.");
  }
}

export async function loadFeatureFlags(): Promise<Loaded<FeatureFlagDto[]>> {
  try {
    return ok(await listFeatureFlags());
  } catch (e) {
    return fail("feature_flags", e, "Funksiya kalitlarini yuklab bo'lmadi.");
  }
}

/**
 * Foydalanuvchilar — REAL B3 servisi (`listUsers`, docs/API.md §5; scope: dekan — o'z fakulteti).
 * Server sahifalash: hozir birinchi 200 ta (Sprint 1 oxirida `?page` URL holati bilan).
 */
export async function loadUsers(actor: SessionContext, opts: { dev?: boolean } = {}): Promise<Loaded<{ items: UserDto[]; total: number }>> {
  try {
    return ok(await listUsers(actor, { page: 1, size: 200, sort: [], filter: opts.dev ? { dev: ["true"] } : {}, format: "json" }));
  } catch (e) {
    return fail("users", e, "Foydalanuvchilar ro'yxatini yuklab bo'lmadi.");
  }
}

/** Sinxronlash holati (`GET /api/v1/sync/status` servisi) — to'liq ko'rinish (`sync.run`/`integrations.read`). */
export async function loadSyncOverview(actor: SessionContext): Promise<Loaded<SyncOverviewDto>> {
  try {
    const [s, hemisEnabled] = await Promise.all([getSyncStatus(actor), isFeatureEnabled("integration.hemis")]);
    if (s.scope !== "full") return { ok: false, status: 403, message: "Sinxronlash tafsilotlarini ko'rish uchun ruxsat yo'q." };
    return ok({ ...s, hemisEnabled });
  } catch (e) {
    return fail("sync", e, "Sinxronlash holatini yuklab bo'lmadi.");
  }
}

/** Fakultetlar (rol doirasi uchun) — HEMIS'dan sinxronlangan `departments` (kind=faculty, faol), aktor doirasida. */
export async function loadFaculties(actor: SessionContext): Promise<Loaded<FacultyOption[]>> {
  try {
    const rows = await facultyOptions(actor, "users.manage");
    return ok(rows.map((r) => ({ id: r.id, label: r.name })));
  } catch (e) {
    return fail("faculties", e, "Fakultetlar ro'yxatini yuklab bo'lmadi.");
  }
}
