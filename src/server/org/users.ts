/**
 * B3 · Foydalanuvchilar va rollar (§5, §9.2 "Foydalanuvchi/audit"). Sir maydonlari (`local_password_hash`, lockout) hech qachon qaytmaydi.
 * Rol/status o'zgarsa — B2 `revokeAllUserSessions` (sessiyalar bekor, §4.5). O'z rol/statusini o'zgartirish taqiqlangan.
 */
import "server-only";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { ROLES, SCOPE_KINDS, userIdentities, userRoles, users, USER_STATUSES, type Role } from "../../db/schema/auth";
import { departments } from "../../db/schema/org";
import { employees } from "../../db/schema/people";
import { revokeAllUserSessions } from "../auth/session";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../http/errors";
import { escapeLike, offsetOf, parseSort, type ListQuery, type ListQueryOptions } from "../http/query";
import { assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { parseInput, zId } from "../http/validation";
import { canAssignRole, canManageUser, isValidGrant, requirePermission, resolveScope, ROLE_LABELS } from "../rbac";

export const USER_LIST_OPTIONS: ListQueryOptions = {
  sortable: ["name", "login", "createdAt", "lastLoginAt"],
  filterable: ["status", "role", "dev"],
  defaultSort: "name",
};

export type RoleDto = {
  id: string;
  role: Role;
  label: string;
  scopeKind: string;
  facultyId: string | null;
  source: string;
  basisDoc: string | null;
  validFrom: string;
  validTo: string | null;
};

export type UserDto = {
  id: string;
  login: string;
  name: string;
  email: string | null;
  phone: string | null;
  pictureUrl: string | null;
  status: string;
  employeeId: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  roles: RoleDto[];
};

const userCols = {
  id: users.id,
  login: users.login,
  name: users.name,
  email: users.email,
  phone: users.phone,
  pictureUrl: users.pictureUrl,
  status: users.status,
  employeeId: users.employeeId,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

/** Dekan (S) — o'z fakultetidagi rol egalari va shu fakultet tyutorlari. */
function userScopeWhere(actor: Actor): SQL | undefined {
  const s = resolveScope(actor, "users.read");
  if (s.kind === "all") return undefined;
  if (s.kind === "none" || !s.facultyIds.length) return sql`false`;
  const ids = sql.join(s.facultyIds.map((f) => sql`${f}`), sql`, `);
  return or(
    sql`exists (select 1 from user_roles ur where ur.user_id = ${users.id} and ur.valid_to is null and ur.faculty_id in (${ids}))`,
    sql`exists (select 1 from tutors t where t.user_id = ${users.id} and t.faculty_id in (${ids}))`,
  );
}

async function rolesOf(userIds: string[], includeEnded = false): Promise<Map<string, RoleDto[]>> {
  const out = new Map<string, RoleDto[]>();
  if (!userIds.length) return out;
  const rows = await db
    .select()
    .from(userRoles)
    .where(and(inArray(userRoles.userId, userIds), includeEnded ? undefined : isNull(userRoles.validTo)))
    .orderBy(asc(userRoles.createdAt));
  for (const r of rows) {
    const list = out.get(r.userId) ?? [];
    list.push({
      id: r.id,
      role: r.role,
      label: ROLE_LABELS[r.role] ?? r.role,
      scopeKind: r.scopeKind,
      facultyId: r.facultyId,
      source: r.source,
      basisDoc: r.basisDoc,
      validFrom: r.validFrom.toISOString(),
      validTo: r.validTo ? r.validTo.toISOString() : null,
    });
    out.set(r.userId, list);
  }
  return out;
}

type URow = { [K in keyof typeof userCols]: unknown };
function toDto(u: URow, roles: RoleDto[]): UserDto {
  const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : null);
  return {
    id: u.id as string,
    login: u.login as string,
    name: u.name as string,
    email: (u.email as string | null) ?? null,
    phone: (u.phone as string | null) ?? null,
    pictureUrl: (u.pictureUrl as string | null) ?? null,
    status: u.status as string,
    employeeId: (u.employeeId as string | null) ?? null,
    lastLoginAt: iso(u.lastLoginAt),
    createdAt: iso(u.createdAt)!,
    updatedAt: iso(u.updatedAt)!,
    roles,
  };
}

const SORT: Record<string, SQL> = {
  name: sql`${users.name}`,
  login: sql`${users.login}`,
  createdAt: sql`${users.createdAt}`,
  lastLoginAt: sql`${users.lastLoginAt}`,
};

export async function listUsers(actor: Actor, q: ListQuery): Promise<{ items: UserDto[]; total: number }> {
  requirePermission(actor, "users.read");
  const w: (SQL | undefined)[] = [userScopeWhere(actor)];
  // I-QX07: dev `login-as` hisoblari (`dev:`) real ro'yxatga kirmaydi; `filter[dev]=true` — faqat development'da, alohida.
  const devOnly = q.filter.dev?.[0] === "true" && process.env.NODE_ENV === "development";
  w.push(devOnly ? sql`${users.login} like 'dev:%'` : sql`${users.login} not like 'dev:%'`);
  if (q.filter.status) w.push(inArray(users.status, q.filter.status as (typeof USER_STATUSES)[number][]));
  if (q.filter.role) {
    const roles = q.filter.role.filter((r): r is Role => (ROLES as readonly string[]).includes(r));
    w.push(roles.length ? sql`exists (select 1 from user_roles ur where ur.user_id = ${users.id} and ur.valid_to is null and ur.role in (${sql.join(roles.map((r) => sql`${r}`), sql`, `)}))` : sql`false`);
  }
  if (q.q) {
    const like = `%${escapeLike(q.q)}%`;
    w.push(or(ilike(users.name, like), ilike(users.login, like)));
  }
  const where = and(...w);
  const sort = q.sort.length ? q.sort : parseSort(USER_LIST_OPTIONS.defaultSort, USER_LIST_OPTIONS.sortable);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select(userCols)
      .from(users)
      .where(where)
      .orderBy(...sort.map((s) => (s.dir === "desc" ? sql`${SORT[s.field]} desc nulls last` : sql`${SORT[s.field]} asc nulls last`)), asc(users.id))
      .limit(q.size)
      .offset(offsetOf(q)),
    db.select({ total: sql<number>`count(*)::int` }).from(users).where(where),
  ]);
  const roles = await rolesOf(rows.map((r) => r.id));
  return { items: rows.map((r) => toDto(r, roles.get(r.id) ?? [])), total: Number(total) };
}

