/**
 * B3 · Tipli ilova xatolari → HTTP status (ARCHITECTURE §9.1).
 * Servislar `AppError` tashlaydi; `toErrorResponse` uni `{ error: { code, message, fields?, requestId } }` ga aylantiradi.
 * Xabarlar mijozga ko'rsatiladi (o'zbekcha) — stack/SQL/ichki tafsilot hech qachon kirmaydi.
 * Bu fayl `server-only` emas: servislar, Server Actions va vitest bir xil ishlatadi.
 */

export type ErrorCode =
  | "VALIDATION"
  | "INVALID_TRANSITION"
  | "UNAUTHORIZED"
  | "INVALID_CREDENTIALS"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "RATE_LIMIT"
  | "HEMIS_CAPTCHA"
  | "HEMIS_UNAVAILABLE"
  | "MAINTENANCE"
  | "INTERNAL";

export const STATUS_BY_CODE: Readonly<Record<ErrorCode, number>> = {
  VALIDATION: 400,
  INVALID_TRANSITION: 400,
  UNAUTHORIZED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  RATE_LIMIT: 429,
  HEMIS_CAPTCHA: 429,
  HEMIS_UNAVAILABLE: 502,
  MAINTENANCE: 503,
  INTERNAL: 500,
};

export const ERROR_CODES = Object.keys(STATUS_BY_CODE) as ErrorCode[];

export function isErrorCode(v: unknown): v is ErrorCode {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(STATUS_BY_CODE, v);
}

export type FieldErrors = Record<string, string>;

/** 403 sababi (§9.1): funksiya o'chirilgan yoki davr yopilgan. */
export type ForbiddenReason = "feature_disabled" | "period_closed";

