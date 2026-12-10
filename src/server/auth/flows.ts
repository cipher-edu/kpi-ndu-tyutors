/**
 * `/api/auth/*` oqimlari (§4.1–4.4, §12, BRIEF 5). Next `cookies()`siz — faqat `Request` bilan ishlaydi (test qilinadi).
 * Route fayllari (`src/app/api/auth/**`) shu funksiyalarni chaqiradi.
 *
 * Xavfsizlik:
 *  - OAuth: state + PKCE (`te_oauth` seal, 10 daq), cookie callback'da DARHOL o'chadi, portal yo'l ↔ cookie, timingSafeEqual;
 *    `university_id` tekshiruvi; HEMIS access token saqlanmaydi; callback `Referrer-Policy: no-referrer`.
 *  - Tyutor login (I-36, D-60): HEMIS'dan OLDIN atomar rezervatsiya — login 5/15, IP 8/10, GLOBAL 6/10 daq,
 *    login bo'yicha single-flight, xato oldindan "pending"; xato login QAYTA YUBORILMAYDI;
 *    CAPTCHA → HEMIS_CAPTCHA + tyutor login 15 daq GLOBAL pauza + ogohlantirish (audit + security_incidents + log).
 *  - Favqulodda login: faqat EMERGENCY_LOGIN_ENABLED=1 (aks holda 404), IP allowlist, IP 5/15 daq, 5 xato → 15 daq qulf.
 *  - Token/parol hech qachon log/audit/javob/URL'da emas.
 */
import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { tutors } from "../../db/schema/people";
import { applyTutorApiGroups } from "../org/tutor-link";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "../../db/client";
import { hemisTutorTokens, securityIncidents, userRoles, users } from "../../db/schema/auth";
import { completeOAuthCode, getOAuthConfig, buildAuthorizeUrl, randomToken, universityId } from "../hemis";
import { isHemisError, type HemisError } from "../hemis/errors";
import type { HemisDeps } from "../hemis/http";
import { tutorLogin, tutorLogout, tutorProfile, tutorTokenExpiry } from "../hemis/tutor";
import { hasPermission, permissionsOf, ROLE_LABELS } from "../rbac";
import { appOrigin, ipFromHeaders } from "../security/ip";
import {
  RATE_RULES,
  hitRateLimit,
  pauseTutorLogin,
  reserveTutorLoginAttempt,
  settleTutorLogin,
  TUTOR_LOGIN_PAUSE_MS,
} from "../security/rate-limit";
import { open, seal } from "../security/secret-box";
import { isFeatureEnabled } from "../settings";
import { writeAudit } from "./audit";
import { HEMIS_PORTALS, LOGIN_PATH, OAUTH_COOKIE, PENDING_PATH, sessionCookieName, type HemisPortal, type LoginError } from "./constants";
import { AuthError } from "./errors";
import { bootstrapFirstSuperadmin, linkOAuthEmployee, linkTutor, normalizeLogin } from "./identity";
import { clearedOAuthStateCookie, oauthStateCookie, sealOAuthState, verifyOAuthState } from "./oauth-state";
import { verifyPassword } from "./password";
import { safeNextPath } from "./redirect";
import {
  clearedSessionCookie,
  createSession,
  loadGrants,
  revokeAllUserSessions,
  revokeSessionToken,
  sessionCookie,
  validateSessionToken,
  type SessionContext,
} from "./session";
import { issueSurveyCookie } from "./survey-cookie";

const DEFAULT_NEXT = "/dashboard";
const TUTOR_HOME = "/me";

/* ───────── test uchun HEMIS bog'liqliklari (limitator, fetch) ───────── */
let hemisDeps: HemisDeps = {};
export function configureAuthHemisDeps(d: HemisDeps | null): void {
  hemisDeps = d ?? {};
}

/* ───────── yordamchilar ───────── */

export function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.get("cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function clientInfo(req: Request) {
  return {
    ip: ipFromHeaders(req.headers),
    userAgent: req.headers.get("user-agent")?.slice(0, 300) ?? null,
    requestId: req.headers.get("x-request-id"),
  };
}

function absolute(req: Request, path: string): URL {
  return new URL(path, appOrigin(req.url) ?? new URL(req.url).origin);
}

