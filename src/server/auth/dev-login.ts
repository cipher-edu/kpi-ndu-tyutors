/**
 * DEV-ONLY login (B2, D-61d naqshi): `GET /api/dev/login-as?role=&faculty=&tutor=` — local'da har rol nomidan
 * REAL bazadagi ma'lumotlarni ko'rish uchun sessiya. Soxta ma'lumot yaratmaydi: faqat kirish hisobi.
 *
 * Himoya (hammasi bir vaqtda): `NODE_ENV=development` VA `DEV_LOGIN=true` VA `x-dev-token` = `DEV_SYNC_TOKEN`
 * (≥ 24 belgi, timing-safe). Aks holda route 404 (prod'da mavjudligi ham oshkor qilinmaydi).
 *
 * Foydalanuvchi tanlash:
 * - `tutor`: `?tutor=<tutors.id>` MAJBURIY (taxminiy "birinchi faol tyutor" yo'q). `tutors.user_id` bor → o'sha real user
 *   (u `tutor` rolida va active bo'lishi shart, uning rollari o'zgartirilmaydi). Yo'q → `dev:tutor:<tutorId>` user
 *   (ism — real xodim ismi, `employee_id` bog'lanmaydi), `tutor`/self rol (source=seed, basis_doc=dev_login) va
 *   `tutors.user_id` shu dev user'ga. Real tyutor keyin login qilsa `identity.linkTutor` bog'lanishni o'ziga oladi.
 * - Boshqa rollar: shu rol (+ fakultet) bo'yicha amaldagi grant'li active REAL user (login `dev:` bilan boshlanmaydi,
 *   eng eski) → u; yo'q → `dev:<role>[:<facultyId>]` user + grant. Fakultet `departments` da bo'lishi shart.
 * Audit: `auth.dev_login` (rol, fakultet, tyutor, real/dev, yaratildimi).
 */
