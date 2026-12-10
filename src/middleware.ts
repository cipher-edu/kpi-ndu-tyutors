/**
 * Edge middleware (§12) — SKELET (Sprint 0, B2). DB'siz: faqat cookie mavjudligi/formati, Origin, yo'l qoidalari.
 * Haqiqiy sessiya tekshiruvi serverda: requireUser()/requirePermission()/requirePageUser() (`src/server/auth`).
 *
 * - Skaner yo'llari → 404.
 * - Har javobda `X-Request-Id` (+ xavfsizlik sarlavhalari: nosniff, Referrer-Policy, Permissions-Policy, X-Frame-Options; prod'da HSTS).
 * - Maintenance: `MAINTENANCE_MODE=1` → sahifalar /maintenance, API 503 (DB'dagi `app_settings.maintenance` — Sprint 3).
 * - Ochiq yo'llar: /login, /pending, /maintenance, /api/auth/hemis/**, /api/auth/tutor/login, /api/auth/login (flag — route o'zi 404),
 *   /s/*, /api/v1/public/*, /api/health, /api/auth/redirect (I-D01 ichki bounce).
 * - /api/** o'zgartiruvchi metodlar (ochiq yo'llar ham): Origin (yo'q bo'lsa Referer) = APP_ORIGIN, aks holda 403.
 * - /api/** (yopiq): cookie yo'q → 401 JSON. Sahifalar: cookie yo'q → 302 /login?next=.
 * TODO(B2, Sprint 3): CSP nonce (`form-action 'self' https://hemis.nspi.uz https://student.nspi.uz`, `frame-ancestors 'none'`).
 */
import { NextResponse, type NextRequest } from "next/server";
import {
  appRedirectUrl,
  cookieSecure,
  isLoopbackHost,
  LOGIN_PATH,
  MAINTENANCE_PATH,
  NEXT_PATH_HEADER,
  REDIRECT_BOUNCE_PATH,
  SESSION_TOKEN_RE,
  sessionCookieName,
  type RedirectTarget,
} from "./server/auth/constants";
import { originAllowed } from "./server/security/ip";
import { isScannerPath } from "./server/security/scanner";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isPublicPath(p: string): boolean {
  return (
    p === LOGIN_PATH ||
    p.startsWith(`${LOGIN_PATH}/`) ||
    p === "/pending" ||
    p === MAINTENANCE_PATH ||
    p.startsWith("/api/auth/hemis/") ||
    p === "/api/auth/tutor/login" ||
    p === "/api/auth/login" ||
    p.startsWith("/s/") ||
    p === "/api/v1/public" ||
    p.startsWith("/api/v1/public/") ||
    p === "/api/health" ||
    // I-D01: faqat APP_ORIGIN'ga (login/maintenance) redirect qiladi, `next` tozalanadi — ochiq bo'lishi xavfsiz.
    p === REDIRECT_BOUNCE_PATH ||
    // DEV-ONLY (D-61d): route'lar o'zi NODE_ENV + flag (DEV_INPROC_SYNC / DEV_LOGIN) + x-dev-token bilan himoyalangan, prod'da 404.
    (process.env.NODE_ENV === "development" && (p === "/api/dev/sync" || p === "/api/dev/login-as"))
  );
}

/** Maintenance paytida ham ochiq (superadmin favqulodda kirishi, health). */
function maintenanceExempt(p: string): boolean {
  return (
    p === MAINTENANCE_PATH ||
    p === "/api/health" ||
    p === "/api/auth/login" ||
    p === LOGIN_PATH ||
    p === REDIRECT_BOUNCE_PATH
  );
}

function requestId(req: NextRequest): string {
  const inc = req.headers.get("x-request-id");
  return inc && /^[A-Za-z0-9._-]{8,100}$/.test(inc) ? inc : crypto.randomUUID();
}

