import { describe, expect, it } from "vitest";
import { PgDialect, pgTable, text, uuid } from "drizzle-orm/pg-core";
import {
  assertInScope,
  canAssignRole,
  canManageUser,
  canReviewSubmission,
  hasPermission,
  isValidGrant,
  MATRIX,
  NotFoundError,
  PERMISSIONS,
  permissionsOf,
  requirePermission,
  resolveScope,
  ROLES,
  scopeWhere,
  type RbacContext,
} from "@/server/rbac";

const F1 = "11111111-1111-4111-8111-111111111111";
const F2 = "22222222-2222-4222-8222-222222222222";
const T1 = "33333333-3333-4333-8333-333333333333";

const ctx = (grants: RbacContext["grants"], tutorId: string | null = null): RbacContext => ({ userId: "u1", grants, tutorId });
const G = (role: RbacContext["grants"][number]["role"], scopeKind: "global" | "faculty" | "self" = "global", facultyId: string | null = null) => ({
  role,
  scopeKind,
  facultyId,
});

const dialect = new PgDialect();
const tbl = pgTable("students", { id: uuid("id"), facultyId: uuid("faculty_id"), tutorId: uuid("tutor_id"), name: text("name") });
const toSql = (s: ReturnType<typeof scopeWhere>) => (s ? dialect.sqlToQuery(s) : null);

describe("matrix §5.2", () => {
  it("covers every permission and only known roles", () => {
    expect(Object.keys(MATRIX).sort()).toEqual([...PERMISSIONS].sort());
    for (const row of Object.values(MATRIX)) for (const r of Object.keys(row)) expect(ROLES).toContain(r);
  });

  it("spot checks", () => {
    expect(MATRIX["dashboard.read"].tutor).toBeUndefined();
    expect(MATRIX["visits.create"]).toEqual({ tutor: "O" });
    expect(MATRIX["integrations.manage"]).toEqual({ superadmin: "A" });
    expect(MATRIX["kpi.flags.confirm"]).toEqual({ commission_chair: "A" });
    expect(MATRIX["kpi.evidence.review"].superadmin).toBeUndefined();
    expect(MATRIX["students.read_sensitive"].leadership).toBeUndefined();
    expect(MATRIX["kpi.periods.close"]).toEqual({ superadmin: "A", commission_chair: "A" });
    expect(MATRIX["reports.export"].leadership).toBe("A");
  });

  it("union of roles", () => {
    const c = ctx([G("leadership"), G("prevention_inspector", "faculty", F1)]);
    expect(hasPermission(c, "kpi.flags.propose")).toBe(true);
    expect(hasPermission(c, "users.manage")).toBe(false);
    expect(permissionsOf(c)).toContain("students.read_sensitive");
  });

  it("requirePermission throws 403", () => {
    expect(() => requirePermission(ctx([G("tutor", "self")], T1), "users.read")).toThrow(/ruxsat/);
  });
});

describe("scope", () => {
  it("global roles → no filter", () => {
    expect(scopeWhere(ctx([G("admin")]), "students.read", { facultyId: tbl.facultyId })).toBeUndefined();
    expect(scopeWhere(ctx([G("leadership")]), "students.read", { facultyId: tbl.facultyId })).toBeUndefined();
  });

  it("commission with global scope_kind → no filter (S within global)", () => {
    expect(resolveScope(ctx([G("commission")]), "students.read")).toEqual({ kind: "all" });
  });

  it("dean → faculty IN (...)", () => {
    const q = toSql(scopeWhere(ctx([G("dean", "faculty", F1), G("dean", "faculty", F2)]), "students.read", { facultyId: tbl.facultyId }))!;
    expect(q.sql).toContain('"faculty_id" in');
    expect(q.params).toEqual([F1, F2]);
  });

  it("tutor → tutor_id = self", () => {
    const q = toSql(scopeWhere(ctx([G("tutor", "self")], T1), "students.read", { facultyId: tbl.facultyId, tutorId: tbl.tutorId }))!;
    expect(q.sql).toContain('"tutor_id" =');
    expect(q.params).toEqual([T1]);
  });

  it("tutor without tutorId or without column → false", () => {
    expect(resolveScope(ctx([G("tutor", "self")], null), "students.read")).toEqual({ kind: "none" });
    expect(toSql(scopeWhere(ctx([G("tutor", "self")], T1), "students.read", { facultyId: tbl.facultyId }))!.sql).toBe("false");
  });

  it("no permission → false", () => {
    expect(toSql(scopeWhere(ctx([G("tutor", "self")], T1), "monitoring.read", { facultyId: tbl.facultyId }))!.sql).toBe("false");
  });

  it("dean + tutor → OR", () => {
    const q = toSql(scopeWhere(ctx([G("dean", "faculty", F1), G("tutor", "self")], T1), "students.read", { facultyId: tbl.facultyId, tutorId: tbl.tutorId }))!;
    expect(q.sql).toMatch(/ or /);
  });

  it("assertInScope → 404 outside scope", () => {
    const c = ctx([G("dean", "faculty", F1)]);
    expect(() => assertInScope(c, "students.read", { facultyId: F1 })).not.toThrow();
    expect(() => assertInScope(c, "students.read", { facultyId: F2 })).toThrow(NotFoundError);
    expect(() => assertInScope(c, "students.read", null)).toThrow(NotFoundError);
  });
});

describe("special rules", () => {
  it("admin cannot manage superadmin or grant superadmin", () => {
    const a = ctx([G("admin")]);
    expect(canManageUser(a, ["dean"])).toBe(true);
    expect(canManageUser(a, ["superadmin"])).toBe(false);
    expect(canAssignRole(a, "superadmin")).toBe(false);
    expect(canAssignRole(ctx([G("superadmin")]), "superadmin")).toBe(true);
  });

  it("cannot review own evidence", () => {
    const c = ctx([G("commission_chair")]);
    expect(canReviewSubmission(c, "u1")).toBe(false);
    expect(canReviewSubmission(c, "u2")).toBe(true);
  });

  it("grant validity per role", () => {
    expect(isValidGrant(G("dean", "faculty", F1))).toBe(true);
    expect(isValidGrant(G("dean", "global"))).toBe(false);
    expect(isValidGrant(G("tutor", "self"))).toBe(true);
    expect(isValidGrant(G("admin", "faculty", F1))).toBe(false);
  });
});