import "server-only";
import { timingSafeEqual } from "node:crypto";
import { and, asc, eq, isNull, like, not, or, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { ROLES, userRoles, users, type AuthMethod, type Role, type ScopeKind } from "../../db/schema/auth";
import { departments } from "../../db/schema/org";
import { employees, tutors } from "../../db/schema/people";
import { ROLE_LABELS, ROLE_SCOPES } from "../rbac";

export const DEV_LOGIN_PREFIX = "dev:";
export const DEV_LOGIN_AUDIT = "auth.dev_login";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Uchala shart: development + DEV_LOGIN=true + x-dev-token (timing-safe). */
export function devLoginAllowed(req: Request): boolean {
  if (process.env.NODE_ENV !== "development" || process.env.DEV_LOGIN !== "true") return false;
  const want = process.env.DEV_SYNC_TOKEN ?? "";
  const got = req.headers.get("x-dev-token") ?? "";
  if (want.length < 24 || got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

export function isDevLogin(login: string): boolean {
  return login.startsWith(DEV_LOGIN_PREFIX);
}

export type DevLoginInput = { role: string | null; faculty?: string | null; tutor?: string | null };

export type DevLoginErrorCode =
  | "ROLE"
  | "FACULTY_REQUIRED"
  | "FACULTY_NOT_FOUND"
  | "TUTOR_REQUIRED"
  | "TUTOR_NOT_FOUND"
  | "TUTOR_INACTIVE"
  | "USER_NOT_USABLE";

export type DevLoginResult =
  | {
      kind: "ok";
      userId: string;
      login: string;
      name: string;
      role: Role;
      scopeKind: ScopeKind;
      facultyId: string | null;
      tutorId: string | null;
      real: boolean;
      created: boolean;
      authMethod: AuthMethod;
    }
  | { kind: "error"; code: DevLoginErrorCode };

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function isRole(v: string | null): v is Role {
  return !!v && (ROLES as readonly string[]).includes(v);
}

const err = (code: DevLoginErrorCode): DevLoginResult => ({ kind: "error", code });

/** Amaldagi grant sharti (session.loadGrants bilan bir xil). */
const activeGrant = (now: Date) =>
  and(sql`${userRoles.validFrom} <= ${now}`, or(isNull(userRoles.validTo), sql`${userRoles.validTo} > ${now}`));

async function ensureGrant(tx: Tx, userId: string, role: Role, scopeKind: ScopeKind, facultyId: string | null, now: Date) {
  const [g] = await tx
    .select({ id: userRoles.id })
    .from(userRoles)
    .where(
      and(
        eq(userRoles.userId, userId),
        eq(userRoles.role, role),
        facultyId ? eq(userRoles.facultyId, facultyId) : isNull(userRoles.facultyId),
        activeGrant(now),
      ),
    )
    .limit(1);
  if (g) return;
  await tx.insert(userRoles).values({ userId, role, scopeKind, facultyId, source: "seed", basisDoc: "dev_login", validFrom: now });
}

async function ensureDevUser(tx: Tx, login: string, name: string, now: Date): Promise<{ id: string; created: boolean }> {
  const [u] = await tx.select({ id: users.id, status: users.status }).from(users).where(eq(users.login, login)).limit(1);
  if (u) {
    if (u.status !== "active") await tx.update(users).set({ status: "active" }).where(eq(users.id, u.id));
    await tx.update(users).set({ name, lastLoginAt: now }).where(eq(users.id, u.id));
    return { id: u.id, created: false };
  }
  const [c] = await tx.insert(users).values({ login, name, status: "active", lastLoginAt: now }).returning({ id: users.id });
  return { id: c.id, created: true };
}

async function tutorLogin(tx: Tx, tutorId: string | null | undefined, now: Date): Promise<DevLoginResult> {
  if (!tutorId) return err("TUTOR_REQUIRED");
  if (!UUID_RE.test(tutorId)) return err("TUTOR_NOT_FOUND");
  const [t] = await tx
    .select({ id: tutors.id, userId: tutors.userId, active: tutors.active, facultyId: tutors.facultyId, fullName: employees.fullName })
    .from(tutors)
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .where(eq(tutors.id, tutorId))
    .limit(1);
  if (!t) return err("TUTOR_NOT_FOUND");
  if (!t.active) return err("TUTOR_INACTIVE");

  if (t.userId) {
    const [u] = await tx.select({ id: users.id, login: users.login, name: users.name, status: users.status }).from(users).where(eq(users.id, t.userId)).limit(1);
    if (!u) return err("USER_NOT_USABLE");
    if (!isDevLogin(u.login)) {
      // Real tyutor hisobi: rollari/holati o'zgartirilmaydi.
      const [g] = await tx
        .select({ id: userRoles.id })
        .from(userRoles)
        .where(and(eq(userRoles.userId, u.id), eq(userRoles.role, "tutor"), activeGrant(now)))
        .limit(1);
      if (u.status !== "active" || !g) return err("USER_NOT_USABLE");
      return { kind: "ok", userId: u.id, login: u.login, name: u.name, role: "tutor", scopeKind: "self", facultyId: null, tutorId: t.id, real: true, created: false, authMethod: "tutor" };
    }
  }

  const login = `${DEV_LOGIN_PREFIX}tutor:${t.id}`;
  const dev = await ensureDevUser(tx, login, `DEV · ${t.fullName}`.slice(0, 300), now);
  await ensureGrant(tx, dev.id, "tutor", "self", null, now);
  if (t.userId !== dev.id) {
    await tx.update(tutors).set({ userId: dev.id }).where(and(eq(tutors.id, t.id), isNull(tutors.userId)));
  }
  return { kind: "ok", userId: dev.id, login, name: `DEV · ${t.fullName}`, role: "tutor", scopeKind: "self", facultyId: null, tutorId: t.id, real: false, created: dev.created, authMethod: "tutor" };
}

/** Rol/fakultet/tyutor bo'yicha foydalanuvchini topadi yoki dev user yaratadi (bitta tranzaksiya). */
export async function resolveDevLoginUser(input: DevLoginInput, now = new Date()): Promise<DevLoginResult> {
  const role = input.role;
  if (!isRole(role)) return err("ROLE");
  return db.transaction(async (tx) => {
    if (role === "tutor") return tutorLogin(tx, input.tutor, now);

    const allowed = ROLE_SCOPES[role];
    const faculty = input.faculty?.trim() || null;
    let scopeKind: ScopeKind;
    if (faculty) {
      if (!allowed.includes("faculty")) return err("ROLE");
      if (!UUID_RE.test(faculty)) return err("FACULTY_NOT_FOUND");
      const [d] = await tx.select({ id: departments.id }).from(departments).where(eq(departments.id, faculty)).limit(1);
      if (!d) return err("FACULTY_NOT_FOUND");
      scopeKind = "faculty";
    } else {
      if (!allowed.includes("global")) return err("FACULTY_REQUIRED");
      scopeKind = "global";
    }

    const [real] = await tx
      .select({ id: users.id, login: users.login, name: users.name })
      .from(users)
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .where(
        and(
          eq(users.status, "active"),
          not(like(users.login, `${DEV_LOGIN_PREFIX}%`)),
          eq(userRoles.role, role),
          eq(userRoles.scopeKind, scopeKind),
          faculty ? eq(userRoles.facultyId, faculty) : isNull(userRoles.facultyId),
          activeGrant(now),
        ),
      )
      .orderBy(asc(users.createdAt), asc(users.id))
      .limit(1);
    if (real) {
      return { kind: "ok", userId: real.id, login: real.login, name: real.name, role, scopeKind, facultyId: faculty, tutorId: null, real: true, created: false, authMethod: "oauth_employee" };
    }

    const login = `${DEV_LOGIN_PREFIX}${role}${faculty ? `:${faculty}` : ""}`;
    const name = `DEV · ${ROLE_LABELS[role]}`;
    const dev = await ensureDevUser(tx, login, name, now);
    await ensureGrant(tx, dev.id, role, scopeKind, faculty, now);
    return { kind: "ok", userId: dev.id, login, name, role, scopeKind, facultyId: faculty, tutorId: null, real: false, created: dev.created, authMethod: "oauth_employee" };
  });
}
