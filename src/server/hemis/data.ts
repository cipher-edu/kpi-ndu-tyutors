/**
 * HEMIS Backend API (`/v1/data/*`) — FAQAT ma'lumot yuklash (worker/sync, B1). Kalit: `HEMIS_API_TOKEN` (D-03).
 * Sahifalar HEMIS'ni chaqirmaydi (BRIEF 2) — bu modulni faqat `src/server/sync/**` va settings (ulanish testi) chaqiradi.
 * Har sahifa — `hemisFetch` (yagona limitator), GET idempotent retry/backoff. `limit ≤ 200` clamp, `page` 1..pageCount.
 * `passport_*` maydonlari javobdan darhol olib tashlanadi (xotirada ham qolmaydi).
 */
import "server-only";
import { and, gte, like } from "drizzle-orm";
import { db as defaultDb } from "../../db/client";
import { hemisRequestLog } from "../../db/schema/auth";
import { getDataConfig } from "./config";
import { unwrapBackend, unwrapBackendList, type Pagination } from "./envelope";
import { HemisError } from "./errors";
import { hemisFetch, type HemisDeps } from "./http";

export const MAX_PAGE_LIMIT = 200;

export type DataResource =
  | "department-list"
  | "group-list"
  | "employee-list"
  | "student-list"
  | "specialty-list"
  | "attendance-list"
  | "student-gpa-list"
  | "student-certificate-list"
  | "student-count-by-shift"
  | "student-stats"
  | "version-info";

export type ListParams = Record<string, string | number | boolean | undefined | null> & {
  page?: number;
  limit?: number;
  /** Inkremental sinxron (BRIEF 3): unix soniya. */
  updated_at_from?: number;
};

export type ListPage = { items: Record<string, unknown>[]; pagination: Pagination };

const RESOURCE_RE = /^[a-z][a-z0-9-]{1,60}$/;

/** `passport_*` kalitlarini rekursiv olib tashlash. */
export function stripPassport<T>(v: T, depth = 0): T {
  if (depth > 5 || v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map((x) => stripPassport(x, depth + 1)) as T;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (/^passport_/i.test(k)) continue;
    out[k] = stripPassport(x, depth + 1);
  }
  return out as T;
}

export function clampLimit(n: number | undefined): number {
  const v = Math.floor(Number(n) || MAX_PAGE_LIMIT);
  return Math.min(MAX_PAGE_LIMIT, Math.max(1, v));
}

function buildUrl(baseUrl: string, resource: string, params: ListParams): string {
  if (!RESOURCE_RE.test(resource)) throw new HemisError("CONFIG", { message: "resurs nomi noto'g'ri" });
  const u = new URL(`${baseUrl}/v1/data/${resource}`);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    u.searchParams.set(k, String(v));
  }
  return u.toString();
}

/** Bitta sahifa. */
export async function fetchDataPage(resource: DataResource | string, params: ListParams = {}, deps: HemisDeps = {}): Promise<ListPage> {
  const cfg = await getDataConfig();
  const page = Math.max(1, Math.floor(Number(params.page) || 1));
  const url = buildUrl(cfg.baseUrl, resource, { ...params, page, limit: clampLimit(params.limit) });
  const r = await hemisFetch({ bucket: "backend", url, headers: { Authorization: `Bearer ${cfg.token}` }, retry: "idempotent" }, deps);
  const { items, pagination } = unwrapBackendList(r.data);
  return {
    items: items.filter((x): x is Record<string, unknown> => !!x && typeof x === "object").map((x) => stripPassport(x)),
    pagination,
  };
}

/**
 * Barcha sahifalar (sahifalar orasida limitator — har sahifa navbatga turadi). Xotira uchun generator:
 *   for await (const page of iterateDataPages("student-list", { updated_at_from })) { … }
 * `maxPages` — himoya (noto'g'ri pagination cheksiz aylanmasin).
 */
export async function* iterateDataPages(
  resource: DataResource | string,
  params: ListParams = {},
  deps: HemisDeps & { maxPages?: number } = {},
): AsyncGenerator<ListPage> {
  const maxPages = deps.maxPages ?? 10_000;
  let page = Math.max(1, Math.floor(Number(params.page) || 1));
  for (let i = 0; i < maxPages; i++) {
    const p = await fetchDataPage(resource, { ...params, page }, deps);
    yield p;
    if (p.items.length === 0 || page >= p.pagination.pageCount) return;
    page++;
  }
}

/** BRIEF 6: ulanish testi (`version-info`) 15 daqiqada ko'pi bilan 1 marta — B2 modulida majburlanadi (I-40). */
export const VERSION_INFO_TTL_MS = 15 * 60_000;

type VersionCache = { at: number; ok: true; value: unknown } | { at: number; ok: false; error: unknown };
let versionCache: VersionCache | null = null;

/** Test uchun. */
export function resetVersionInfoCache(): void {
  versionCache = null;
}

/**
 * Ulanish testi (Integratsiyalar): `version-info`. Natija (xato ham) 15 daq keshlanadi — takroriy chaqiruv HEMIS'ga bormaydi.
 * Jarayonlararo: boshqa jarayon 15 daq ichida chaqirgan bo'lsa (`hemis_request_log`) → `CIRCUIT_OPEN` (HEMIS'ga yuborilmaydi).
 */
export async function fetchVersionInfo(deps: HemisDeps & { now?: () => number } = {}): Promise<unknown> {
  const t = (deps.now ?? Date.now)();
  if (versionCache && t - versionCache.at < VERSION_INFO_TTL_MS) {
    if (versionCache.ok) return versionCache.value;
    throw versionCache.error;
  }
  const since = new Date(t - VERSION_INFO_TTL_MS);
  const [recent] = await (deps.db ?? defaultDb)
    .select({ at: hemisRequestLog.at })
    .from(hemisRequestLog)
    .where(and(like(hemisRequestLog.endpoint, "%/version-info%"), gte(hemisRequestLog.at, since)))
    .orderBy(hemisRequestLog.at)
    .limit(1);
  if (recent) {
    throw new HemisError("CIRCUIT_OPEN", { retryAfterMs: Math.max(1000, new Date(recent.at).getTime() + VERSION_INFO_TTL_MS - t) });
  }
  try {
    const cfg = await getDataConfig();
    const r = await hemisFetch(
      { bucket: "backend", url: buildUrl(cfg.baseUrl, "version-info", {}), headers: { Authorization: `Bearer ${cfg.token}` }, retry: "none", maxWaitMs: 10_000 },
      deps,
    );
    const value = stripPassport(unwrapBackend(r.data));
    versionCache = { at: t, ok: true, value };
    return value;
  } catch (e) {
    versionCache = { at: t, ok: false, error: e };
    throw e;
  }
}