function withHeaders(res: NextResponse, id: string): NextResponse {
  res.headers.set("X-Request-Id", id);
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("Permissions-Policy", "geolocation=(self), camera=(), microphone=()");
  if (process.env.NODE_ENV === "production" && cookieSecure()) {
    res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  return res;
}

function jsonError(id: string, status: 401 | 403 | 404 | 503, code: string, message: string) {
  return withHeaders(
    NextResponse.json({ error: { code, message, requestId: id } }, { status, headers: { "Cache-Control": "no-store" } }),
    id,
  );
}

/**
 * I-D01: redirect manzili `APP_ORIGIN` dan (Next dev `nextUrl`ni `localhost`ga normallashtiradi → `te_oauth` cookie
 * 127.0.0.1 ↔ localhost orasida yo'qoladi → `error=state`). APP_ORIGIN yo'q/noto'g'ri bo'lsa — so'rov URL'i.
 */
export function redirectUrl(req: Request, path: string): URL {
  return appRedirectUrl(path, req.url);
}

/**
 * Login/maintenance redirect. APP_ORIGIN host'i loopback bo'lsa (dev), Next adapteri absolyut Location'ni
 * `localhost`ga qayta yozadi (NextURL normallashtiradi) — shuning uchun Node route'ga rewrite (`REDIRECT_BOUNCE_PATH`),
 * u Location'ni APP_ORIGIN'dan beradi. Boshqa host'larda (prod) — oddiy 307.
 */
function redirectTo(req: NextRequest, id: string, fwd: Headers, target: RedirectTarget, next?: string): NextResponse {
  const url = redirectUrl(req, target === "login" ? LOGIN_PATH : MAINTENANCE_PATH);
  if (next) url.searchParams.set("next", next);
  if (!isLoopbackHost(url.hostname)) return withHeaders(NextResponse.redirect(url), id);
  const bounce = new URL(REDIRECT_BOUNCE_PATH, req.url);
  bounce.searchParams.set("to", target);
  if (next) bounce.searchParams.set("next", next);
  return withHeaders(NextResponse.rewrite(bounce, { request: { headers: fwd } }), id);
}

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const id = requestId(req);

  if (isScannerPath(pathname)) {
    return withHeaders(new NextResponse("Not Found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } }), id);
  }

  const isApi = pathname.startsWith("/api/");

  // So'rov sarlavhasiga ham X-Request-Id (server log/audit bir xil id'ni oladi).
  const fwd = new Headers(req.headers);
  fwd.set("x-request-id", id);
  // I-47: sahifa RSC'si (requirePageUser) sessiya yaroqsiz bo'lsa ham `?next=` ni saqlay olsin. Mijoz qiymati hech qachon o'tmaydi.
  fwd.delete(NEXT_PATH_HEADER);
  if (!isApi) fwd.set(NEXT_PATH_HEADER, pathname + search);
  const pass = () => withHeaders(NextResponse.next({ request: { headers: fwd } }), id);

  if (process.env.MAINTENANCE_MODE === "1" && !maintenanceExempt(pathname)) {
    if (isApi) return jsonError(id, 503, "MAINTENANCE", "Texnik xizmat ko'rsatilmoqda");
    return redirectTo(req, id, fwd, "maintenance");
  }

  if (isApi && !SAFE_METHODS.has(req.method) && !originAllowed(req.headers, req.url)) {
    return jsonError(id, 403, "FORBIDDEN", "Origin tekshiruvidan o'tmadi");
  }

  if (isPublicPath(pathname)) return pass();

  const token = req.cookies.get(sessionCookieName())?.value;
  const hasSession = !!token && SESSION_TOKEN_RE.test(token);

  if (isApi) {
    if (!hasSession) return jsonError(id, 401, "UNAUTHORIZED", "Avval tizimga kiring");
    return pass();
  }

  if (!hasSession) {
    const next = pathname + search;
    return redirectTo(req, id, fwd, "login", next !== "/" ? next : undefined);
  }
  return pass();
}

export const config = {
  matcher: [
    "/api/:path*",
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|.*\\.(?:png|jpg|jpeg|gif|webp|avif|svg|ico|css|js|map|txt|woff2?)$).*)",
  ],
};