async function loadUser(actor: Actor, id: string): Promise<UserDto> {
  const uid = assertUuid(id);
  const [u] = await db.select(userCols).from(users).where(and(eq(users.id, uid), userScopeWhere(actor))).limit(1);
  if (!u) throw new NotFoundError();
  const roles = await rolesOf([uid]);
  return toDto(u, roles.get(uid) ?? []);
}

export async function getUser(actor: Actor, id: string) {
  requirePermission(actor, "users.read");
  const u = await loadUser(actor, id);
  const [history, identities] = await Promise.all([
    rolesOf([u.id], true),
    db
      .select({ id: userIdentities.id, provider: userIdentities.provider, externalId: userIdentities.externalId, lastSeenAt: userIdentities.lastSeenAt, createdAt: userIdentities.createdAt })
      .from(userIdentities)
      .where(eq(userIdentities.userId, u.id))
      .orderBy(desc(userIdentities.createdAt)),
  ]);
  return {
    ...u,
    roleHistory: (history.get(u.id) ?? []).filter((r) => r.validTo !== null),
    identities: identities.map((i) => ({ ...i, lastSeenAt: i.lastSeenAt?.toISOString() ?? null, createdAt: i.createdAt.toISOString() })),
  };
}

const zLogin = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._@-]{3,64}$/, "Login: 3–64 belgi (a-z, 0-9, . _ @ -)");
const zPhone = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, "Telefon noto'g'ri");

