/**
 * B3 · Route Handler o'ramlari (karvon uslubi).
 *
 * `route()`      — har qanday handler: X-Request-Id, params, AppError → `{error}` konverti, noma'lum xato → 500
 *                  (stack faqat server logida, sirlar redakt qilinadi), mutatsiyalarda Origin tekshiruvi (§9.1, §12).
 * `apiRoute()`   — `/api/v1/**`: sessiya majburiy (401; pending → 403). Sessiya — B2 `requireUser()`.
 * `publicRoute()`— `/api/v1/public/**` va `/api/health`: sessiyasiz.
 *
 * Ruxsat (`requirePermission`) va scope tekshiruvi — servis qatlamida (Server Action bilan bir xil yo'l, §2).
 */
import { randomUUID } from "node:crypto";
import type { SessionContext } from "../auth";
import { coerceAppError, ForbiddenError, UnauthorizedError } from "./errors";
import { redactSecrets } from "./redact";
import { NO_STORE, toErrorResponse } from "./response";
import { record5xx } from "../notify/counters";

export type Params = Record<string, string | string[]>;
export type RouteContext<P extends Params = Params> = { params: Promise<P> };

export type HandlerArgs<P extends Params> = {
  req: Request;
  params: P;
  requestId: string;
  url: URL;
};

export type RouteHandler<P extends Params> = (args: HandlerArgs<P>) => Promise<Response> | Response;
export type NextRouteHandler<P extends Params> = (req: Request, ctx: RouteContext<P>) => Promise<Response>;

export type RouteOptions = {
  /**
   * Mutatsiya (POST/PUT/PATCH/DELETE) uchun Origin tekshiruvi. Standart `true`.
   * Middleware (B2) ham tekshiradi — bu yerda chuqur himoya (defense in depth).
   */
  checkOrigin?: boolean;
};

const SAFE_ID = /^[A-Za-z0-9-]{8,64}$/;
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** So'rov ID: faqat o'z proksimizdan (TRUST_PROXY=1) yoki middleware qo'ygan xavfsiz qiymatni qabul qiladi. */
export function newRequestId(req?: Request): string {
  const incoming = req?.headers.get("x-request-id");
  return incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
}

/* ───────── Origin (CSRF, §9.1: `Origin === APP_ORIGIN`, aks holda 403) ───────── */

function normalizeOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

/** Ruxsat etilgan origin: `APP_ORIGIN` (sozlanmagan bo'lsa — so'rov URL'ining o'z origin'i; faqat dev). */
export function expectedOrigin(req: Request): string | null {
  return normalizeOrigin(process.env.APP_ORIGIN) ?? normalizeOrigin(req.url);
}

/** Origin (yo'q bo'lsa Referer) `APP_ORIGIN` ga teng bo'lishi shart. Ikkalasi ham yo'q → rad etiladi. */
export function isSameOrigin(req: Request): boolean {
  const expected = expectedOrigin(req);
  if (!expected) return false;
  const origin = req.headers.get("origin");
  if (origin && origin !== "null") return normalizeOrigin(origin) === expected;
  const referer = req.headers.get("referer");
  if (referer) return normalizeOrigin(referer) === expected;
  return false;
}

export function assertSameOrigin(req: Request): void {
  if (MUTATING.has(req.method.toUpperCase()) && !isSameOrigin(req)) {
    throw new ForbiddenError("So'rov manbasi ruxsat etilmagan");
  }
}

/* ───────── Xavfsiz server logi ───────── */

/** Yo'lni log uchun xavfsiz qiladi: so'rovnoma tokeni va boshqa uzun tasodifiy segmentlar yashiriladi. */
export function safePath(req: Request): string {
  try {
    const { pathname } = new URL(req.url);
    return pathname
      .replace(/(\/public\/surveys\/)[^/]+/, "$1:token")
      .split("/")
      .map((seg) => (seg.length >= 24 && /^[A-Za-z0-9_-]+$/.test(seg) && !/^[0-9a-f-]{36}$/i.test(seg) ? ":redacted" : seg))
      .join("/");
  } catch {
    return "";
  }
}

