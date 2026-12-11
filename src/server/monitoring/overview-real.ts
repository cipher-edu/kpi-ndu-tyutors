/**
 * Dashboard "Umumiy" — REAL ma'lumot (D-62d: mock/demo yo'q). Faqat lokal baza (HEMIS sinxroni natijasi); HEMIS chaqirilmaydi.
 * Kodlar → nomlar `classifiers` jadvalidan (h_gender, h_accommodation, h_student_living_status, h_social_category, h_payment_form,
 * h_course, h_soato, h_student_status).
 *
 * SOURCE-MAP §4.2 / §10 B3-1 tuzatishlari:
 *  - "Yashash joyi" = `students.accommodation_code` + `h_accommodation` (student-list beradi, 17 070 ning hammasida manba bor).
 *    "Yashash holati" (yashil/sariq/qizil, `living_status_code`) faqat Tutor API'dan — alohida, qamrov bilan (`livingStatus`).
 *  - GPA (D-65d): 5 ballik; `gpa <= 0` yoki `null` → "Hali hisoblanmagan" (o'rtachaga va past GPA'ga kirmaydi); past GPA < 3.0.
 *  - Ma'lumoti yo'q bloklar soxta 0 emas: `{ value: null, reason }` (reasons.ts §7 kodlari): yuklama/qamrov (biriktirish yo'q),
 *    chetlatilganlar (E7), kontrakt (E13), davomat (E10/E11), risk (risk:score).
 *  - `inactive` — "oxirgi full sinxronda HEMIS'da ko'rilmagan" (chetlatilgan EMAS; UI yorlig'i "Faol emas (HEMIS)").
 */
import "server-only";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "../../db/client";
import { departments } from "../../db/schema/org";
import { students } from "../../db/schema/students";
import type { Permission, RbacContext } from "../rbac";
import { requirePermission, resolveScope } from "../rbac";
import { studentScopeWhere } from "../students";
import { tutorScopeWhere } from "../org";
import { effectiveGpaSql, LOW_GPA } from "./academic";
import { getDashboardOverview } from "./dashboard";
import { classifierAll, GENDER, isContractPayment, labelsOf } from "./labels";
import { have, lastSuccessAt, missing, tableHasRows, tutorApiCoverage, tutorLinkCoverage, type ReasonCode, type SourceInfo, type Sourced } from "./reasons";

export type RealSlice = { key: string; label: string; value: number };

/** D-65d: past GPA chegarasi (5 ballik shkala) — `academic.ts` da (yagona manba). */
export { LOW_GPA } from "./academic";

async function toSlices(classifier: string, buckets: { code: string | null; count: number }[]): Promise<RealSlice[]> {
  const names = await labelsOf(classifier, buckets.map((b) => b.code));
  return buckets.map((b) => ({ key: b.code ?? "none", label: b.code ? (names.get(b.code) ?? `Kod ${b.code}`) : "Ko'rsatilmagan", value: b.count }));
}

/** Foydalanuvchiga ko'rinadigan fakultetlar (real `departments`, kind=faculty). */
export async function facultyOptions(ctx: RbacContext, perm: Permission): Promise<{ id: string; name: string }[]> {
  const s = resolveScope(ctx, perm);
  const where: SQL[] = [eq(departments.kind, "faculty"), eq(departments.hemisActive, true)];
  if (s.kind === "none") return [];
  if (s.kind === "limited") {
    if (!s.facultyIds.length) return [];
    where.push(inArray(departments.id, s.facultyIds));
  }
  const rows = await db
    .select({ id: departments.id, name: sql<string>`${departments.name}->>'uz'` })
    .from(departments)
    .where(and(...where))
    .orderBy(sql`2`);
  return rows;
}

export type OverviewFilters = { facultyId?: string; course?: string };

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}

/** Talaba filtri (scope + faculty/course) — `students` jadvali ustida (join'larda ham). */
export function studentFilter(ctx: RbacContext, perm: Permission, f: OverviewFilters): SQL | undefined {
  return and(studentScopeWhere(ctx, perm), f.facultyId ? eq(students.facultyId, f.facultyId) : undefined, f.course ? eq(students.levelCode, f.course) : undefined);
}

