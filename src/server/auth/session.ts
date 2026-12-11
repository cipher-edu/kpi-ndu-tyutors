/**
 * Sessiyalar (§4.5, karvon `session.ts` asosida). Next'ga bog'liq emas — test qilish oson.
 * Token: 32 tasodifiy bayt (base64url) FAQAT cookie'da; DB'da sha256(token) hex. Token hech qachon URL/log/audit/javobda emas.
 * Muddat: 8 soat harakatsizlik / 7 kun mutlaq (local — 2 soat). Login'da rotatsiya (eski sessiya bekor).
 * Rol/status o'zgarsa: `revokeAllUserSessions` (+ users.sessions_version++ — eski sessiyalar ham yaroqsiz).
 */
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { sessions, userRoles, users, type AuthMethod, type UserStatus } from "../../db/schema/auth";
import { tutors } from "../../db/schema/people";
import type { RbacContext, RoleGrant } from "../rbac";
import {
  cookieSecure,
  SESSION_ABSOLUTE_MS,
  SESSION_IDLE_MS,
  SESSION_LOCAL_ABSOLUTE_MS,
  SESSION_TOKEN_RE,
  SESSION_TOUCH_MS,
  sessionCookieName,
} from "./constants";

export type AuthUser = {
  id: string;
  login: string;
  name: string;
  email: string | null;
  pictureUrl: string | null;
  status: UserStatus;
  mustChangePassword: boolean;
};

export type SessionContext = RbacContext & {
  sessionId: string;
  expiresAt: Date;
  authMethod: AuthMethod;
  user: AuthUser;
};

export type ClientInfo = { ip?: string | null; userAgent?: string | null };

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function isSessionTokenFormat(token: unknown): token is string {
  return typeof token === "string" && SESSION_TOKEN_RE.test(token);
}

/** Amaldagi rollar (valid_to IS NULL yoki kelajakda, valid_from ≤ now). */
export async function loadGrants(userId: string, now = new Date()): Promise<RoleGrant[]> {
  const rows = await db
    .select({ role: userRoles.role, scopeKind: userRoles.scopeKind, facultyId: userRoles.facultyId })
    .from(userRoles)
    .where(
      and(
        eq(userRoles.userId, userId),
        sql`${userRoles.validFrom} <= ${now}`,
        or(isNull(userRoles.validTo), sql`${userRoles.validTo} > ${now}`),
      ),
    );
  return rows;
}

/** `tutors.id` (B1 people.ts, `tutors.user_id` — tyutor login'da `identity.ts` bog'laydi). */
export async function resolveTutorId(userId: string): Promise<string | null> {
  const [t] = await db.select({ id: tutors.id }).from(tutors).where(eq(tutors.userId, userId)).limit(1);
  return t?.id ?? null;
}

/**
 * Yangi sessiya (rotatsiya: `replaceToken` berilsa eski sessiya o'chiriladi). Token faqat qaytariladi (cookie'ga).
 */
export async function createSession(
  userId: string,
  authMethod: AuthMethod,
  info: ClientInfo = {},
  opts: { now?: Date; replaceToken?: string | null } = {},
): Promise<{ token: string; sessionId: string; expiresAt: Date }> {
  const now = opts.now ?? new Date();
  if (opts.replaceToken) await revokeSessionToken(opts.replaceToken);
  const [u] = await db.select({ v: users.sessionsVersion }).from(users).where(eq(users.id, userId)).limit(1);
  if (!u) throw new Error("user not found");
  const token = generateSessionToken();
  const sessionId = hashSessionToken(token);
  const ttl = authMethod === "local" ? SESSION_LOCAL_ABSOLUTE_MS : SESSION_ABSOLUTE_MS;
  const expiresAt = new Date(now.getTime() + ttl);
  await db.insert(sessions).values({
    id: sessionId,
    userId,
    authMethod,
    sessionsVersion: u.v,
    createdAt: now,
    expiresAt,
    lastSeenAt: now,
    ip: info.ip?.slice(0, 64) ?? null,
    userAgent: info.userAgent?.slice(0, 300) ?? null,
  });
  return { token, sessionId, expiresAt };
}