export function logServerError(requestId: string, req: Request, e: unknown): void {
  const err =
    e instanceof Error
      ? { name: e.name, message: redactSecrets(e.message).slice(0, 1000), stack: e.stack ? redactSecrets(e.stack).slice(0, 4000) : undefined }
      : { value: redactSecrets(String(e)).slice(0, 1000) };
  const line = JSON.stringify({ level: "error", time: new Date().toISOString(), requestId, method: req.method, path: safePath(req), err });
  if (typeof process !== "undefined" && process.stderr?.write) process.stderr.write(`[api] ${line}\n`);
}

function finalize(res: Response, requestId: string): Response {
  try {
    if (!res.headers.has("X-Request-Id")) res.headers.set("X-Request-Id", requestId);
    if (!res.headers.has("Cache-Control")) res.headers.set("Cache-Control", NO_STORE);
  } catch {
    /* o'zgarmas sarlavhalar (masalan Response.redirect) */
  }
  return res;
}

/**
 * Next.js route handlerini o'raydi: request id, params, Origin (mutatsiyada), xatolarni konvertga aylantirish.
 * Foydalanish: `export const GET = route(async ({ url }) => ok(...))`.
 */
export function route<P extends Params = Params>(handler: RouteHandler<P>, opts: RouteOptions = {}): NextRouteHandler<P> {
  const checkOrigin = opts.checkOrigin ?? true;
  return async function wrapped(req: Request, ctx: RouteContext<P>): Promise<Response> {
    const requestId = newRequestId(req);
    try {
      if (checkOrigin) assertSameOrigin(req);
      const params = ((await ctx?.params) ?? {}) as P;
      const res = await handler({ req, params, requestId, url: new URL(req.url) });
      return finalize(res, requestId);
    } catch (e) {
      if (!coerceAppError(e)) logServerError(requestId, req, e);
      const res = toErrorResponse(e, requestId);
      // D-121: monitoring — 5xx ko'payishi (oddiy jarayon ichidagi hisoblagich).
      if (res.status >= 500) record5xx();
      return res;
    }
  };
}

/* ───────── Sessiya (B2 bilan shartnoma) ───────── */

/**
 * Joriy foydalanuvchi = B2 `SessionContext` (`src/server/auth`: userId, grants, tutorId, user, …).
 * Servislar `requirePermission`/`scopeWhere` ni shu kontekst bilan o'zi chaqiradi.
 * (`import type` — runtime'da `server-only` modul yuklanmaydi.)
 */
export type HttpActor = SessionContext;

/** Sessiyani topadi; topilmasa `null` yoki B2 `AuthError` (→ 401/403 konverti). */
export type ActorResolver = (req: Request, requestId: string) => Promise<HttpActor | null>;

/** Standart: B2 `requireUser()` (cookie `te_session`; `pending` → 403 reason PENDING). Kechiktirilgan import. */
const defaultResolver: ActorResolver = async () => {
  const { requireUser } = await import("../auth");
  return requireUser();
};

let actorResolver: ActorResolver = defaultResolver;

/** Testlar uchun resolverni almashtirish; `null` — standartga qaytarish. */
export function configureActorResolver(fn: ActorResolver | null): void {
  actorResolver = fn ?? defaultResolver;
}

export async function resolveActor(req: Request, requestId: string): Promise<HttpActor> {
  const actor = await actorResolver(req, requestId);
  if (!actor) throw new UnauthorizedError();
  return actor;
}

export type ApiHandler<P extends Params> = (args: HandlerArgs<P> & { actor: HttpActor }) => Promise<Response> | Response;

/** `/api/v1/**` (sessiya majburiy). */
export function apiRoute<P extends Params = Params>(handler: ApiHandler<P>, opts: RouteOptions = {}): NextRouteHandler<P> {
  return route<P>(async (args) => handler({ ...args, actor: await resolveActor(args.req, args.requestId) }), opts);
}

/** `/api/v1/public/**`, `/api/health` (sessiyasiz). Rate-limit/token tekshiruvi handler ichida (B2 helperlari). */
export function publicRoute<P extends Params = Params>(handler: RouteHandler<P>, opts: RouteOptions = {}): NextRouteHandler<P> {
  return route<P>(handler, opts);
}