const NO_STORE = "no-store, private";

function redirectTo(req: Request, path: string): NextResponse {
  const res = NextResponse.redirect(absolute(req, path), 302);
  res.headers.set("Cache-Control", NO_STORE);
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}

function loginError(req: Request, error: LoginError): NextResponse {
  return redirectTo(req, `${LOGIN_PATH}?error=${error}`);
}

/** §9.1: JSON xatoda `requestId` (middleware `x-request-id`). */
function notFound(req?: Request): NextResponse {
  const requestId = req?.headers.get("x-request-id") ?? null;
  return NextResponse.json(
    { error: { code: "NOT_FOUND", message: "Topilmadi", ...(requestId ? { requestId } : {}) } },
    { status: 404, headers: { "Cache-Control": NO_STORE, ...(requestId ? { "X-Request-Id": requestId } : {}) } },
  );
}

function parsePortal(v: unknown): HemisPortal | null {
  return typeof v === "string" && (HEMIS_PORTALS as readonly string[]).includes(v) ? (v as HemisPortal) : null;
}

/** HEMIS xatosi → /login?error= (xom matn chiqmaydi). */
function hemisLoginError(e: HemisError): LoginError {
  switch (e.code) {
    case "UNAUTHORIZED":
    case "CLIENT_ERROR":
    case "BAD_RESPONSE":
    case "CONFIG":
      return "oauth";
    default:
      return "hemis_down";
  }
}

/** Sessiya cookie'sidan joriy sessiya (Request bo'yicha). */
export async function sessionFromRequest(req: Request): Promise<SessionContext | null> {
  return validateSessionToken(readCookie(req, sessionCookieName()));
}

/* ───────── GET /api/auth/hemis/{portal}/start ───────── */

export async function oauthStart(req: Request, portalParam: unknown): Promise<Response> {
  const portal = parsePortal(portalParam);
  if (!portal) return notFound(req);
  if (portal === "student" && !(await isFeatureEnabled("surveys.student_oauth"))) return notFound(req);
  const { ip } = clientInfo(req);
  const rl = await hitRateLimit(RATE_RULES.oauthIp, ip);
  if (rl.limited) return loginError(req, "rate");
  let cfg;
  try {
    cfg = await getOAuthConfig(portal);
  } catch {
    return loginError(req, "oauth");
  }
  const url = new URL(req.url);
  const fallback = portal === "student" ? "/s" : DEFAULT_NEXT;
  const next = safeNextPath(url.searchParams.get("next"), fallback);
  const state = randomToken(32);
  const verifier = randomToken(48);
  const res = NextResponse.redirect(buildAuthorizeUrl(cfg, state, verifier), 302);
  res.headers.set("Cache-Control", NO_STORE);
  res.headers.set("Referrer-Policy", "no-referrer");
  res.cookies.set(oauthStateCookie(sealOAuthState({ state, verifier, portal, next, iat: Date.now() })));
  return res;
}

/* ───────── GET /api/auth/hemis/{portal}/callback ───────── */

export async function oauthCallback(req: Request, portalParam: unknown): Promise<Response> {
  const portal = parsePortal(portalParam);
  if (!portal) return notFound(req);
  const res = await oauthCallbackInner(req, portal);
  // Cookie har qanday natijada o'chiriladi (bir martalik).
  res.cookies.set(clearedOAuthStateCookie());
  return res;
}