export type AppErrorOptions = {
  fields?: FieldErrors;
  /** Mijozga xavfsiz qo'shimcha ma'lumot (masalan `allowed`, `reason`, `currentVersion`). */
  details?: Record<string, unknown>;
  headers?: Record<string, string>;
  cause?: unknown;
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly fields?: FieldErrors;
  readonly details?: Record<string, unknown>;
  readonly headers?: Record<string, string>;

  constructor(code: ErrorCode, message: string, opts: AppErrorOptions = {}) {
    super(message, opts.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = new.target.name;
    this.code = code;
    this.fields = opts.fields;
    this.details = opts.details;
    this.headers = opts.headers;
  }

  get status(): number {
    return STATUS_BY_CODE[this.code];
  }
}

export class ValidationError extends AppError {
  constructor(message = "Ma'lumotlar noto'g'ri", fields?: FieldErrors) {
    super("VALIDATION", message, { fields });
  }
}

/** Holat mashinasi: ruxsat etilmagan o'tish (400) — `allowed[]` mijozga qaytadi (§8.1). */
export class InvalidTransitionError extends AppError {
  constructor(from: string, action: string, allowed: readonly string[], message?: string) {
    super("INVALID_TRANSITION", message ?? `"${from}" holatidan "${action}" amali mumkin emas`, {
      details: { from, action, allowed: [...allowed] },
    });
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Avval tizimga kiring") {
    super("UNAUTHORIZED", message);
  }
}

export class InvalidCredentialsError extends AppError {
  constructor(message = "Login yoki parol noto'g'ri") {
    super("INVALID_CREDENTIALS", message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Ruxsat yo'q", reason?: ForbiddenReason) {
    super("FORBIDDEN", message, reason ? { details: { reason } } : {});
  }
}

export class FeatureDisabledError extends ForbiddenError {
  constructor(message = "Bu funksiya o'chirilgan") {
    super(message, "feature_disabled");
  }
}

export class PeriodClosedError extends ForbiddenError {
  constructor(message = "Davr yopilgan — o'zgartirish mumkin emas") {
    super(message, "period_closed");
  }
}

/** Scope tashqarisidagi yozuv ham 404 (mavjudligini oshkor qilmaslik uchun, §9.1). */
export class NotFoundError extends AppError {
  constructor(message = "Topilmadi") {
    super("NOT_FOUND", message);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Yozuv boshqa foydalanuvchi tomonidan o'zgartirilgan", details?: Record<string, unknown>) {
    super("CONFLICT", message, { details });
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(message = "So'rov hajmi juda katta") {
    super("PAYLOAD_TOO_LARGE", message);
  }
}

export class UnsupportedMediaTypeError extends AppError {
  constructor(message = "So'rov turi qo'llab-quvvatlanmaydi") {
    super("UNSUPPORTED_MEDIA_TYPE", message);
  }
}

export class RateLimitError extends AppError {
  constructor(message = "So'rovlar juda ko'p, keyinroq urinib ko'ring", retryAfterSec?: number) {
    super("RATE_LIMIT", message, retryAfterSec ? { headers: { "Retry-After": String(Math.ceil(retryAfterSec)) } } : {});
  }
}

export class HemisCaptchaError extends AppError {
  constructor(message = "HEMIS qo'shimcha tekshiruv talab qilmoqda. \"HEMIS orqali kirish\" tugmasidan foydalaning") {
    super("HEMIS_CAPTCHA", message);
  }
}

export class HemisUnavailableError extends AppError {
  constructor(message = "HEMIS vaqtincha javob bermayapti, keyinroq urinib ko'ring", retryAfterSec?: number) {
    super("HEMIS_UNAVAILABLE", message, retryAfterSec ? { headers: { "Retry-After": String(Math.ceil(retryAfterSec)) } } : {});
  }
}

export class MaintenanceError extends AppError {
  constructor(message = "Tizimda texnik ishlar olib borilmoqda") {
    super("MAINTENANCE", message);
  }
}

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}

/** Ichki xatolar (HemisError va h.k.) kodlari → API kodi. Xabar mijozga chiqmaydi — standart o'zbekcha matn ishlatiladi. */
const HEMIS_CODE_MAP: Record<string, () => AppError> = {
  CAPTCHA_REQUIRED: () => new HemisCaptchaError(),
  RATE_LIMITED: () => new HemisUnavailableError(),
  CIRCUIT_OPEN: () => new HemisUnavailableError(),
  TIMEOUT: () => new HemisUnavailableError(),
  NETWORK: () => new HemisUnavailableError(),
  BAD_RESPONSE: () => new HemisUnavailableError(),
  UPSTREAM: () => new HemisUnavailableError(),
};

/**
 * Boshqa modullardan (B2 auth/rbac/hemis) kelgan, `AppError` bo'lmagan xatolarni duck-typing bilan moslash.
 * - `code` bizning lug'atdan bo'lsa → shu kod (xabar faqat string bo'lsa olinadi);
 * - `name === "HemisError"` → HEMIS_CAPTCHA / HEMIS_UNAVAILABLE (HEMIS xabari mijozga chiqmaydi);
 * - Postgres xatolari (23505/23503/22P02/40001/55P03) → 409/400 (SQL tafsilotisiz).
 * Noma'lum → null (chaqiruvchi 500 qaytaradi va serverda log qiladi).
 */
export function coerceAppError(e: unknown): AppError | null {
  if (e instanceof AppError) return e;
  if (e && typeof e === "object") {
    const o = e as { name?: unknown; code?: unknown; message?: unknown; retryAfterS?: unknown; reason?: unknown };
    if (o.name === "HemisError") {
      const mk = typeof o.code === "string" ? HEMIS_CODE_MAP[o.code] : undefined;
      return mk ? mk() : new HemisUnavailableError();
    }
    // B2 AuthError / rbac ForbiddenError, NotFoundError: `{ code, message, retryAfterS?, reason? }`; `LOCKED` → 429 RATE_LIMIT
    const code = o.code === "LOCKED" ? "RATE_LIMIT" : o.code;
    if (isErrorCode(code) && code !== "INTERNAL") {
      const msg = typeof o.message === "string" && o.message ? o.message : defaultMessage(code);
      const ra = typeof o.retryAfterS === "number" && o.retryAfterS > 0 ? Math.ceil(o.retryAfterS) : 0;
      return new AppError(code, msg, {
        ...(typeof o.reason === "string" ? { details: { reason: o.reason } } : {}),
        ...(ra ? { headers: { "Retry-After": String(ra) } } : {}),
      });
    }
  }
  switch (pgCode(e)) {
    case "23505":
      return new ConflictError("Bunday yozuv allaqachon mavjud");
    case "23503":
      return new ValidationError("Bog'langan yozuv topilmadi yoki ishlatilmoqda");
    case "23514":
      return new ValidationError("Qiymat cheklovga mos emas");
    case "22P02":
      return new ValidationError("Identifikator noto'g'ri");
    case "40001":
    case "40P01":
    case "55P03":
      return new ConflictError("Yozuv band, qayta urinib ko'ring");
    default:
      return null;
  }
}

function defaultMessage(code: ErrorCode): string {
  switch (code) {
    case "UNAUTHORIZED":
      return "Avval tizimga kiring";
    case "FORBIDDEN":
      return "Ruxsat yo'q";
    case "NOT_FOUND":
      return "Topilmadi";
    default:
      return "So'rov bajarilmadi";
  }
}

function pgCode(e: unknown): string | undefined {
  let cur: unknown = e;
  for (let i = 0; cur && i < 4; i++) {
    if (typeof cur === "object" && "code" in cur && typeof (cur as { code: unknown }).code === "string") {
      const c = (cur as { code: string }).code;
      if (/^[0-9A-Z]{5}$/.test(c)) return c;
    }
    cur = (cur as { cause?: unknown }).cause;
  }
  return undefined;
}
