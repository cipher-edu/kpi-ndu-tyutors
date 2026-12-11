/**
 * RBAC (ARCHITECTURE §5): statik rollar → ruxsatlar matritsasi + scope.
 * Toza modul (DB/Next importi YO'Q — `drizzle-orm` faqat SQL ifoda quruvchisi sifatida). UI menyuni yashirish uchun ham
 * ishlatishi mumkin, lekin haqiqiy tekshiruv FAQAT serverda: `requirePermission(ctx, p)` + `scopeWhere(ctx, p, cols)`.
 *
 * Belgilar (§5.2): A — hamma; R — o'qish (global); S — o'z scope'i ichida (rol qatoridagi scope_kind: global|faculty|self);
 * O — faqat o'ziniki (tutor_id = ctx.tutorId); yo'q — ruxsat yo'q.
 * Bir foydalanuvchida bir nechta rol: ruxsatlar UNION, scope har rol uchun alohida (eng keng shart OR bilan).
 * Scope'dan tashqari obyekt → 404 (`assertInScope`).
 */
import { inArray, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { Role, ScopeKind } from "../db/schema/auth";
import { ROLES } from "../db/schema/auth";

export { ROLES };
export type { Role, ScopeKind };

export const PERMISSIONS = [
  "dashboard.read",
  "monitoring.read",
  "tutors.read",
  "tutors.manage",
  "students.read",
  "students.read_sensitive",
  "students.profile_ext.edit",
  "visits.read",
  "visits.create",
  "visits.review",
  "applications.read",
  "kpi.read",
  "kpi.evidence.manage_own",
  "kpi.evidence.review",
  "kpi.evidence.reopen",
  "kpi.flags.propose",
  "kpi.flags.confirm",
  "kpi.models.manage",
  "kpi.periods.manage",
  "kpi.periods.close",
  "kpi.periods.reopen",
  "kpi.results.recalculate",
  "kpi.rating.read",
  "kpi.incentives.read",
  "kpi.incentives.manage",
  "kpi.contest.manage",
  "kpi.contest.read",
  "kpi.contest.apply",
  "surveys.manage",
  "reports.export",
  "users.read",
  "users.manage",
  "roles.assign",
  "integrations.read",
  "integrations.manage",
  "sync.run",
  "settings.manage",
  "maintenance.manage",
  "audit.read",
  "security.manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** A — hamma, R — global o'qish, S — rol scope'i ichida, O — faqat o'ziniki. */
export type Access = "A" | "R" | "S" | "O";

type Row = Partial<Record<Role, Access>>;
const row = (
  superadmin: Access | null,
  admin: Access | null,
  leadership: Access | null,
  commission: Access | null,
  commission_chair: Access | null,
  prevention_inspector: Access | null,
  dean: Access | null,
  tutor: Access | null,
): Row => {
  const vals = [superadmin, admin, leadership, commission, commission_chair, prevention_inspector, dean, tutor];
  const out: Row = {};
  ROLES.forEach((r, i) => {
    if (vals[i]) out[r] = vals[i]!;
  });
  return out;
};

/**
 * §5.2 matritsasi — ustunlar tartibi: superadmin, admin, leadership, commission, commission_chair,
 * prevention_inspector, dean, tutor. Shartli qoidalar (izohda) servis qatlamida tekshiriladi.
 */
export const MATRIX: Record<Permission, Row> = {
  "dashboard.read": row("A", "A", "R", "S", "R", "S", "S", null), // tutor → /me
  "monitoring.read": row("A", "A", "R", "S", "R", "S", "S", null),
  "tutors.read": row("A", "A", "R", "S", "R", "S", "S", "O"),
  "tutors.manage": row("A", "A", null, null, null, null, null, null),
  "students.read": row("A", "A", "R", "S", "R", "S", "S", "O"),
  /** Audit `student.contact.view` majburiy. */
  "students.read_sensitive": row("A", "A", null, null, null, "S", "S", "O"),
  "students.profile_ext.edit": row("A", "A", null, null, null, null, null, "O"),
  "visits.read": row("A", "A", "R", "S", "R", "S", "S", "O"),
  "visits.create": row(null, null, null, null, null, null, null, "O"),
  /** D-120: tashrifni qabul/rad qilish — superadmin hammasi, komissiya (scope), rais, dekan o'z fakulteti; tyutor yo'q (o'zinikini ham). */
  "visits.review": row("A", null, null, "S", "A", null, "S", null),
  "applications.read": row("A", "A", "R", null, "R", null, "S", "O"),
  "kpi.read": row("A", "A", "R", "S", "R", "S", "S", "O"),
  /** Servis: davr `open`, holat `draft|returned`. */
  "kpi.evidence.manage_own": row(null, null, null, null, null, null, null, "O"),
  /**
   * Servis: faqat o'z bloki (`kpi_blocks.evaluator_role`): leadership — 656 3-blok; commission — A-blok qolgani;
   * prevention_inspector — 656 4-blok, 501 IV; dean — faqat precheck (`kpi.dean_precheck` flag). O'z dalili taqiqlangan.
   */
  "kpi.evidence.review": row(null, null, "S", "S", "A", "S", "S", null),
  "kpi.evidence.reopen": row("A", null, null, null, "A", null, null, null),
  "kpi.flags.propose": row(null, "A", "A", "S", "A", "S", "S", null),
  "kpi.flags.confirm": row(null, null, null, null, "A", null, null, null),
  "kpi.models.manage": row("A", "A", null, null, null, null, null, null),
  "kpi.periods.manage": row("A", "A", null, null, null, null, null, null),
  "kpi.periods.close": row("A", null, null, null, "A", null, null, null),
  "kpi.periods.reopen": row("A", null, null, null, null, null, null, null),
  "kpi.results.recalculate": row("A", "A", null, null, null, null, null, null),
  /** tutor: O (+hamma, `rating.visible_to_tutors` yoqilsa — servis). */
  "kpi.rating.read": row("A", "A", "R", "R", "R", "R", "S", "O"),
  "kpi.incentives.read": row("A", "A", "R", null, "R", null, "S", "O"),
  "kpi.incentives.manage": row("A", "A", null, null, "A", null, null, null),
  "kpi.contest.manage": row("A", "A", null, null, "A", null, null, null),
  /** D-45: tanlov a'zoligi (`contest_members`) — servis; rol emas. */
  "kpi.contest.read": row("A", "A", "R", null, "R", null, "S", "O"),
  "kpi.contest.apply": row(null, null, null, null, null, null, null, "O"),
  "surveys.manage": row("A", "A", null, null, null, null, "S", null),
  "reports.export": row("A", "A", "A", "S", "A", "S", "S", "O"),
  "users.read": row("A", "A", null, null, null, null, "S", null),
  /** admin superadmin'ga tegmaydi — `canManageUser`. */
  "users.manage": row("A", "A", null, null, null, null, null, null),
  "roles.assign": row("A", "A", null, null, null, null, null, null),
  "integrations.read": row("A", "A", null, null, null, null, null, null),
  "integrations.manage": row("A", null, null, null, null, null, null, null),
  "sync.run": row("A", "A", null, null, null, null, null, null),
  "settings.manage": row("A", "A", null, null, null, null, null, null),
  "maintenance.manage": row("A", null, null, null, null, null, null, null),
  "audit.read": row("A", "A", null, null, null, null, null, null),
  "security.manage": row("A", null, null, null, null, null, null, null),
};

/** Sessiyadagi bitta amaldagi rol berilishi (user_roles qatori, valid_to IS NULL). */
export type RoleGrant = { role: Role; scopeKind: ScopeKind; facultyId: string | null };

/** RBAC konteksti — session.ts dan (`SessionContext` uni kengaytiradi). */
export type RbacContext = {
  userId: string;
  grants: readonly RoleGrant[];
  /** `tutors.id` (tyutor bo'lsa). O / self scope uchun. */
  tutorId: string | null;
};

export function accessFor(role: Role, perm: Permission): Access | null {
  return MATRIX[perm][role] ?? null;
}

export function hasPermission(ctx: Pick<RbacContext, "grants">, perm: Permission): boolean {
  return ctx.grants.some((g) => accessFor(g.role, perm) !== null);
}

export function permissionsOf(ctx: Pick<RbacContext, "grants">): Permission[] {
  return PERMISSIONS.filter((p) => hasPermission(ctx, p));
}

/** Rollar ro'yxati bo'yicha (UI menyu uchun; scope'siz). */
export function roleHasPermission(role: Role, perm: Permission): boolean {
  return accessFor(role, perm) !== null;
}

export class ForbiddenError extends Error {
  readonly code = "FORBIDDEN" as const;
  readonly status = 403 as const;
  constructor(message = "Bu amal uchun ruxsat yo'q") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export class NotFoundError extends Error {
  readonly code = "NOT_FOUND" as const;
  readonly status = 404 as const;
  constructor(message = "Topilmadi") {
    super(message);
    this.name = "NotFoundError";
  }
}

/** Ruxsat yo'q → ForbiddenError (403). Kontekstni qaytaradi (zanjir uchun). */
export function requirePermission<C extends RbacContext>(ctx: C, perm: Permission): C {
  if (!hasPermission(ctx, perm)) throw new ForbiddenError();
  return ctx;
}

/**
 * Hisoblangan scope:
 *  - `all` — shartsiz (global);
 *  - `none` — ruxsat yo'q;
 *  - aks holda fakultetlar ro'yxati va/yoki o'z tyutor id'si (OR).
 */
export type ResolvedScope =
  | { kind: "all" }
  | { kind: "none" }
  | { kind: "limited"; facultyIds: string[]; self: boolean };

export function resolveScope(ctx: RbacContext, perm: Permission): ResolvedScope {
  const faculties = new Set<string>();
  let self = false;
  let any = false;
  for (const g of ctx.grants) {
    const a = accessFor(g.role, perm);
    if (!a) continue;
    any = true;
    if (a === "A" || a === "R") return { kind: "all" };
    if (a === "O") {
      self = true;
      continue;
    }
    // S — rol qatori scope'i
    if (g.scopeKind === "global") return { kind: "all" };
    if (g.scopeKind === "faculty" && g.facultyId) faculties.add(g.facultyId);
    if (g.scopeKind === "self") self = true;
  }
  if (!any) return { kind: "none" };
  if (self && !ctx.tutorId && faculties.size === 0) return { kind: "none" };
  return { kind: "limited", facultyIds: [...faculties], self: self && !!ctx.tutorId };
}

export type ScopeColumns = { facultyId?: AnyPgColumn; tutorId?: AnyPgColumn };

const FALSE: SQL = sql`false`;

/**
 * Drizzle WHERE sharti. `undefined` — shartsiz (global). Ruxsat yo'q yoki jadvalda kerakli ustun yo'q → `false`.
 *   db.select().from(students).where(and(filters, scopeWhere(ctx, "students.read", { facultyId: students.facultyId, tutorId: ... })))
 * (talaba–tyutor bog'lanishi kabi bilvosita scope'ni servis o'z subquery'si bilan beradi.)
 */
export function scopeWhere(ctx: RbacContext, perm: Permission, cols: ScopeColumns): SQL | undefined {
  const s = resolveScope(ctx, perm);
  if (s.kind === "all") return undefined;
  if (s.kind === "none") return FALSE;
  const parts: SQL[] = [];
  if (s.facultyIds.length && cols.facultyId) parts.push(inArray(cols.facultyId, s.facultyIds));
  if (s.self && ctx.tutorId && cols.tutorId) parts.push(sql`${cols.tutorId} = ${ctx.tutorId}`);
  if (parts.length === 0) return FALSE;
  return parts.length === 1 ? parts[0] : or(...parts);
}

/** Bitta obyekt uchun (xotirada): scope tashqarisi → NotFoundError (404, mavjudligi oshkor qilinmaydi). */
export function inScope(
  ctx: RbacContext,
  perm: Permission,
  obj: { facultyId?: string | null; tutorId?: string | null },
): boolean {
  const s = resolveScope(ctx, perm);
  if (s.kind === "all") return true;
  if (s.kind === "none") return false;
  if (obj.facultyId && s.facultyIds.includes(obj.facultyId)) return true;
  if (s.self && ctx.tutorId && obj.tutorId === ctx.tutorId) return true;
  return false;
}

export function assertInScope(
  ctx: RbacContext,
  perm: Permission,
  obj: { facultyId?: string | null; tutorId?: string | null } | null | undefined,
): void {
  if (!obj || !inScope(ctx, perm, obj)) throw new NotFoundError();
}

/** users.manage: admin superadmin'ga (va superadmin rolini berishga) tegmaydi. */
export function canManageUser(ctx: RbacContext, targetRoles: readonly Role[]): boolean {
  if (!hasPermission(ctx, "users.manage")) return false;
  if (ctx.grants.some((g) => g.role === "superadmin")) return true;
  return !targetRoles.includes("superadmin");
}

export function canAssignRole(ctx: RbacContext, role: Role): boolean {
  if (!hasPermission(ctx, "roles.assign")) return false;
  if (role === "superadmin") return ctx.grants.some((g) => g.role === "superadmin");
  return true;
}

/** O'z dalilini baholash taqiqlangan (§5.2 qoidalar). */
export function canReviewSubmission(ctx: RbacContext, submissionTutorUserId: string): boolean {
  return hasPermission(ctx, "kpi.evidence.review") && submissionTutorUserId !== ctx.userId;
}

/** Rol berilishi to'g'rimi (rol → ruxsat etilgan scope turlari, §5.1). */
export const ROLE_SCOPES: Record<Role, readonly ScopeKind[]> = {
  superadmin: ["global"],
  admin: ["global"],
  leadership: ["global"],
  commission: ["global", "faculty"],
  commission_chair: ["global"],
  prevention_inspector: ["global", "faculty"],
  dean: ["faculty"],
  tutor: ["self"],
};

export function isValidGrant(g: RoleGrant): boolean {
  if (!ROLE_SCOPES[g.role].includes(g.scopeKind)) return false;
  return g.scopeKind === "faculty" ? !!g.facultyId : g.facultyId === null;
}

/** UI nomlari (o'zbek, lotin). */
export const ROLE_LABELS: Record<Role, string> = {
  superadmin: "Superadmin",
  admin: "Administrator",
  leadership: "Rahbariyat",
  commission: "Komissiya a'zosi",
  commission_chair: "Komissiya raisi",
  prevention_inspector: "Profilaktika inspektori",
  dean: "Dekan / fakultet mas'uli",
  tutor: "Tyutor",
};
