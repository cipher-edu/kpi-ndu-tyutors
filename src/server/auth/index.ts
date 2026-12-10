/**
 * Joriy so'rov sessiyasi (Server Components, Server Actions, Route Handlers) — B3/F1 shu yerdan import qiladi.
 *   const ctx = await requirePermission("students.read");
 *   const where = scopeWhere(ctx, "students.read", { facultyId: students.facultyId });
 */
import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { hasPermission, requirePermission as requirePerm, type Permission } from "../rbac";
import { ipFromHeaders } from "../security/ip";
import { NEXT_PATH_HEADER, PENDING_PATH, sessionCookieName } from "./constants";
import { AuthError } from "./errors";
import { loginRedirectPath } from "./redirect";
import { validateSessionToken, type SessionContext } from "./session";

export { AuthError, isAuthError, type AuthErrorCode } from "./errors";
export type { AuthUser, SessionContext } from "./session";
export {
  createSession,
  revokeSessionToken,
  revokeAllUserSessions,
  purgeExpiredSessions,
  sessionCookie,
  clearedSessionCookie,
} from "./session";
export { loginRedirectPath, safeNextPath } from "./redirect";
export { writeAudit, type AuditInput } from "./audit";
export {
  oauthStart,
  oauthCallback,
  tutorPasswordLogin,
  emergencyLogin,
  emergencyLoginEnabled,
  logout,
  me,
  toMeDto,
  sessionFromRequest,
  type MeDto,
} from "./flows";
export { readSurveyCookie, SURVEY_COOKIE, type SurveyClaims } from "./survey-cookie";
export { hashPassword } from "./password";
export {
  hasPermission,
  permissionsOf,
  scopeWhere,
  resolveScope,
  inScope,
  assertInScope,
  canManageUser,
  canAssignRole,
  canReviewSubmission,
  ForbiddenError,
  NotFoundError,
  type Permission,
  type RbacContext,
  type RoleGrant,
} from "../rbac";

/** So'rov davomida bir marta hisoblanadi. Sessiya yo'q/eskirgan bo'lsa null. */
export const getSession = cache(async (): Promise<SessionContext | null> => {
  const jar = await cookies();
  return validateSessionToken(jar.get(sessionCookieName())?.value);
});

/**
 * API / Server Action: sessiya yo'q → AuthError(UNAUTHORIZED); `pending` → FORBIDDEN (reason PENDING).
 */
export async function requireUser(opts: { allowPending?: boolean } = {}): Promise<SessionContext> {
  const s = await getSession();
  if (!s) throw new AuthError("UNAUTHORIZED");
  if (s.user.status === "pending" && !opts.allowPending) throw new AuthError("FORBIDDEN", { reason: "PENDING" });
  return s;
}

/** Sessiya + ruxsat (403 — ForbiddenError). Scope — `scopeWhere(ctx, perm, cols)` bilan alohida. */
export async function requirePermission(perm: Permission): Promise<SessionContext> {
  return requirePerm(await requireUser(), perm);
}

/**
 * Sahifalar: sessiya yo'q → /login?next=; pending → /pending; ruxsat yo'q → 404.
 * I-47: `nextPath` berilmasa — middleware uzatgan joriy yo'l (`x-te-next`), shunda cookie bor-u sessiya eskirgan holatda ham
 * foydalanuvchi qayta kirgach shu sahifaga qaytadi. Redirect nisbiy (brauzer joriy host'ni saqlaydi — I-D01).
 */
export async function requirePageUser(perm?: Permission, nextPath?: string): Promise<SessionContext> {
  const s = await getSession();
  if (!s) redirect(loginRedirectPath(nextPath ?? (await headers()).get(NEXT_PATH_HEADER)));
  if (s.user.status === "pending") redirect(PENDING_PATH);
  if (perm && !hasPermission(s, perm)) notFound();
  return s;
}

/** IP va User-Agent (audit uchun). */
export async function getRequestInfo(): Promise<{ ip: string; userAgent: string | null; requestId: string | null }> {
  const h = await headers();
  return {
    ip: ipFromHeaders(h),
    userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
    requestId: h.get("x-request-id"),
  };
}
