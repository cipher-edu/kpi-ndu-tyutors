/**
 * `hemisFetch` — BARCHA HEMIS chaqiruvlari shu funksiya orqali (BRIEF qoida 1). Boshqa joyda `fetch(HEMIS…)` taqiqlangan.
 *
 *  - Har urinish limitator ijarasi ichida (jarayonlararo 2 rps / 1 parallel).
 *  - 429 → circuit breaker (≥ 60 s, barcha jarayonlar) → (faqat `retry: "idempotent"`) pauzadan keyin backoff 1→2→4→8→16 s, max 5.
 *  - 5xx / timeout / tarmoq → backoff (faqat idempotent); 1 daqiqada 10 ta → 60 s pauza.
 *  - 4xx (401/403/422 …) qayta urinilmaydi. POST (login, token) HECH QACHON qayta yuborilmaydi.
 *  - `CAPTCHA` matni → CAPTCHA_REQUIRED (qayta urinilmaydi, pauza yo'q — bu login limiti).
 *  - `res.ok` emas → faqat `text()` ≤ 2 KB (xom matn foydalanuvchiga chiqmaydi); JSON emas → BAD_RESPONSE; ≤ 20 MB.
 *  - Har urinish `hemis_request_log` ga (endpoint tozalangan; token/sarlavha/tana yo'q).
 */
import "server-only";
import { db as defaultDb, type DB } from "../../db/client";
import { hemisRequestLog } from "../../db/schema/auth";
import { sanitizeEndpoint } from "../security/redact";
import { BACKOFF_MAX_ATTEMPTS, backoffDelayMs, parseRetryAfter } from "./backoff";
import { HemisError, isHemisError } from "./errors";
import { hemisLimiter, type HemisBucket, type HemisLimiter } from "./limiter";

const MAX_BODY_BYTES = 20 * 1024 * 1024;
const ERR_TEXT_BYTES = 2048;

export type HemisRequest = {
  bucket: HemisBucket;
  method?: "GET" | "POST" | "PUT" | "DELETE";
  url: string;
  headers?: Record<string, string>;
  /** string (form-urlencoded) yoki obyekt (JSON). */
  body?: string | Record<string, unknown>;
  timeoutMs?: number;
  /** "idempotent" — faqat GET uchun ruxsat; POST har doim "none". */
  retry?: "none" | "idempotent";
  /** Interaktiv so'rovlar (login, OAuth callback): navbatda shuncha ms dan ko'p kutmaydi → CIRCUIT_OPEN. */
  maxWaitMs?: number;
};

export type HemisDeps = {
  limiter?: HemisLimiter;
  db?: DB;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  backoffBaseMs?: number;
  /** Log yozish xatosi so'rovni buzmaydi. */
  log?: boolean;
};

export type HemisResponse<T = unknown> = { status: number; data: T };

function assertUrl(url: string): URL {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new HemisError("CONFIG", { message: "HEMIS URL noto'g'ri" });
  }
  if (u.protocol === "https:") return u;
  if (u.protocol === "http:" && process.env.HEMIS_ALLOW_HTTP === "1" && process.env.NODE_ENV !== "production") return u;
  throw new HemisError("CONFIG", { message: "HEMIS faqat https (dev mock: HEMIS_ALLOW_HTTP=1)" });
}

const isCaptcha = (s: string) => /captcha/i.test(s);

async function readLimitedText(res: Response, limit: number): Promise<string> {
  try {
    const t = await res.text();
    return t.slice(0, limit);
  } catch {
    return "";
  }
}

/** I-44: so'rov timeouti ≤ 30 s — limitator ijarasi (`leaseMs` 60 s) so'rov tugamasdan tugamasin (parallellik > 1 bo'lmasin). */
export const HEMIS_TIMEOUT_MAX_MS = 30_000;
const HEMIS_TIMEOUT_DEFAULT_MS = 15_000;

export function hemisTimeoutMs(requested?: number): number {
  const env = Number(process.env.HEMIS_TIMEOUT_MS);
  const v = requested ?? (Number.isFinite(env) && env > 0 ? env : HEMIS_TIMEOUT_DEFAULT_MS);
  return Math.min(HEMIS_TIMEOUT_MAX_MS, Math.max(1000, v));
}