async function oauthCallbackInner(req: Request, portal: HemisPortal): Promise<NextResponse> {
  const info = clientInfo(req);
  const rl = await hitRateLimit(RATE_RULES.oauthIp, info.ip);
  if (rl.limited) return loginError(req, "rate");
  const url = new URL(req.url);
  const check = verifyOAuthState(readCookie(req, OAUTH_COOKIE), portal, url.searchParams.get("state"));
  if (!check.ok) {
    console.warn(JSON.stringify({ level: "warn", event: "auth.oauth_callback_failed", portal, step: "state", reason: check.reason }));
    await writeAudit({ action: "auth.oauth_state_failed", entity: "auth", after: { portal, reason: check.reason }, ...info });
    return loginError(req, "state");
  }
  if (url.searchParams.get("error")) return loginError(req, "denied");
  const code = url.searchParams.get("code");
  if (!code || code.length > 2048) return loginError(req, "state");

  let user;
  try {
    user = await completeOAuthCode(portal, code, check.payload.verifier, hemisDeps);
  } catch (e) {
    if (isHemisError(e)) {
      console.warn(JSON.stringify({ level: "warn", event: "auth.oauth_callback_failed", portal, step: "code_exchange", code: e.code, status: (e as { status?: number }).status ?? null }));
      return loginError(req, hemisLoginError(e));
    }
    throw e;
  }
  if (user.type && user.type !== portal) {
    console.warn(JSON.stringify({ level: "warn", event: "auth.oauth_callback_failed", portal, step: "user_type", got: String(user.type ?? null) }));
    return loginError(req, "oauth");
  }
  let uni: number | null;
  try {
    uni = universityId();
  } catch {
    return loginError(req, "oauth");
  }
  if (uni !== null && user.university_id !== uni) {
    await writeAudit({ action: "auth.login_foreign", entity: "auth", after: { portal, universityId: user.university_id ?? null }, ...info });
    return loginError(req, "foreign");
  }

  if (portal === "student") {
    let cookie;
    try {
      cookie = issueSurveyCookie(user.id, (user.groups ?? []).map((g) => g.id));
    } catch {
      return loginError(req, "oauth");
    }
    const next = check.payload.next.startsWith("/s/") || check.payload.next === "/s" ? check.payload.next : "/s";
    const res = redirectTo(req, next);
    res.cookies.set(cookie);
    return res;
  }

  let link = await linkOAuthEmployee(user);
  if (link.kind === "not_participant") {
    const boot = await bootstrapFirstSuperadmin(user);
    if (boot) {
      link = boot;
      await writeAudit({ action: "auth.bootstrap_superadmin", entity: "user", entityId: boot.kind === "ok" ? boot.userId : null, after: { method: "oauth_employee" }, ...info });
    }
  }
  if (link.kind === "not_participant") {
    await writeAudit({ action: "auth.login_rejected", entity: "auth", after: { method: "oauth_employee", reason: "not_participant" }, ...info });
    return loginError(req, "not_participant");
  }
  if (link.kind === "blocked") {
    await writeAudit({ action: "auth.login_rejected", entity: "user", entityId: link.userId, actorUserId: link.userId, after: { reason: "blocked" }, ...info });
    return loginError(req, "blocked");
  }
  const s = await createSession(link.userId, "oauth_employee", info, { replaceToken: readCookie(req, sessionCookieName()) });
  await db.update(users).set({ lastLoginIp: info.ip.slice(0, 64) }).where(eq(users.id, link.userId));
  await writeAudit({
    action: link.created ? "auth.user_pending_created" : "auth.login",
    entity: "user",
    entityId: link.userId,
    actorUserId: link.userId,
    after: { method: "oauth_employee", status: link.status },
    ...info,
  });
  const res = redirectTo(req, await landingPath(link.userId, link.status, check.payload.next));
  res.cookies.set(sessionCookie(s.token, s.expiresAt));
  return res;
}

async function landingPath(userId: string, status: string, next: string): Promise<string> {
  if (status !== "active") return PENDING_PATH;
  if (next !== DEFAULT_NEXT) return next;
  const grants = await loadGrants(userId);
  return !hasPermission({ grants }, "dashboard.read") && grants.some((g) => g.role === "tutor") ? TUTOR_HOME : DEFAULT_NEXT;
}

/* ───────── POST /api/auth/tutor/login ───────── */

const credSchema = z.object({
  login: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(256),
});

async function readCreds(req: Request): Promise<z.infer<typeof credSchema>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new AuthError("INVALID_CREDENTIALS");
  }
  const r = credSchema.safeParse(body);
  if (!r.success) throw new AuthError("INVALID_CREDENTIALS");
  return r.data;
}

const retryS = (ms: number) => Math.max(1, Math.ceil(ms / 1000));

