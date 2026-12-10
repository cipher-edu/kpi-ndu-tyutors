/**
 * B1 — HEMIS Backend API manbasi sinxronlash uchun. BARCHA so'rovlar B2 `hemisFetch` orqali
 * (yagona jarayonlararo limitator, 429 → circuit breaker, backoff, `hemis_request_log`) — bu yerda `fetch` YO'Q.
 *
 * Token va base URL — B2 `getDataConfig()` (D-69 (1), I-37): token DB `integration_secrets['hemis.api_token']` > env
 * `HEMIS_API_TOKEN` (D-05), base URL — env `HEMIS_API_BASE_URL` (D-62). Bu modul `process.env` ni o'zi O'QIMAYDI.
 * Konfiguratsiya har manba (= har run) uchun bir marta o'qiladi; qiymatlar logga/xatoga yozilmaydi.
 * D-69 (3): B2 `fetchDataPage(..., { keepPinfl: true })` paydo bo'lgach `listPage` ichi unga almashtiriladi
 * (hozir `passport_*` B1 resurs handlerlarida xotirada HMAC + `tutor_pin` uchun ishlatiladi, DB/log'ga yozilmaydi).
 */
import "server-only";
import { getDataConfig, type DataConfig } from "../hemis/config";
import { hemisFetch, HemisError, type HemisDeps } from "../hemis/http";
import { PAGE_LIMIT } from "./types";

export type DataEndpoint =
  | "department-list"
  | "group-list"
  | "employee-list"
  | "student-list"
  | "classifier-list"
  | "student-meta-log-list"
  | "student-gpa-list"
  | "student-absence-count-list"
  | "attendance-stat"
  | "contract-list";

/** `attributes` — faqat `contract-list` (kalit → yorliq); sinxron faqat KALIT nomlarini ishlatadi. */
export type HemisPage = { items: unknown[]; page: number; pageCount: number; totalCount: number; attributes?: unknown };
export type QueryParams = Record<string, string | number | undefined>;

export interface HemisDataSource {
  /** `/v1/data/version-info` — har run boshida ulanish tekshiruvi (401/403 → UNAUTHORIZED). */
  versionInfo(): Promise<unknown>;
  /** Bitta sahifa (`limit` ≤ 200). */
  listPage(endpoint: DataEndpoint, params: QueryParams, page: number): Promise<HemisPage>;
}

export type DataSourceOptions = {
  /** Testlar uchun override; berilmasa — `getDataConfig()` (DB > env). */
  baseUrl?: string;
  token?: string;
  /** Testlar: konfiguratsiya manbasini almashtirish (standart — B2 `getDataConfig`). */
  loadConfig?: () => Promise<DataConfig>;
  /** Testlar: alohida limitator/fetch (baribir `hemisFetch` ichida). */
  deps?: HemisDeps;
};

type BackendEnvelope = { success?: unknown; error?: unknown; data?: unknown; result?: unknown };

function unwrap(body: unknown): unknown {
  const env = body as BackendEnvelope | null;
  if (!env || typeof env !== "object" || env.success !== true) {
    throw new HemisError("BAD_RESPONSE", { message: "HEMIS: envelope success!=true" });
  }
  // ba'zi statistika endpointlari (`student-absence-count-list`) javobni `result` ichida beradi
  return env.data ?? env.result;
}

function toPage(data: unknown, page: number): HemisPage {
  type Pg = { pageCount?: unknown; totalCount?: unknown; page?: unknown };
  // OpenAPI `data` ni massiv deb yozadi, amalda obyekt — ikkalasi qabul
  const d = (Array.isArray(data) ? data[0] : data) as { items?: unknown; pagination?: Pg | Pg[]; attributes?: unknown } | null;
  if (!d || !Array.isArray(d.items)) throw new HemisError("BAD_RESPONSE", { message: "HEMIS: data.items yo'q" });
  // OpenAPI `pagination` ni massiv deb yozadi, amalda obyekt — ikkalasi qabul
  const pg = Array.isArray(d.pagination) ? d.pagination[0] : d.pagination;
  const pageCount = Number(pg?.pageCount);
  const totalCount = Number(pg?.totalCount);
  return {
    items: d.items,
    page,
    pageCount: Number.isInteger(pageCount) && pageCount >= 1 ? pageCount : 1,
    totalCount: Number.isFinite(totalCount) ? totalCount : d.items.length,
    ...(d.attributes !== undefined ? { attributes: d.attributes } : {}),
  };
}

export function createHemisDataSource(opts: DataSourceOptions = {}): HemisDataSource {
  const load = opts.loadConfig ?? getDataConfig;
  let cfgP: Promise<DataConfig> | null = null;
  const config = (): Promise<DataConfig> => {
    if (opts.baseUrl && opts.token) return Promise.resolve({ baseUrl: opts.baseUrl, token: opts.token });
    // muvaffaqiyatli natija keshlanadi (run davomida bitta DB o'qish); xato keshlanmaydi
    cfgP ??= load().then(
      (c) => ({ baseUrl: opts.baseUrl ?? c.baseUrl, token: opts.token ?? c.token }),
      (e: unknown) => {
        cfgP = null;
        throw e;
      },
    );
    return cfgP;
  };

  async function get(path: string, params: QueryParams): Promise<unknown> {
    const cfg = await config();
    const base = cfg.baseUrl.replace(/\/+$/, "");
    if (!base) throw new HemisError("CONFIG", { message: "HEMIS_API_BASE_URL o'rnatilmagan" });
    if (!cfg.token) throw new HemisError("CONFIG", { message: "HEMIS API token sozlanmagan" });
    const u = new URL(`${base}/v1/data/${path}`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") u.searchParams.set(k, String(v));
    const r = await hemisFetch({ bucket: "backend", url: u.toString(), headers: { Authorization: `Bearer ${cfg.token}` }, retry: "idempotent" }, opts.deps);
    return unwrap(r.data);
  }

  return {
    versionInfo: () => get("version-info", {}),
    async listPage(endpoint, params, page) {
      const data = await get(endpoint, { ...params, limit: PAGE_LIMIT, page });
      return toPage(data, page);
    },
  };
}
