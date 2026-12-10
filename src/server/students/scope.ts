/**
 * B3 · Talaba scope'i (§5.2): fakultet → `students.faculty_id IN (…)`; self (tyutor) → faol `tutor_students` biriktirishi.
 * B2 `scopeWhere` faqat to'g'ridan-to'g'ri ustunlarni biladi — talaba–tyutor bog'lanishi subquery bilan.
 */
import "server-only";
import { inArray, or, sql, type SQL } from "drizzle-orm";
import { students } from "../../db/schema/students";
import { resolveScope, type Permission, type RbacContext } from "../rbac";

const FALSE = sql`false`;

export function studentScopeWhere(ctx: RbacContext, perm: Permission): SQL | undefined {
  const s = resolveScope(ctx, perm);
  if (s.kind === "all") return undefined;
  if (s.kind === "none") return FALSE;
  const parts: SQL[] = [];
  if (s.facultyIds.length) parts.push(inArray(students.facultyId, s.facultyIds));
  if (s.self && ctx.tutorId) {
    parts.push(
      sql`exists (select 1 from tutor_students ts where ts.student_id = ${students.id} and ts.valid_to is null and ts.tutor_id = ${ctx.tutorId})`,
    );
  }
  if (!parts.length) return FALSE;
  return parts.length === 1 ? parts[0] : or(...parts);
}