/** DQ-01 kontrakt bucketlari (kesishmaydigan): 0, (0;25), [25;50), [50;75), [75;100), 100. Jami % = Σto'langan / Σsumma. */
export const CONTRACT_BUCKETS = [
  { key: "p0", label: "0%" },
  { key: "lt25", label: "0–25%" },
  { key: "p25", label: "25–50%" },
  { key: "p50", label: "50–75%" },
  { key: "p75", label: "75–99%" },
  { key: "p100", label: "100%" },
] as const;

export type ContractStats = { educationYear: string; slices: RealSlice[]; students: number; paidPct: number | null };

/** E13 `student_contracts` — eng so'nggi o'quv yili, talaba bo'yicha yig'ib (bir talabada bir necha shartnoma bo'lishi mumkin). */
export async function contractStats(where: SQL | undefined): Promise<Sourced<ContractStats>> {
  if (!(await tableHasRows("student_contracts"))) return missing("not_synced");
  const q = await db.execute(sql`
    with yr as (select max(education_year) as y from student_contracts),
    per as (
      select students.id as sid, sum(c.amount) as amount, sum(coalesce(c.paid, 0)) as paid
        from student_contracts c
        join students on students.id = c.student_id
       where c.education_year = (select y from yr) and ${where ?? sql`true`}
       group by students.id
    )
    select (select y from yr) as year,
           count(*)::int as n,
           (count(*) filter (where amount > 0 and paid <= 0))::int as p0,
           (count(*) filter (where amount > 0 and paid > 0 and paid < amount * 0.25))::int as lt25,
           (count(*) filter (where amount > 0 and paid >= amount * 0.25 and paid < amount * 0.5))::int as p25,
           (count(*) filter (where amount > 0 and paid >= amount * 0.5 and paid < amount * 0.75))::int as p50,
           (count(*) filter (where amount > 0 and paid >= amount * 0.75 and paid < amount))::int as p75,
           (count(*) filter (where amount > 0 and paid >= amount))::int as p100,
           sum(amount) as amount, sum(paid) as paid
      from per`);
  const r = rowsOf(q)[0] ?? {};
  const amount = Number(r.amount ?? 0);
  return have({
    educationYear: String(r.year ?? ""),
    students: Number(r.n ?? 0),
    slices: CONTRACT_BUCKETS.map((b) => ({ key: b.key, label: b.label, value: Number(r[b.key] ?? 0) })),
    paidPct: amount > 0 ? Math.round((Number(r.paid ?? 0) / amount) * 1000) / 10 : null,
  });
}

/** `h_student_status` dagi "chetlatilgan" kodlari (nom bo'yicha; kod qattiq yozilmaydi). */
export async function expelledStatusCodes(): Promise<string[]> {
  const all = await classifierAll("h_student_status");
  // HEMIS nomlari: "Chetlashgan" / "Chetlatilgan" ("Bekor qilingan" — qabul bekor, chetlatish emas)
  return [...all].filter(([, name]) => /chetla|отчисл|expel/i.test(name)).map(([code]) => code);
}

/**
 * E7 `student_status_events` — eng so'nggi o'quv yilida chetlatilgan talabalar soni.
 * Scope: talaba bizda bo'lsa uning fakulteti, aks holda HEMIS bo'lim id'si → `departments`.
 */
export async function expelledCount(ctx: RbacContext, perm: Permission, f: OverviewFilters): Promise<Sourced<number>> {
  if (!(await tableHasRows("student_status_events"))) return missing("not_synced");
  const codes = await expelledStatusCodes();
  if (!codes.length) return missing("mapping_missing");
  const s = resolveScope(ctx, perm);
  if (s.kind === "none") return have(0);
  const fac = sql`coalesce(s.faculty_id, d.id)`;
  const parts: SQL[] = [
    sql`e.status_code in (${sql.join(codes.map((c) => sql`${c}`), sql`, `)})`,
    sql`e.education_year = (select max(education_year) from student_status_events)`,
  ];
  if (s.kind === "limited") {
    const or: SQL[] = [];
    if (s.facultyIds.length) or.push(sql`${fac} in (${sql.join(s.facultyIds.map((x) => sql`${x}`), sql`, `)})`);
    if (s.self && ctx.tutorId) or.push(sql`exists (select 1 from tutor_students ts where ts.student_id = s.id and ts.valid_to is null and ts.tutor_id = ${ctx.tutorId})`);
    parts.push(or.length ? sql`(${sql.join(or, sql` or `)})` : sql`false`);
  }
  if (f.facultyId) parts.push(sql`${fac} = ${f.facultyId}`);
  if (f.course) parts.push(sql`coalesce(e.level_code, s.level_code) = ${f.course}`);
  const res = await db.execute(sql`
    select count(distinct e.student_hemis_id)::int as n
      from student_status_events e
      left join students s on s.id = e.student_id
      left join departments d on d.hemis_id = e.department_hemis_id
     where ${sql.join(parts, sql` and `)}`);
  return have(Number(rowsOf(res)[0]?.n ?? 0));
}