export async function hemisFetch<T = unknown>(req: HemisRequest, deps: HemisDeps = {}): Promise<HemisResponse<T>> {
  const method = req.method ?? "GET";
  const u = assertUrl(req.url);
  const limiter = deps.limiter ?? hemisLimiter();
  const fetchImpl = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const timeoutMs = hemisTimeoutMs(req.timeoutMs);
  const canRetry = method === "GET" && req.retry === "idempotent";
  const maxAttempts = canRetry ? BACKOFF_MAX_ATTEMPTS : 1;
  const endpoint = sanitizeEndpoint(u.pathname + u.search);

  const headers: Record<string, string> = { Accept: "application/json", ...(req.headers ?? {}) };
  let body: string | undefined;
  if (typeof req.body === "string") body = req.body;
  else if (req.body) {
    body = JSON.stringify(req.body);
    headers["Content-Type"] ??= "application/json";
  }

  const writeLog = async (row: { status: number | null; ms: number; code?: string; attempt: number }) => {
    if (deps.log === false) return;
    try {
      await (deps.db ?? defaultDb).insert(hemisRequestLog).values({
        bucket: req.bucket,
        method,
        endpoint,
        status: row.status,
        durationMs: Math.round(row.ms),
        rateLimited: row.status === 429,
        errorCode: row.code ?? null,
        attempt: row.attempt,
      });
    } catch {
      /* jurnal xatosi so'rovni buzmaydi */
    }
  };

  let lastErr: HemisError | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (attempt > 1) await sleep(backoffDelayMs(attempt - 1, { baseMs: deps.backoffBaseMs }));
    // Pauza (429) bo'lsa acquire o'zi kutadi (yoki maxWaitMs → CIRCUIT_OPEN).
    const lease = await limiter.acquire({ maxWaitMs: req.maxWaitMs });
    const t0 = performance.now();
    let res: Response;
    try {
      res = await fetchImpl(u, { method, headers, body, signal: AbortSignal.timeout(timeoutMs), redirect: "manual", cache: "no-store" });
    } catch (e) {
      await lease.release();
      const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      const code = timeout ? "TIMEOUT" : "NETWORK";
      await writeLog({ status: null, ms: performance.now() - t0, code, attempt });
      await limiter.reportFailure();
      lastErr = new HemisError(code, { retryable: true });
      continue;
    }
    await lease.release();
    const ms = performance.now() - t0;

    if (res.status === 429) {
      const text = await readLimitedText(res, ERR_TEXT_BYTES);
      if (isCaptcha(text)) {
        await writeLog({ status: 429, ms, code: "CAPTCHA_REQUIRED", attempt });
        throw new HemisError("CAPTCHA_REQUIRED", { status: 429 });
      }
      const pause = await limiter.reportRateLimited(parseRetryAfter(res.headers.get("retry-after")));
      await writeLog({ status: 429, ms, code: "RATE_LIMITED", attempt });
      lastErr = new HemisError("RATE_LIMITED", { status: 429, retryable: true, retryAfterMs: pause });
      if (!canRetry) throw lastErr;
      continue;
    }
    if (res.status >= 500) {
      await readLimitedText(res, ERR_TEXT_BYTES);
      await writeLog({ status: res.status, ms, code: "SERVER_ERROR", attempt });
      await limiter.reportFailure();
      lastErr = new HemisError("SERVER_ERROR", { status: res.status, retryable: true });
      continue;
    }
    if (!res.ok) {
      const text = await readLimitedText(res, ERR_TEXT_BYTES);
      const code = isCaptcha(text) ? "CAPTCHA_REQUIRED" : res.status === 401 || res.status === 403 ? "UNAUTHORIZED" : "CLIENT_ERROR";
      await writeLog({ status: res.status, ms, code, attempt });
      throw new HemisError(code, { status: res.status });
    }
    const len = Number(res.headers.get("content-length") ?? 0);
    const ct = res.headers.get("content-type") ?? "";
    if (len > MAX_BODY_BYTES) {
      await writeLog({ status: res.status, ms, code: "BAD_RESPONSE", attempt });
      throw new HemisError("BAD_RESPONSE", { status: res.status });
    }
    // HEMIS ba'zi endpointlarda JSON'ni `text/html` bilan qaytaradi — content-type'ga emas, tarkibga qaraymiz.
    let data: unknown;
    try {
      const text = await res.text();
      if (text.length > MAX_BODY_BYTES) throw new Error("too large");
      try {
        data = JSON.parse(text);
      } catch {
        const t = text.trimStart();
        // Diagnostika: faqat yo'l, content-type, javob turi va uzunligi (tarkib/sir yo'q).
        console.warn(JSON.stringify({ level: "warn", event: "hemis.non_json", path: new URL(res.url || "http://x/").pathname, status: res.status, redirected: res.redirected, ct: ct.slice(0, 60), html: t.startsWith("<"), len: text.length }));
        throw new Error("not json");
      }
    } catch {
      await writeLog({ status: res.status, ms, code: "BAD_RESPONSE", attempt });
      throw new HemisError("BAD_RESPONSE", { status: res.status });
    }
    // 200 + CAPTCHA_REQUIRED (Tutor API `{ok:false, description:"CAPTCHA_REQUIRED"}`)
    if (data && typeof data === "object" && (data as { ok?: unknown }).ok === false) {
      const desc = String((data as { description?: unknown; error?: unknown }).description ?? "");
      if (isCaptcha(desc)) {
        await writeLog({ status: res.status, ms, code: "CAPTCHA_REQUIRED", attempt });
        throw new HemisError("CAPTCHA_REQUIRED", { status: res.status });
      }
    }
    await writeLog({ status: res.status, ms, attempt });
    return { status: res.status, data: data as T };
  }
  throw lastErr ?? new HemisError("NETWORK");
}

export { HemisError, isHemisError };