/**
 * Token tekshiruvi: format, mavjudlik, mutlaq/harakatsizlik muddati, sessions_version, foydalanuvchi holati
 * (`blocked` → bekor). `pending` foydalanuvchi sessiyasi yaroqli (rollarsiz — /pending), `requireUser` ajratadi.
 */
export async function validateSessionToken(token: unknown, now = new Date()): Promise<SessionContext | null> {
  if (!isSessionTokenFormat(token)) return null;
  const id = hashSessionToken(token);
  const [row] = await db
    .select({
      sessionId: sessions.id,
      authMethod: sessions.authMethod,
      expiresAt: sessions.expiresAt,
      lastSeenAt: sessions.lastSeenAt,
      sv: sessions.sessionsVersion,
      userId: users.id,
      login: users.login,
      name: users.name,
      email: users.email,
      pictureUrl: users.pictureUrl,
      status: users.status,
      uv: users.sessionsVersion,
      mustChangePassword: users.mustChangePassword,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, id))
    .limit(1);
  if (!row) return null;

  const t = now.getTime();
  if (
    row.expiresAt.getTime() <= t ||
    row.lastSeenAt.getTime() + SESSION_IDLE_MS <= t ||
    row.status === "blocked" ||
    row.sv !== row.uv ||
    // I-QX07: dev `login-as` hisoblari (`dev:` prefiksi) faqat NODE_ENV=development da amal qiladi.
    (row.login.startsWith("dev:") && process.env.NODE_ENV !== "development")
  ) {
    await db.delete(sessions).where(eq(sessions.id, id));
    return null;
  }
  if (t - row.lastSeenAt.getTime() >= SESSION_TOUCH_MS) {
    await db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, id));
  }
  const grants = row.status === "active" ? await loadGrants(row.userId, now) : [];
  return {
    sessionId: row.sessionId,
    expiresAt: row.expiresAt,
    authMethod: row.authMethod,
    userId: row.userId,
    grants,
    tutorId: grants.some((g) => g.role === "tutor") ? await resolveTutorId(row.userId) : null,
    user: {
      id: row.userId,
      login: row.login,
      name: row.name,
      email: row.email,
      pictureUrl: row.pictureUrl,
      status: row.status,
      mustChangePassword: row.mustChangePassword,
    },
  };
}

export async function revokeSessionToken(token: unknown): Promise<void> {
  if (!isSessionTokenFormat(token)) return;
  await db.delete(sessions).where(eq(sessions.id, hashSessionToken(token)));
}

export async function revokeSessionById(sessionId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

/** Rol/status o'zgarganda: barcha sessiyalar o'chadi va sessions_version oshadi. */
export async function revokeAllUserSessions(userId: string, exceptSessionId?: string): Promise<number> {
  const where = exceptSessionId
    ? and(eq(sessions.userId, userId), ne(sessions.id, exceptSessionId))
    : eq(sessions.userId, userId);
  const rows = await db.delete(sessions).where(where).returning({ id: sessions.id });
  if (!exceptSessionId) {
    await db
      .update(users)
      .set({ sessionsVersion: sql`${users.sessionsVersion} + 1` })
      .where(eq(users.id, userId));
  }
  return rows.length;
}

/** Eskirgan sessiyalarni tozalash (B3 `cleanup` job chaqiradi). */
export async function purgeExpiredSessions(now = new Date()): Promise<number> {
  const idleCutoff = new Date(now.getTime() - SESSION_IDLE_MS);
  const rows = await db
    .delete(sessions)
    .where(or(lt(sessions.expiresAt, now), lt(sessions.lastSeenAt, idleCutoff)))
    .returning({ id: sessions.id });
  return rows.length;
}

/** Cookie parametrlari (httpOnly, Secure [COOKIE_SECURE=0 dan tashqari], SameSite=Lax, Path=/). */
export function sessionCookie(token: string, expiresAt: Date) {
  return {
    name: sessionCookieName(),
    value: token,
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
  };
}

export function clearedSessionCookie() {
  return { ...sessionCookie("", new Date(0)), maxAge: 0 };
}
