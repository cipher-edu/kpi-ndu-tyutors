/**
 * Edge (middleware) va Node uchun umumiy konstantalar — bu faylga Node/DB importlari QO'SHILMASIN.
 * §4.5 / D-29: cookie `te_session` (prod: `__Host-te_session`), idle 8 soat, mutlaq 7 kun, local 2 soat, touch 5 daq.
 */
const MIN = 60_000;
const HOUR = 60 * MIN;

/** Secure cookie: har doim; faqat COOKIE_SECURE=0 (yoki "false") o'chiradi — dev http://127.0.0.1:3200 uchun. */
export function cookieSecure(): boolean {
  const v = process.env.COOKIE_SECURE?.trim().toLowerCase();
  return !(v === "0" || v === "false");
}

/**
 * Cookie nomi: SESSION_COOKIE_NAME (standart `te_session`). Secure yoqilgan bo'lsa `__Host-` prefiksi
 * (Path=/, Domain'siz, Secure — brauzer majburlaydi).
 */
export function sessionCookieName(): string {
  const v = process.env.SESSION_COOKIE_NAME?.trim();
  const base = v && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : "te_session";
  return cookieSecure() ? `__Host-${base}` : base;
}

/** 32 bayt base64url = 43 belgi. */
export const SESSION_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export const SESSION_IDLE_MS = 8 * HOUR;
export const SESSION_ABSOLUTE_MS = 7 * 24 * HOUR;
/** Favqulodda lokal kirish sessiyasi. */
export const SESSION_LOCAL_ABSOLUTE_MS = 2 * HOUR;
export const SESSION_TOUCH_MS = 5 * MIN;

/** OAuth state+PKCE cookie (§4.2). */
export const OAUTH_COOKIE = "te_oauth";
export const OAUTH_COOKIE_PATH = "/api/auth/hemis";
export const OAUTH_COOKIE_MAX_AGE_S = 600;

export const LOGIN_PATH = "/login";
export const PENDING_PATH = "/pending";
export const MAINTENANCE_PATH = "/maintenance";

/**
 * I-D01: Next middleware adapteri loopback host'larni (`127.0.0.1`, `[::1]`) `localhost`ga normallashtiradi va
 * Location host'i so'rov host'iga "teng" bo'lsa uni `localhost` bilan qayta yozadi. Shu sabab APP_ORIGIN loopback
 * bo'lsa (dev) middleware redirect'ni shu Node route'ga rewrite qiladi — u Location'ni APP_ORIGIN'dan o'zgarishsiz beradi.
 */
export const REDIRECT_BOUNCE_PATH = "/api/auth/redirect";
export const REDIRECT_TARGETS = { login: LOGIN_PATH, maintenance: MAINTENANCE_PATH } as const;
export type RedirectTarget = keyof typeof REDIRECT_TARGETS;

/** I-47: middleware sahifa so'roviga joriy yo'lni (pathname+search) shu sarlavhada uzatadi (mijoz qiymati o'chiriladi). */
export const NEXT_PATH_HEADER = "x-te-next";

/** Loopback host (Next `NextURL` ularni `localhost`ga aylantiradi). */
export function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === "localhost" || h === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(h);
}

/**
 * Redirect manzili: `APP_ORIGIN` origin'i + yo'l (APP_ORIGIN yo'q/noto'g'ri → `base`). Toza funksiya (Edge va Node).
 */
export function appRedirectUrl(path: string, base: string): URL {
  const raw = process.env.APP_ORIGIN?.trim();
  if (raw) {
    try {
      return new URL(path, new URL(raw).origin);
    } catch {
      /* noto'g'ri APP_ORIGIN — base'ga qaytamiz */
    }
  }
  return new URL(path, base);
}

/** /login?error= enum (§4.6). */
export const LOGIN_ERRORS = ["state", "denied", "oauth", "hemis_down", "foreign", "not_participant", "blocked", "rate"] as const;
export type LoginError = (typeof LOGIN_ERRORS)[number];

export const HEMIS_PORTALS = ["employee", "student"] as const;
export type HemisPortal = (typeof HEMIS_PORTALS)[number];

/** Callback yo'li — faqat APP_ORIGIN + shu yo'l (§0). Oxirida `/` yo'q, query yo'q. */
export const hemisCallbackPath = (portal: HemisPortal) => `/api/auth/hemis/${portal}/callback`;
