/** Auth xatolari (§4.6, D-28). B3 http qatlami `code`/`status` ni `{ error: { code, message } }` ga aylantiradi. */
export type AuthErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "INVALID_CREDENTIALS"
  | "RATE_LIMIT"
  | "LOCKED"
  | "HEMIS_CAPTCHA"
  | "HEMIS_UNAVAILABLE";

const STATUS: Record<AuthErrorCode, number> = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  INVALID_CREDENTIALS: 401,
  RATE_LIMIT: 429,
  LOCKED: 429,
  HEMIS_CAPTCHA: 429,
  HEMIS_UNAVAILABLE: 502,
};

const MESSAGES: Record<AuthErrorCode, string> = {
  UNAUTHORIZED: "Avval tizimga kiring",
  FORBIDDEN: "Bu amal uchun ruxsat yo'q",
  INVALID_CREDENTIALS: "Login yoki parol noto'g'ri",
  RATE_LIMIT: "Urinishlar juda ko'p. Birozdan keyin qayta urining",
  LOCKED: "Hisob vaqtincha bloklangan",
  HEMIS_CAPTCHA: "HEMIS qo'shimcha tekshiruv so'ramoqda. HEMIS (OAuth) orqali kiring",
  HEMIS_UNAVAILABLE: "HEMIS vaqtincha javob bermayapti",
};

export class AuthError extends Error {
  readonly code: AuthErrorCode;
  readonly status: number;
  /** 429 uchun soniyalar. */
  readonly retryAfterS?: number;
  /** UI yo'naltirish uchun (masalan "PASSWORD_CHANGE_REQUIRED", "PENDING"). */
  readonly reason?: string;

  constructor(code: AuthErrorCode, opts: { message?: string; retryAfterS?: number; reason?: string } = {}) {
    super(opts.message ?? MESSAGES[code]);
    this.name = "AuthError";
    this.code = code;
    this.status = STATUS[code];
    this.retryAfterS = opts.retryAfterS;
    this.reason = opts.reason;
  }
}

export function isAuthError(e: unknown): e is AuthError {
  return e instanceof AuthError;
}