/** Davomat (E10/E11): jadval sinxronlangan bo'lsa ham "past davomat" formulasi (DQ-04) `attendance-stat` probe'idan keyin (Q-19). */
export async function attendanceReason(): Promise<ReasonCode> {
  const [absence, daily] = await Promise.all([tableHasRows("student_absence"), tableHasRows("attendance_group_daily")]);
  return absence || daily ? "not_computed" : "not_synced";
}

export async function getRealOverview(ctx: RbacContext, f: OverviewFilters) {
  requirePermission(ctx, "dashboard.read");
  const base = studentFilter(ctx, "dashboard.read", f);
  const active = and(base, eq(students.hemisActive, true));

  const group = async (col: AnyPgColumn, where: SQL | undefined) => {
    const rows = await db
      .select({ code: sql<string | null>`${col}`, count: sql<number>`count(*)::int` })
      .from(students)
      .where(where)
      .groupBy(sql`1`)
      .orderBy(sql`2 desc`);
    return rows.map((r) => ({ code: r.code, count: Number(r.count) }));
  };

  const [core, [tot], [inactive], gender, accommodation, livingStatus, social, payment, province, faculty, courseRows, links, tutorApi, synced, [risk], load] =
    await Promise.all([
      // I-QX01: fakultet/kurs filtri tashrif qamrovi va tyutor agregatlariga ham uzatiladi.
      getDashboardOverview(ctx, new Date(), f),
      // I-QW03: yagona GPA manbasi (`effectiveGpaSql`: student-gpa-list > student-list.avg_gpa) — /students, /me, monitoring bilan bir xil.
      db
        .execute(
          sql`select count(*)::int as total, round(avg(x.g)::numeric, 2) as avg_gpa, max(x.synced_at) as synced_at,
                     count(*) filter (where x.g < ${LOW_GPA})::int as g1,
                     count(*) filter (where x.g >= 3 and x.g < 3.5)::int as g2,
                     count(*) filter (where x.g >= 3.5 and x.g < 4)::int as g3,
                     count(*) filter (where x.g >= 4 and x.g < 4.5)::int as g4,
                     count(*) filter (where x.g >= 4.5)::int as g5,
                     count(*) filter (where x.g is null)::int as g_null
                from (select ${effectiveGpaSql(sql`"students"."id"`, sql`"students"."gpa"`)} as g, "students"."synced_at" from students where ${active ?? sql`true`}) x`,
        )
        .then((r) =>
          rowsOf(r).map((t) => ({
            total: Number(t.total ?? 0),
            avgGpa: t.avg_gpa == null ? null : Number(t.avg_gpa),
            syncedAt: t.synced_at == null ? null : t.synced_at instanceof Date ? t.synced_at.toISOString() : String(t.synced_at),
            g1: Number(t.g1 ?? 0),
            g2: Number(t.g2 ?? 0),
            g3: Number(t.g3 ?? 0),
            g4: Number(t.g4 ?? 0),
            g5: Number(t.g5 ?? 0),
            gNull: Number(t.g_null ?? 0),
          })),
        ),
      db.select({ n: sql<number>`count(*)::int` }).from(students).where(and(base, eq(students.hemisActive, false))),
      group(students.genderCode, active),
      group(students.accommodationCode, active),
      group(students.livingStatusCode, and(active, sql`${students.livingStatusCode} is not null`)),
      group(students.socialCategoryCode, active),
      group(students.paymentFormCode, active),
      group(students.provinceCode, active),
      db
        .select({ id: students.facultyId, name: sql<string | null>`${departments.name}->>'uz'`, count: sql<number>`count(*)::int` })
        .from(students)
        .leftJoin(departments, eq(departments.id, students.facultyId))
        .where(active)
        .groupBy(students.facultyId, departments.name)
        .orderBy(sql`3 desc`),
      db
        .select({ level: students.levelCode, pay: students.paymentFormCode, count: sql<number>`count(*)::int` })
        .from(students)
        .where(active)
        .groupBy(students.levelCode, students.paymentFormCode),
      // I-QW22: tyutor qamrovi scope (dekan — o'z fakulteti) + fakultet filtri bo'yicha.
      tutorLinkCoverage(and(tutorScopeWhere(ctx, "dashboard.read"), f.facultyId ? sql`tutors.faculty_id = ${f.facultyId}` : undefined)),
      tutorApiCoverage(and(tutorScopeWhere(ctx, "dashboard.read"), f.facultyId ? sql`tutors.faculty_id = ${f.facultyId}` : undefined)),
      lastSuccessAt(["students", "tutor_links", "status_events", "contracts", "attendance", "student_gpa"]),
      db
        .select({
          n: sql<number>`count(*)::int`,
          high: sql<number>`count(*) filter (where r.level = 'high')::int`,
          medium: sql<number>`count(*) filter (where r.level = 'medium')::int`,
          critical: sql<number>`count(*) filter (where r.critical)::int`,
          computedAt: sql<string | null>`max(r.computed_at)`,
        })
        .from(students)
        .innerJoin(sql`student_risk_scores r`, sql`r.student_id = ${students.id}`)
        .where(active),
      // Yuklama: faqat biriktirilgan talabasi bor tyutorlar (scope + filtrlar talabalarga) — o'rtacha va median
      db
        .execute(
          sql`select count(*)::int as tutors,
                     round(avg(x.n)::numeric, 1) as avg,
                     percentile_cont(0.5) within group (order by x.n) as median,
                     round(avg(x.norm_max)::numeric, 0) as norm,
                     (count(*) filter (where x.n > x.norm_max))::int as over
                from (select t.id, t.norm_max,
                             (select count(*) from tutor_students ts join students on students.id = ts.student_id
                               where ts.tutor_id = t.id and ts.valid_to is null and students.hemis_active and ${base ?? sql`true`}) as n
                        from tutors t where t.active) x
               where x.n > 0`,
        )
        .then((r) => rowsOf(r)[0] ?? {}),
    ]);
  const [contract, expelled, attReason] = await Promise.all([contractStats(active), expelledCount(ctx, "dashboard.read", f), attendanceReason()]);

  const total = Number(tot?.total ?? 0);
  const female = gender.find((g) => g.code === GENDER.female)?.count ?? 0;
  const [courseNames, payNames] = await Promise.all([
    labelsOf("h_course", courseRows.map((r) => r.level)),
    labelsOf("h_payment_form", courseRows.map((r) => r.pay)),
  ]);
  const courses = new Map<string, { course: string; grant: number; contract: number }>();
  for (const r of courseRows) {
    const key = r.level ?? "none";
    const row = courses.get(key) ?? { course: r.level ? (courseNames.get(r.level) ?? r.level) : "Ko'rsatilmagan", grant: 0, contract: 0 };
    if (isContractPayment(r.pay, payNames.get(r.pay ?? ""))) row.contract += Number(r.count);
    else row.grant += Number(r.count);
    courses.set(key, row);
  }

  const noLinks = links.linkedStudents === 0;
  const livingTotal = livingStatus.reduce((a, b) => a + b.count, 0);
  const lowGpa = Number(tot?.g1 ?? 0);
  const ungraded = Number(tot?.gNull ?? 0);
  const riskN = Number(risk?.n ?? 0);
  const livingReason: ReasonCode = tutorApi.connected ? "partial_tutor_api" : "tutor_api_not_connected";

  const reasons: Record<string, ReasonCode> = {};
  if (noLinks) Object.assign(reasons, { load: "no_tutor_links", visits: "no_tutor_links" });
  if (!livingTotal) reasons.livingStatus = livingReason;
  if (expelled.reason) reasons.expelled = expelled.reason;
  if (contract.reason) reasons.contract = contract.reason;
  reasons.attendance = attReason;
  reasons.lowAttendance = attReason;
  if (!riskN) reasons.risk = "not_computed";

  const sources: SourceInfo[] = [
    { key: "students", label: "HEMIS student-list", asOf: synced.students ?? null, reason: synced.students ? null : "not_synced" },
    { key: "tutor_links", label: "Tyutor biriktirishlari", asOf: synced.tutor_links ?? null, reason: noLinks ? "no_tutor_links" : null },
    { key: "status_events", label: "HEMIS student-meta-log-list", asOf: synced.status_events ?? null, reason: expelled.reason },
    { key: "contracts", label: "HEMIS contract-list", asOf: synced.contracts ?? null, reason: contract.reason },
    { key: "attendance", label: "HEMIS attendance-stat", asOf: synced.attendance ?? null, reason: attReason },
  ];

  type Load = { tutors: number; avg: number; median: number; norm: number | null; over: number };
  type Cov = { visited: number; assigned: number; notVisited: number; pct: number | null };
  type Risk = { high: number; medium: number; critical: number; computedAt: string | null };
  type Living = { slices: RealSlice[]; covered: number; of: number };
  const accommodationSlices = await toSlices("h_accommodation", accommodation);

  return {
    asOf: tot?.syncedAt ? new Date(tot.syncedAt).toISOString() : null,
    total,
    female,
    male: total - female,
    avgGpa: tot?.avgGpa == null ? null : Number(tot.avgGpa),
    /** GPA < 3.0 (D-65d), baholanganlar orasida. */
    lowGpa,
    /** GPA yo'q / 0 — "Hali hisoblanmagan" (o'rtachaga kirmaydi). */
    ungraded,
    /** Oxirgi full sinxronda HEMIS'da ko'rilmagan (chetlatilgan + ta'til + bitirgan aralashmasi) — "chetlatilgan" EMAS. */
    inactive: Number(inactive?.n ?? 0),
    /** E7: eng so'nggi o'quv yilida chetlatilganlar. */
    expelled,
    gpaBands: [
      { key: "lt3", label: "3.0 dan past", value: lowGpa },
      { key: "3-3.5", label: "3.0–3.49", value: Number(tot?.g2 ?? 0) },
      { key: "3.5-4", label: "3.5–3.99", value: Number(tot?.g3 ?? 0) },
      { key: "4-4.5", label: "4.0–4.49", value: Number(tot?.g4 ?? 0) },
      { key: "ge4.5", label: "4.5–5.0", value: Number(tot?.g5 ?? 0) },
      { key: "none", label: "Hali hisoblanmagan", value: ungraded },
    ],
    tutors: core.tutors,
    visits: core.visits,
    /** Tyutor yuklamasi — faqat biriktirilgan talabasi bor tyutorlar; biriktirish yo'q → `no_tutor_links`. */
    load: noLinks
      ? missing<Load>("no_tutor_links")
      : have<Load>({ tutors: Number(load.tutors ?? 0), avg: Number(load.avg ?? 0), median: Number(load.median ?? 0), norm: load.norm == null ? null : Number(load.norm), over: Number(load.over ?? 0) }),
    /** Uyga tashrif qamrovi (o'quv yili boshidan) — maxraj biriktirilgan talabalar. */
    visitCoverage: noLinks
      ? missing<Cov>("no_tutor_links")
      : have<Cov>({ visited: core.visits.visitedStudents, assigned: core.visits.assignedStudents, notVisited: core.visits.notVisited, pct: core.visits.coveragePct }),
    risk: riskN
      ? have<Risk>({ high: Number(risk?.high ?? 0), medium: Number(risk?.medium ?? 0), critical: Number(risk?.critical ?? 0), computedAt: risk?.computedAt ? new Date(risk.computedAt).toISOString() : null })
      : missing<Risk>("not_computed"),
    lowAttendance: missing<number>(attReason),
    attendance: missing<RealSlice[]>(attReason),
    contract,
    gender: await toSlices("h_gender", gender),
    /** "Yashash joyi" (turar joy turi) — `h_accommodation` (`living` — eski nom, F2 mosligi uchun). */
    living: accommodationSlices,
    accommodation: accommodationSlices,
    /** "Yashash holati" (yashil/sariq/qizil) — faqat Tutor API; qamrov `covered / of`. */
    livingStatus: livingTotal ? have<Living>({ slices: await toSlices("h_student_living_status", livingStatus), covered: livingTotal, of: total }) : missing<Living>(livingReason),
    social: await toSlices("h_social_category", social),
    payment: await toSlices("h_payment_form", payment),
    regions: (await toSlices("h_soato", province)).slice(0, 15),
    faculties: faculty.map((r) => ({ key: r.id ?? "none", label: r.name ?? "Fakultet ko'rsatilmagan", value: Number(r.count) })),
    courses: [...courses.values()].sort((a, b) => a.course.localeCompare(b.course, "uz")),
    coverage: { linkedTutors: links.linkedTutors, totalTutors: links.totalTutors, tutorApi: tutorApi.connected },
    reasons,
    sources,
  };
}