export const CreateUserInput = z
  .object({
    login: zLogin,
    name: z.string().trim().min(2).max(200),
    email: z.email().max(200).nullable().optional(),
    phone: zPhone.nullable().optional(),
    /** HEMIS xodimi (birinchi OAuth kirishda identity bog'lanadi, §4.4). */
    employeeId: zId.nullable().optional(),
    status: z.enum(["pending", "active"]).default("active"),
  })
  .strict();
export type CreateUserInput = z.infer<typeof CreateUserInput>;

export async function createUser(actor: Actor, input: CreateUserInput, meta: RequestMeta = {}): Promise<UserDto> {
  requirePermission(actor, "users.manage");
  input = parseInput(CreateUserInput, input); // Server Action yo'li ham normallashtiriladi (login kichik harfda)
  if (input.employeeId) {
    const [e] = await db.select({ id: employees.id }).from(employees).where(eq(employees.id, input.employeeId)).limit(1);
    if (!e) throw new ValidationError(undefined, { employeeId: "Xodim topilmadi" });
  }
  const dup = await db
    .select({ id: users.id })
    .from(users)
    .where(input.employeeId ? or(eq(users.login, input.login), eq(users.employeeId, input.employeeId)) : eq(users.login, input.login))
    .limit(1);
  if (dup.length) throw new ConflictError("Bu login yoki xodim uchun foydalanuvchi mavjud");
  const [row] = await db
    .insert(users)
    .values({ login: input.login, name: input.name, email: input.email ?? null, phone: input.phone ?? null, employeeId: input.employeeId ?? null, status: input.status })
    .returning({ id: users.id });
  await audit(actor, { action: "user.create", entity: "user", entityId: row.id, after: { login: input.login, name: input.name, status: input.status, employeeId: input.employeeId ?? null } }, meta);
  return loadUser(actor, row.id);
}

export const PatchUserInput = z
  .object({
    updatedAt: z.string().datetime({ offset: true }),
    name: z.string().trim().min(2).max(200).optional(),
    email: z.email().max(200).nullable().optional(),
    phone: zPhone.nullable().optional(),
    status: z.enum(USER_STATUSES).optional(),
  })
  .strict();
export type PatchUserInput = z.infer<typeof PatchUserInput>;

function assertManageable(actor: Actor, target: UserDto): void {
  if (!canManageUser(actor, target.roles.map((r) => r.role))) throw new ForbiddenError("Bu foydalanuvchini boshqarish huquqi yo'q");
}

export async function patchUser(actor: Actor, id: string, input: PatchUserInput, meta: RequestMeta = {}): Promise<UserDto> {
  requirePermission(actor, "users.manage");
  const cur = await loadUser(actor, id);
  assertManageable(actor, cur);
  if (input.status && input.status !== cur.status && cur.id === actor.userId) throw new ForbiddenError("O'z holatingizni o'zgartira olmaysiz");
  const upd = await db
    .update(users)
    .set({
      name: input.name ?? cur.name,
      email: input.email === undefined ? cur.email : input.email,
      phone: input.phone === undefined ? cur.phone : input.phone,
      status: input.status ?? (cur.status as (typeof USER_STATUSES)[number]),
      updatedAt: new Date(),
    })
    .where(and(eq(users.id, cur.id), sql`date_trunc('milliseconds', ${users.updatedAt}) = ${input.updatedAt}::timestamptz`))
    .returning({ id: users.id });
  if (!upd.length) throw new ConflictError(undefined, { currentUpdatedAt: cur.updatedAt });
  if (input.status && input.status !== cur.status) await revokeAllUserSessions(cur.id);
  const next = await loadUser(actor, cur.id);
  const pick = (u: UserDto) => ({ name: u.name, email: u.email, phone: u.phone, status: u.status });
  await audit(actor, { action: input.status && input.status !== cur.status ? "user.status" : "user.update", entity: "user", entityId: cur.id, before: pick(cur), after: pick(next) }, meta);
  return next;
}