export async function tutorPasswordLogin(req: Request): Promise<Response> {
  const info = clientInfo(req);
  const { login: rawLogin, password } = await readCreds(req);
  const login = normalizeLogin(rawLogin);

  // BRIEF 5 / D-60 (I-36): avval IP bo'yicha barcha urinishlar, so'ng ATOMAR rezervatsiya — oshsa HEMIS'ga UMUMAN yuborilmaydi.
  const all = await hitRateLimit(RATE_RULES.tutorLoginIp, info.ip);
  if (all.limited) throw new AuthError("RATE_LIMIT", { retryAfterS: retryS(all.retryAfterMs), reason: "USE_OAUTH" });
  const rsv = await reserveTutorLoginAttempt(login, info.ip);
  if (!rsv.ok) {
    if (rsv.reason === "PAUSED") throw new AuthError("HEMIS_CAPTCHA", { retryAfterS: retryS(rsv.retryAfterMs), reason: "USE_OAUTH" });
    if (rsv.reason === "IN_PROGRESS") throw new AuthError("RATE_LIMIT", { retryAfterS: retryS(rsv.retryAfterMs), reason: "IN_PROGRESS" });
    await writeAudit({ action: "auth.login_locked", entity: "auth", after: { method: "tutor", login, scope: rsv.reason.toLowerCase() }, ...info });
    throw new AuthError("RATE_LIMIT", { retryAfterS: retryS(rsv.retryAfterMs), reason: "USE_OAUTH" });
  }

  let tokens;
  try {
    tokens = await tutorLogin(login, password, hemisDeps);
  } catch (e) {
    if (!isHemisError(e)) {
      await settleTutorLogin(rsv, "neutral");
      throw e;
    }
    if (e.code === "UNAUTHORIZED" || e.code === "CLIENT_ERROR") {
      await settleTutorLogin(rsv, "failure");
      await writeAudit({ action: "auth.login_failed", entity: "auth", after: { method: "tutor", login }, ...info });
      throw new AuthError("INVALID_CREDENTIALS");
    }
    if (e.code === "CAPTCHA_REQUIRED") {
      await settleTutorLogin(rsv, "failure");
      await onHemisCaptcha(info);
      throw new AuthError("HEMIS_CAPTCHA", { retryAfterS: retryS(TUTOR_LOGIN_PAUSE_MS), reason: "USE_OAUTH" });
    }
    await settleTutorLogin(rsv, "neutral");
    throw new AuthError("HEMIS_UNAVAILABLE", { retryAfterS: e.retryAfterMs ? retryS(e.retryAfterMs) : undefined });
  }
  // Parol HEMIS'da to'g'ri — pending xato o'chadi, login hisoblagichi tozalanadi.
  await settleTutorLogin(rsv, "success", login);

  let profile;
  try {
    profile = await tutorProfile(tokens.token, { ...hemisDeps, subject: login });
  } catch (e) {
    if (!isHemisError(e)) throw e;
    throw new AuthError("HEMIS_UNAVAILABLE");
  }

  const link = await linkTutor(profile, login);
  if (link.kind === "not_participant") {
    await tutorLogout(tokens.token, { ...hemisDeps, subject: login });
    await writeAudit({ action: "auth.login_rejected", entity: "auth", after: { method: "tutor", reason: "not_participant", login }, ...info });
    throw new AuthError("FORBIDDEN", { reason: "NOT_PARTICIPANT", message: "Siz tizim ishtirokchilari ro'yxatida yo'qsiz. Admin bilan bog'laning" });
  }
  if (link.kind === "blocked") {
    await tutorLogout(tokens.token, { ...hemisDeps, subject: login });
    throw new AuthError("FORBIDDEN", { reason: "BLOCKED", message: "Hisobingiz bloklangan" });
  }
  // D-67: tyutorning HEMIS guruhlari → tutor_groups + guruh talabalari → tutor_students (faqat DB, HEMIS'ga qo'shimcha so'rov yo'q)
  try {
    const [tr] = await db.select({ id: tutors.id }).from(tutors).where(eq(tutors.hemisTutorId, profile.tutor.id)).limit(1);
    if (tr) {
      const r = await applyTutorApiGroups(tr.id, profile.groups.map((g) => Number(g.id)));
      console.info(JSON.stringify({ level: "info", event: "auth.tutor_groups_linked", groups: r.groups, students: r.students, requestId: info.requestId }));
    }
  } catch (e) {
    console.error(JSON.stringify({ level: "error", event: "auth.tutor_groups_link_failed", error: e instanceof Error ? e.name : "unknown", requestId: info.requestId }));
  }
  const now = new Date();
  const aad = `tutor_token:${link.userId}`;
  const sealed = {
    tokenSealed: seal(tokens.token, aad),
    refreshSealed: tokens.refresh_token ? seal(tokens.refresh_token, `${aad}:refresh`) : null,
    expiresAt: tutorTokenExpiry(tokens.token, now.getTime()),
    lastError: null,
  };
  await db
    .insert(hemisTutorTokens)
    .values({ userId: link.userId, ...sealed })
    .onConflictDoUpdate({ target: hemisTutorTokens.userId, set: { ...sealed, updatedAt: now } });

  if (link.roleChanged && !link.created) await revokeAllUserSessions(link.userId);
  const s = await createSession(link.userId, "tutor", info, { replaceToken: readCookie(req, sessionCookieName()) });
  await db.update(users).set({ lastLoginIp: info.ip.slice(0, 64), lastLoginAt: now }).where(eq(users.id, link.userId));
  await writeAudit({
    action: "auth.login",
    entity: "user",
    entityId: link.userId,
    actorUserId: link.userId,
    after: { method: "tutor", status: link.status, roleChanged: link.roleChanged, groups: profile.groups.length },
    ...info,
  });
  const redirect = link.status === "active" ? TUTOR_HOME : PENDING_PATH;
  const res = NextResponse.json({ data: { redirect, status: link.status } }, { headers: { "Cache-Control": NO_STORE } });
  res.cookies.set(sessionCookie(s.token, s.expiresAt));
  return res;
}

