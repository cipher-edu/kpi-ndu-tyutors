/** HEMIS client xatolari (§10.1): `HemisError(code, status, retryable)`. Xabar matnida token/PII/HEMIS xom javobi YO'Q. */
export type HemisErrorCode =
  | "RATE_LIMITED" // 429 (circuit breaker yoqildi)
  | "CIRCUIT_OPEN" // pauza davom etmoqda — so'rov HEMIS'ga yuborilmadi
  | "CAPTCHA_REQUIRED" // auth/login limiti — foydalanuvchiga OAuth taklif qilinadi
  | "UNAUTHORIZED" // 401/403 (token yaroqsiz) — qayta urinilmaydi
  | "CLIENT_ERROR" // boshqa 4xx (422 ...) — qayta urinilmaydi
  | "SERVER_ERROR" // 5xx
  | "TIMEOUT"
  | "NETWORK"
  | "BAD_RESPONSE" // JSON emas / juda katta / envelope xato
  | "CONFIG"; // noto'g'ri sozlama (http, base URL yo'q)

export class HemisError extends Error {
  readonly code: HemisErrorCode;
  readonly status: number | null;
  readonly retryable: boolean;
  /** RATE_LIMITED / CIRCUIT_OPEN uchun: qachon qayta urinish mumkin (ms). */
  readonly retryAfterMs?: number;

  constructor(code: HemisErrorCode, opts: { status?: number | null; retryable?: boolean; retryAfterMs?: number; message?: string } = {}) {
    super(opts.message ?? `HEMIS: ${code}${opts.status ? ` (${opts.status})` : ""}`);
    this.name = "HemisError";
    this.code = code;
    this.status = opts.status ?? null;
    this.retryable = opts.retryable ?? false;
    this.retryAfterMs = opts.retryAfterMs;
  }
}

export const isHemisError = (e: unknown): e is HemisError => e instanceof HemisError;
