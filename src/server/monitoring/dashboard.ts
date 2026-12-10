/**
 * B3 · `GET /dashboard/overview` ("Umumiy" tab, BRIEF Namuna 1). Lokal baza agregatlari (HEMIS keshi + ERP), HEMIS chaqirilmaydi.
 * Kodlar (jins, yashash, to'lov shakli…) HEMIS klassifikator kodlari sifatida qaytadi — nomlar `classifiers` jadvalidan (UI).
 * Fakultet scope'i: faqat o'z fakulteti talabalari/tyutorlari.
 */
import "server-only";
import { and, eq, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "../../db/client";
import { departments } from "../../db/schema/org";
import { students } from "../../db/schema/students";
import { academicYearStart, type Actor } from "../http/service";
import { tutorScopeWhere } from "../org";
import { requirePermission } from "../rbac";
import { studentScopeWhere } from "../students";

type Bucket = { code: string | null; count: number };

async function groupBy(col: AnyPgColumn, where: SQL | undefined): Promise<Bucket[]> {
  const rows = await db
    .select({ code: sql<string | null>`${col}`, count: sql<number>`count(*)::int` })
    .from(students)
    .where(where)
    .groupBy(sql`1`)
    .orderBy(sql`2 desc`);
  return rows.map((r) => ({ code: r.code, count: Number(r.count) }));
}

/** I-QX01: "Umumiy" sahifa filtrlari (fakultet/kurs) — talaba agregatlari va tashrif qamroviga qo'llanadi. */
export type DashboardOverviewFilters = { facultyId?: string; course?: string };

export async function getDashboardOverview(actor: Actor, now = new Date(), f: DashboardOverviewFilters = {}) {
  requirePermission(actor, "dashboard.read");
  const scope = studentScopeWhere(actor, "dashboard.read");
  const where = and(
    scope,
    eq(students.hemisActive, true),
    f.facultyId ? eq(students.facultyId, f.facultyId) : undefined,
    f.course ? eq(students.levelCode, f.course) : undefined,
  );
  const since = academicYearStart(now);

  const [[totals], byGender, byLiving, bySocial, byPayment, byLevel, byStatus, byFacultyRaw, [risk], [tutorAgg], [visitAgg]] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*)::int`,
        avgGpa: sql<number | null>`round(avg(${students.gpa})::numeric, 2)`,
        lowGpa: sql<number>`count(*) filter (where ${students.gpa} < 3)::int`,
        syncedAt: sql<string | null>`max(${students.syncedAt})`,
      })
      .from(students)
      .where(where),
    groupBy(students.genderCode, where),
    groupBy(students.livingStatusCode, where),
    groupBy(students.socialCategoryCode, where),
    groupBy(students.paymentFormCode, where),
    groupBy(students.levelCode, where),
    groupBy(students.studentStatusCode, where),
    db
      .select({ facultyId: students.facultyId, name: sql<string | null>`${departments.name}->>'uz'`, count: sql<number>`count(*)::int` })
      .from(students)
      .leftJoin(departments, eq(departments.id, students.facultyId))
      .where(where)
      .groupBy(students.facultyId, departments.name)
      .orderBy(sql`3 desc`),
    db
      .select({
        high: sql<number>`count(*) filter (where r.level = 'high')::int`,
        medium: sql<number>`count(*) filter (where r.level = 'medium')::int`,
        stable: sql<number>`count(*) filter (where r.level = 'stable')::int`,
        critical: sql<number>`count(*) filter (where r.critical)::int`,
      })
      .from(students)
      .innerJoin(sql`student_risk_scores r`, sql`r.student_id = ${students.id}`)
      .where(where),
    db
      .select({
        tutors: sql<number>`count(*)::int`,
        avgLoad: sql<number | null>`round(avg(x.n)::numeric, 1)`,
        avgNormMax: sql<number | null>`round(avg(x.norm_max)::numeric, 0)`,
        overloaded: sql<number>`count(*) filter (where x.n > x.norm_max)::int`,
        underloaded: sql<number>`count(*) filter (where x.n < x.norm_min)::int`,
      })
      .from(
        sql`(select tutors.id, tutors.norm_min, tutors.norm_max, (select count(*) from tutor_students ts where ts.tutor_id = tutors.id and ts.valid_to is null) as n
             from tutors where tutors.active and ${tutorScopeWhere(actor, "dashboard.read") ?? sql`true`}
             and ${f.facultyId ? sql`tutors.faculty_id = ${f.facultyId}` : sql`true`}) x`,
      ),
    db
      .select({
        assigned: sql<number>`count(*)::int`,
        visited: sql<number>`count(*) filter (where exists (select 1 from visits v where v.student_id = students.id and v.deleted_at is null and v.visited_at >= ${since.toISOString()}::timestamptz))::int`,
      })
      .from(students)
      .where(and(where, sql`exists (select 1 from tutor_students ts where ts.student_id = ${students.id} and ts.valid_to is null)`)),
  ]);

  const assigned = Number(visitAgg?.assigned ?? 0);
  const visited = Number(visitAgg?.visited ?? 0);
  return {
    asOf: totals?.syncedAt ? new Date(totals.syncedAt).toISOString() : null,
    students: {
      total: Number(totals?.total ?? 0),
      avgGpa: totals?.avgGpa === null || totals?.avgGpa === undefined ? null : Number(totals.avgGpa),
      lowGpa: Number(totals?.lowGpa ?? 0),
      byGender,
      byLivingStatus: byLiving,
      bySocialCategory: bySocial,
      byPaymentForm: byPayment,
      byLevel,
      byStatus,
      byFaculty: byFacultyRaw.map((f) => ({ facultyId: f.facultyId, name: f.name, count: Number(f.count) })),
    },
    risk: {
      high: Number(risk?.high ?? 0),
      medium: Number(risk?.medium ?? 0),
      stable: Number(risk?.stable ?? 0),
      critical: Number(risk?.critical ?? 0),
    },
    tutors: {
      total: Number(tutorAgg?.tutors ?? 0),
      avgLoad: tutorAgg?.avgLoad === null || tutorAgg?.avgLoad === undefined ? null : Number(tutorAgg.avgLoad),
      avgNormMax: tutorAgg?.avgNormMax === null || tutorAgg?.avgNormMax === undefined ? null : Number(tutorAgg.avgNormMax),
      overloaded: Number(tutorAgg?.overloaded ?? 0),
      underloaded: Number(tutorAgg?.underloaded ?? 0),
    },
    visits: {
      since: since.toISOString(),
      assignedStudents: assigned,
      visitedStudents: visited,
      notVisited: Math.max(0, assigned - visited),
      coveragePct: assigned > 0 ? Math.round((visited / assigned) * 1000) / 10 : null,
    },
  };
}