/** CAPTCHA (D-60): tyutor login 15 daq global pauza + admin ogohlantirishi. Parol/login logga chiqmaydi. */
async function onHemisCaptcha(info: ReturnType<typeof clientInfo>): Promise<void> {
  await pauseTutorLogin();
  console.error(JSON.stringify({ level: "error", event: "auth.tutor_login_paused", reason: "HEMIS_CAPTCHA", pauseMs: TUTOR_LOGIN_PAUSE_MS, requestId: info.requestId }));
  await writeAudit({ action: "auth.tutor_login_paused", entity: "auth", after: { reason: "HEMIS_CAPTCHA", pauseMin: TUTOR_LOGIN_PAUSE_MS / 60_000 }, ...info });
  try {
    await db.insert(securityIncidents).values({ ip: info.ip.slice(0, 64), kind: "hemis_captcha", path: "/api/auth/tutor/login", userAgent: info.userAgent, blocked: true });
  } catch {
    /* ogohlantirish yozuvi login javobini buzmaydi */
  }
}

/* ───────── POST /api/auth/login (favqulodda) ───────── */

const EMERGENCY_MAX_FAILS = 5;
const EMERGENCY_LOCK_MS = 15 * 60_000;

export function emergencyLoginEnabled(): boolean {
  return process.env.EMERGENCY_LOGIN_ENABLED === "1";
}