export const AddRoleInput = z
  .object({
    role: z.enum(ROLES),
    scopeKind: z.enum(SCOPE_KINDS),
    facultyId: zId.nullable().optional(),
    /** Buyruq № va sana — komissiya va rais uchun majburiy (§5.1). */
    basisDoc: z.string().trim().min(3).max(300).nullable().optional(),
  })
  .strict();
export type AddRoleInput = z.infer<typeof AddRoleInput>;

export async function addUserRole(actor: Actor, userId: string, input: AddRoleInput, meta: RequestMeta = {}): Promise<UserDto> {
  requirePermission(actor, "roles.assign");
  const target = await loadUser(actor, userId);
  assertManageable(actor, target);
  if (target.id === actor.userId) throw new ForbiddenError("O'zingizga rol bera olmaysiz");
  if (!canAssignRole(actor, input.role)) throw new ForbiddenError("Bu rolni berish huquqi yo'q");
  const grant = { role: input.role, scopeKind: input.scopeKind, facultyId: input.facultyId ?? null };
  if (!isValidGrant(grant)) throw new ValidationError(undefined, { scopeKind: "Rol uchun scope noto'g'ri (§5.1)" });
  if ((input.role === "commission" || input.role === "commission_chair") && !input.basisDoc) {
    throw new ValidationError(undefined, { basisDoc: "Buyruq raqami va sanasi majburiy" });
  }
  if (grant.facultyId) {
    const [f] = await db.select({ id: departments.id }).from(departments).where(and(eq(departments.id, grant.facultyId), eq(departments.kind, "faculty"))).limit(1);
    if (!f) throw new ValidationError(undefined, { facultyId: "Fakultet topilmadi" });
  }
  const dup = target.roles.find((r) => r.role === grant.role && r.facultyId === grant.facultyId);
  if (dup) throw new ConflictError("Bu rol allaqachon berilgan");
  const [row] = await db
    .insert(userRoles)
    .values({ userId: target.id, role: grant.role, scopeKind: grant.scopeKind, facultyId: grant.facultyId, basisDoc: input.basisDoc ?? null, source: "admin", grantedBy: actor.userId })
    .returning({ id: userRoles.id });
  await revokeAllUserSessions(target.id);
  await audit(actor, { action: "role.grant", entity: "user", entityId: target.id, facultyId: grant.facultyId, after: { roleId: row.id, ...grant, basisDoc: input.basisDoc ?? null } }, meta);
  return loadUser(actor, target.id);
}

export async function removeUserRole(actor: Actor, userId: string, roleId: string, meta: RequestMeta = {}): Promise<UserDto> {
  requirePermission(actor, "roles.assign");
  const target = await loadUser(actor, userId);
  assertManageable(actor, target);
  if (target.id === actor.userId) throw new ForbiddenError("O'z rolingizni olib tashlay olmaysiz");
  const rid = assertUuid(roleId);
  const role = target.roles.find((r) => r.id === rid);
  if (!role) throw new NotFoundError();
  if (!canAssignRole(actor, role.role)) throw new ForbiddenError("Bu rolni olib tashlash huquqi yo'q");
  await db
    .update(userRoles)
    .set({ validTo: new Date() })
    .where(and(eq(userRoles.id, rid), isNull(userRoles.validTo)));
  await revokeAllUserSessions(target.id);
  await audit(actor, { action: "role.revoke", entity: "user", entityId: target.id, facultyId: role.facultyId, before: { roleId: rid, role: role.role, scopeKind: role.scopeKind, facultyId: role.facultyId } }, meta);
  return loadUser(actor, target.id);
}
