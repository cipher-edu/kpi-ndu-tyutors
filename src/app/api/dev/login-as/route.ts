/**
 * DEV-ONLY: `GET /api/dev/login-as?role=<rol>&faculty=<departments.id>&tutor=<tutors.id>&next=<yo'l>`
 * — real bazadagi mos foydalanuvchi (yoki `dev:` prefiksli kirish hisobi) nomidan sessiya. Tafsilot: `@/server/auth/dev-login`.
 * Himoya: NODE_ENV=development + DEV_LOGIN=true + `x-dev-token` (DEV_SYNC_TOKEN, timing-safe). Aks holda 404 (prod'da ham).
 * GET + maxsus sarlavha: cross-site so'rov `x-dev-token` yubora olmaydi (CORS preflight javobsiz) — CSRF yo'q.
 * Foydalanish: curl -c jar -H "x-dev-token: …" "http://127.0.0.1:3200/api/dev/login-as?role=dean&faculty=<id>"
 */
import "server-only";
import { NextResponse } from "next/server";
import { createSession, safeNextPath, sessionCookie, writeAudit } from "@/server/auth";
import { sessionCookieName } from "@/server/auth/constants";
import { DEV_LOGIN_AUDIT, devLoginAllowed, resolveDevLoginUser } from "@/server/auth/dev-login";
import { clientInfo, readCookie } from "@/server/auth/flows";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const STATUS: Record<string, 400 | 404 | 409> = {
  ROLE: 400,
  FACULTY_REQUIRED: 400,
  TUTOR_REQUIRED: 400,
  FACULTY_NOT_FOUND: 404,
  TUTOR_NOT_FOUND: 404,
  TUTOR_INACTIVE: 409,
  USER_NOT_USABLE: 409,
};

export async function GET(req: Request): Promise<Response> {
  if (!devLoginAllowed(req)) return new NextResponse(null, { status: 404 });
  const q = new URL(req.url).searchParams;
  const r = await resolveDevLoginUser({ role: q.get("role"), faculty: q.get("faculty"), tutor: q.get("tutor") });
  if (r.kind === "error") {
    return NextResponse.json({ error: { code: r.code } }, { status: STATUS[r.code] ?? 400, headers: { "Cache-Control": "no-store" } });
  }
  const info = clientInfo(req);
  const s = await createSession(r.userId, r.authMethod, info, { replaceToken: readCookie(req, sessionCookieName()) });
  await writeAudit({
    action: DEV_LOGIN_AUDIT,
    entity: "user",
    entityId: r.userId,
    actorUserId: r.userId,
    actorLabel: r.login,
    actorRoles: [r.role],
    facultyId: r.facultyId,
    after: { role: r.role, scopeKind: r.scopeKind, facultyId: r.facultyId, tutorId: r.tutorId, real: r.real, created: r.created },
    ...info,
  });
  console.warn(JSON.stringify({ level: "warn", event: "auth.dev_login", role: r.role, real: r.real, requestId: info.requestId }));
  const res = NextResponse.json(
    {
      data: {
        userId: r.userId,
        login: r.login,
        name: r.name,
        role: r.role,
        scopeKind: r.scopeKind,
        facultyId: r.facultyId,
        tutorId: r.tutorId,
        real: r.real,
        created: r.created,
        redirect: safeNextPath(q.get("next")),
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
  res.cookies.set(sessionCookie(s.token, s.expiresAt));
  return res;
}