function ipAllowed(ip: string): boolean {
  const list = (process.env.ADMIN_IP_ALLOWLIST ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length === 0 || list.includes(ip);
}

export async function emergencyLogin(req: Request): Promise<Response> {
  if (!emergencyLoginEnabled()) return notFound(req);
  const info = clientInfo(req);
  if (!ipAllowed(info.ip)) return notFound(req);
  const rl = await hitRateLimit(RATE_RULES.emergencyIp, info.ip);
  if (rl.limited) throw new AuthError("RATE_LIMIT", { retryAfterS: retryS(rl.retryAfterMs) });
  const { login: rawLogin, password } = await readCreds(req);
  const login = normalizeLogin(rawLogin);
  const now = new Date();

  const [u] = await db
    .select({
      id: users.id,
      status: users.status,
      hash: users.localPasswordHash,
      failed: users.failedLogins,
      lockedUntil: users.lockedUntil,
      mustChange: users.mustChangePassword,
    })
    .from(users)
    .where(eq(users.login, login))
    .limit(1);
  if (u?.lockedUntil && u.lockedUntil.getTime() > now.getTime()) {
    throw new AuthError("LOCKED", { retryAfterS: retryS(u.lockedUntil.getTime() - now.getTime()) });
  }
  const pwOk = await verifyPassword(password, u?.hash);
  let isSuper = false;
  if (u && pwOk) {
    const r = await db
      .select({ id: userRoles.id })
      .from(userRoles)
      .where(and(eq(userRoles.userId, u.id), eq(userRoles.role, "superadmin"), isNull(userRoles.validTo)))
      .limit(1);
    isSuper = r.length > 0;
  }
  if (!u || !pwOk || !isSuper || u.status !== "active") {
    if (u) {
      const failed = u.failed + 1;
      const lock = failed >= EMERGENCY_MAX_FAILS;
      await db
        .update(users)
        .set({ failedLogins: lock ? 0 : failed, ...(lock ? { lockedUntil: new Date(now.getTime() + EMERGENCY_LOCK_MS) } : {}) })
        .where(eq(users.id, u.id));
    }
    await writeAudit({ action: "auth.emergency_failed", entity: "auth", after: { login }, ...info });
    throw new AuthError("INVALID_CREDENTIALS");
  }
  await db.update(users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: now, lastLoginIp: info.ip.slice(0, 64) }).where(eq(users.id, u.id));
  const s = await createSession(u.id, "local", info, { replaceToken: readCookie(req, sessionCookieName()) });
  await writeAudit({ action: "auth.login", entity: "user", entityId: u.id, actorUserId: u.id, after: { method: "local" }, ...info });
  const res = NextResponse.json(
    { data: { redirect: u.mustChange ? "/settings/security" : DEFAULT_NEXT, mustChangePassword: u.mustChange } },
    { headers: { "Cache-Control": NO_STORE } },
  );
  res.cookies.set(sessionCookie(s.token, s.expiresAt));
  return res;
}

/* ───────── POST /api/auth/logout ───────── */

export async function logout(req: Request): Promise<Response> {
  const info = clientInfo(req);
  const token = readCookie(req, sessionCookieName());
  const s = await validateSessionToken(token);
  if (s) {
    if (s.authMethod === "tutor") {
      const [t] = await db.select().from(hemisTutorTokens).where(eq(hemisTutorTokens.userId, s.userId)).limit(1);
      const plain = t ? open(t.tokenSealed, `tutor_token:${s.userId}`) : null;
      if (plain) await tutorLogout(plain, { ...hemisDeps, subject: s.user.login });
      await db.delete(hemisTutorTokens).where(eq(hemisTutorTokens.userId, s.userId));
    }
    await writeAudit({ action: "auth.logout", entity: "user", entityId: s.userId, actorUserId: s.userId, ...info });
  }
  await revokeSessionToken(token);
  const res = NextResponse.json({ data: { ok: true } }, { headers: { "Cache-Control": NO_STORE } });
  res.cookies.set(clearedSessionCookie());
  return res;
}

/* ───────── GET /api/auth/me ───────── */

export type MeDto = {
  user: { id: string; login: string; name: string; email: string | null; pictureUrl: string | null; status: string; mustChangePassword: boolean };
  roles: { role: string; label: string }[];
  scopes: { role: string; scopeKind: string; facultyId: string | null }[];
  permissions: string[];
  tutorId: string | null;
  authMethod: string;
};

export function toMeDto(s: SessionContext): MeDto {
  const roles = [...new Set(s.grants.map((g) => g.role))];
  return {
    user: { ...s.user },
    roles: roles.map((r) => ({ role: r, label: ROLE_LABELS[r] })),
    scopes: s.grants.map((g) => ({ role: g.role, scopeKind: g.scopeKind, facultyId: g.facultyId })),
    permissions: permissionsOf(s),
    tutorId: s.tutorId,
    authMethod: s.authMethod,
  };
}

export async function me(req: Request): Promise<Response> {
  const s = await sessionFromRequest(req);
  if (!s) throw new AuthError("UNAUTHORIZED");
  return NextResponse.json({ data: toMeDto(s) }, { headers: { "Cache-Control": NO_STORE } });
}
