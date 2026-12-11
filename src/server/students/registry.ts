/**
 * `/monitoring/students` — talabalar reyestri (D-62 real ma'lumot, D-65 GPA 5 ballik, D-66 nomlar).
 * Faqat lokal baza (HEMIS sinxroni natijasi). HEMIS chaqirilmaydi.
 * Davomat/qarzdorlik jadvallari (B1: student_absence, student_academic, attendance_group_daily) hali migratsiya
 * qilinmagan bo'lishi mumkin — `to_regclass` bilan tekshiriladi, yo'q bo'lsa ustunlar NULL ("sinxronlanmagan").
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "../../db/client";
import type { RbacContext } from "../rbac";
import { requirePermission } from "../rbac";
import { academicYears } from "../monitoring/academic";
import { studentScopeWhere } from "./scope";

export const REGISTRY_SORTS = ["name", "contract_debt_desc", "gpa_desc", "gpa_asc", "att_asc", "att_desc", "absent_desc", "debt_desc", "group", "risk_desc"] as const;
export type RegistrySort = (typeof REGISTRY_SORTS)[number];
export const GPA_BANDS = ["none", "lt3", "3-3.5", "3.5-4", "4-4.5", "ge4.5"] as const;
export type GpaBand = (typeof GPA_BANDS)[number];

export type RegistryFilter = {
  q?: string;
  facultyId?: string;
  groupId?: string;
  tutorId?: string;
  /** Kontrakt to'lov bucketi (DQ-01): p0, lt25, p25, p50, p75, p100; D-130: `debt` — qarzdor (to'langan < summa) */
  contract?: string;
  /** D-130: kontrakt o'quv yili (`education_year`, "2026"); berilmasa — eng so'nggisi */
  contractYear?: string;
  /** D-130: ta'lim turi (`h_education_type` kodi: bakalavr / magistr) */
  etype?: string;
  /** "yes" — tyutori bor, "none" — tyutorsiz */
  tutor?: string;
  /** Davomat hududi: good (≥85), warn (75–85), bad (<75) */
  att?: string;
  course?: string;
  payment?: string;
  gender?: string;
  gpa?: GpaBand;
  /** D-125: yashash ma'lumoti — `filled` (ERP: turi + xarita nuqtasi) / `missing`. */
  living?: string;
  /** D-125: xavf zonasi — `red` | `yellow` | `green` | `none` (hisoblanmagan). */
  risk?: string;
  sort?: RegistrySort;
  page?: number;
  size?: number;
  /** Ichki (server eksporti, `server/reports`): sahifa hajmi chegarasi (standart 200, ko'pi bilan 5000). URL'dan berilmaydi. */
  maxSize?: number;
};

export type RegistryRow = {
  id: string;
  fullName: string;
  studentIdNumber: string | null;
  facultyName: string | null;
  groupName: string | null;
  course: string | null;
  payment: string | null;
  gender: string | null;
  social: string | null;
  gpa: number | null;
  debtSubjects: number | null;
  absentExcused: number | null;
  absentUnexcused: number | null;
  attendancePct: number | null;
  tutorName: string | null;
  /** Oxirgi o'quv yili kontrakti (so'm): summa, to'langan, qoldiq. Kontrakt bo'lmasa null. */
  contractAmount: number | null;
  contractPaid: number | null;
  contractDebt: number | null;
  /** Joriy semestr nomi (masalan "1-semestr") */
  semester: string | null;
  /** Tyutorning shu talabaga tashriflari soni (ERP + HEMIS) */
  visits: number;
  lastVisitAt: string | null;
  /** D-125: xavf balli (hisoblanmagan — null) va yashash ma'lumoti to'liqligi. */
  riskScore?: number | null;
  riskLevel?: string | null;
  riskCritical?: boolean;
  livingComplete?: boolean;
};

export type RegistrySummary = {
  total: number;
  avgGpa: number | null;
  gpaNone: number;
  lowGpa: number;
  withDebt: number | null;
  /** Kontrakt qarzi bor talabalar soni va jami qarz (so'm) */
  contractDebtors: number | null;
  contractDebtSum: number | null;
  avgAttendance: number | null;
  asOf: string | null;
  attendanceSynced: boolean;
  academicSynced: boolean;
};

const lbl = (classifier: string, col: SQL) =>
  sql<string | null>`(select c.name->>'uz' from classifiers c where c.classifier = ${classifier} and c.code = ${col})`;

async function tableExists(name: string): Promise<boolean> {
  const r = (await db.execute(sql`select to_regclass(${`public.${name}`}) is not null as ok`)) as unknown as { rows?: { ok: boolean }[] };
  return Boolean((r.rows ?? (r as unknown as { ok: boolean }[]))[0]?.ok);
}

const isUuid = (v?: string) => !!v && /^[0-9a-f-]{36}$/i.test(v);

export async function getStudentRegistry(ctx: RbacContext, f: RegistryFilter) {
  requirePermission(ctx, "students.read");
  const [hasAbsence, hasAcademic, hasAttendance] = await Promise.all([tableExists("student_absence"), tableExists("student_academic"), tableExists("attendance_group_daily")]);

  const where: SQL[] = [sql`students.hemis_active`];
  const scope = studentScopeWhere(ctx, "students.read");
  if (scope) where.push(scope);
  if (f.q?.trim()) where.push(sql`(students.full_name ilike ${`%${f.q.trim().replace(/[%_\\]/g, (m) => `\\${m}`)}%`} or students.student_id_number = ${f.q.trim()})`);
  if (isUuid(f.facultyId)) where.push(sql`students.faculty_id = ${f.facultyId}`);
  if (isUuid(f.groupId)) where.push(sql`students.group_id = ${f.groupId}`);
  const CB: Record<string, SQL> = {
    p0: sql`paid <= 0`,
    lt25: sql`paid > 0 and paid < amount * 0.25`,
    p25: sql`paid >= amount * 0.25 and paid < amount * 0.5`,
    p50: sql`paid >= amount * 0.5 and paid < amount * 0.75`,
    p75: sql`paid >= amount * 0.75 and paid < amount`,
    p100: sql`paid >= amount`,
    debt: sql`round(paid) < round(amount)`,
  };
  // D-130: kontrakt yili — tanlangan (to'g'ri format) yoki eng so'nggisi.
  const cYear = f.contractYear && /^\d{4}$/.test(f.contractYear) ? sql`${f.contractYear}` : sql`(select max(education_year) from student_contracts)`;
  if (f.contract && CB[f.contract] && (await tableExists("student_contracts")))
    where.push(sql`exists (select 1 from (select sum(c.amount) as amount, sum(coalesce(c.paid, 0)) as paid from student_contracts c
      where c.student_id = students.id and c.education_year = ${cYear}) k where k.amount > 0 and ${CB[f.contract]})`);
  if (f.etype && /^[A-Za-z0-9_-]{1,20}$/.test(f.etype)) where.push(sql`students.education_type_code = ${f.etype}`);
  if (f.tutor === "none" || f.tutor === "yes")
    where.push(sql`${f.tutor === "none" ? sql`not ` : sql``}exists (select 1 from tutor_students ts where ts.student_id = students.id and ts.valid_to is null)`);
  if (isUuid(f.tutorId)) where.push(sql`exists (select 1 from tutor_students ts where ts.student_id = students.id and ts.valid_to is null and ts.tutor_id = ${f.tutorId})`);
  if (f.course) where.push(sql`students.level_code = ${f.course}`);
  if (f.payment) where.push(sql`students.payment_form_code = ${f.payment}`);
  if (f.gender) where.push(sql`students.gender_code = ${f.gender}`);
  // D-125: yashash ma'lumoti (ERP) va xavf zonasi.
  const livingDone = sql`exists (select 1 from student_living sl where sl.student_id = students.id and sl.accommodation_code is not null and sl.geo_lat is not null)`;
  if (f.living === "filled") where.push(livingDone);
  if (f.living === "missing") where.push(sql`not ${livingDone}`);
  const RISK: Record<string, SQL> = {
    red: sql`rk.level = 'high'`,
    yellow: sql`rk.level = 'medium'`,
    green: sql`rk.level = 'stable'`,
    none: sql`rk.student_id is null`,
  };
  if (f.risk && RISK[f.risk]) where.push(RISK[f.risk]);
  // I-QW03: yagona GPA — student-gpa-list (GPA'li eng so'nggi yil) > student-list.avg_gpa (monitoring/academic.ts bilan bir xil).
  const gpaExpr = hasAcademic ? sql`coalesce(ac.gpa, nullif(students.gpa, 0))` : sql`nullif(students.gpa, 0)`;
  const band: Record<GpaBand, SQL> = {
    none: sql`${gpaExpr} is null`,
    lt3: sql`${gpaExpr} < 3`,
    "3-3.5": sql`${gpaExpr} >= 3 and ${gpaExpr} < 3.5`,
    "3.5-4": sql`${gpaExpr} >= 3.5 and ${gpaExpr} < 4`,
    "4-4.5": sql`${gpaExpr} >= 4 and ${gpaExpr} < 4.5`,
    "ge4.5": sql`${gpaExpr} >= 4.5`,
  };
  if (f.gpa && band[f.gpa]) where.push(band[f.gpa]);
  if (hasAttendance && f.att) {
    const z: Record<string, SQL> = { good: sql`at.pct >= 85`, warn: sql`at.pct >= 75 and at.pct < 85`, bad: sql`at.pct < 75` };
    if (z[f.att]) where.push(z[f.att]);
  }
  const w = sql.join(where, sql` and `);

  // Joriy (eng so'nggi) o'quv yili/semestr yozuvlari.
  // Tezlik: talaba bo'yicha lateral emas — oldindan agregatlangan CTE'lar (hash join), 17k+ qator uchun.
  const hasContracts = await tableExists("student_contracts");
  const ctes: SQL[] = [];
  if (hasAbsence)
    ctes.push(sql`ab as (select distinct on (a.student_id) a.student_id, a.absent_excused, a.absent_unexcused from student_absence a
      where a.student_id is not null order by a.student_id, a.education_year desc, a.semester desc),
      abs_sem as (select distinct a2.semester from student_absence a2 where a2.education_year = (select max(education_year) from student_absence))`);
  // I-QW02/05: qarzdor fanlar — oxirgi YOPILGAN o'quv yili (joriy ochiq yil siyrak → soxta 0).
  const { closedYear } = hasAcademic ? await academicYears() : { closedYear: null };
  if (hasAcademic)
    ctes.push(sql`acd as (select x.student_id, x.debt_subjects from student_academic x
        where x.student_id is not null and x.education_year = ${closedYear ?? ""}),
      acg as (select distinct on (y.student_id) y.student_id, y.gpa from student_academic y
        where y.student_id is not null and y.gpa > 0 order by y.student_id, y.education_year desc),
      ac as (select coalesce(acg.student_id, acd.student_id) as student_id, acd.debt_subjects, acg.gpa
             from acg full join acd on acd.student_id = acg.student_id)`);
  if (hasAttendance)
    ctes.push(sql`at as (select d.group_hemis_id, round((sum(d.total_percent * greatest(coalesce(d.lessons, 1), 1)) / nullif(sum(greatest(coalesce(d.lessons, 1), 1)), 0))::numeric, 1) as pct
      from attendance_group_daily d where d.day >= make_date(extract(year from current_date - interval '8 months')::int, 9, 1) and d.total_percent is not null group by 1)`);
  if (hasContracts)
    ctes.push(sql`ct as (select c.student_id, sum(c.amount) as amount, sum(coalesce(c.paid, 0)) as paid, greatest(round(sum(c.amount)) - round(sum(coalesce(c.paid, 0))), 0) as debt
      from student_contracts c where c.student_id is not null and c.education_year = ${cYear} group by 1)`);
  ctes.push(sql`vs as (select v.student_id, count(*)::int as n, max(v.visited_at) as last from visits v group by 1)`);
  const withSql = sql`with ${sql.join(ctes, sql`, `)} `;
  const absenceJoin = hasAbsence ? sql`left join ab on ab.student_id = students.id` : sql``;
  const academicJoin = hasAcademic ? sql`left join ac on ac.student_id = students.id` : sql``;
  const attendanceJoin = hasAttendance ? sql`left join at on at.group_hemis_id = g.hemis_id` : sql``;
  const contractJoin = hasContracts ? sql`left join ct on ct.student_id = students.id` : sql``;
  const visitJoin = sql`left join vs on vs.student_id = students.id`;
  // Yopilgan yil qatori yo'q (masalan 1-kurs, semestr yopilmagan) → NULL ("—"), soxta 0 emas.
  const debtExpr = hasAcademic ? sql`ac.debt_subjects` : sql`null::int`;
  // HEMIS student-absence-count-list faqat dars qoldirganlarni qaytaradi → ro'yxatda yo'q = 0 soat (jadval sinxronlangan bo'lsa).
  // I-QW05: 0 faqat talabaning joriy semestri sinxronlangan bo'lsa (ro'yxatda yo'q = qoldirmagan); aks holda NULL.
  const absSynced = sql`students.semester_code in (select semester from abs_sem)`;
  const excExpr = hasAbsence ? sql`case when ab.student_id is not null then ab.absent_excused when ${absSynced} then 0 end` : sql`null::int`;
  const unexcExpr = hasAbsence ? sql`case when ab.student_id is not null then ab.absent_unexcused when ${absSynced} then 0 end` : sql`null::int`;
  const attExpr = hasAttendance ? sql`at.pct` : sql`null::numeric`;

  const order: Record<RegistrySort, SQL> = {
    contract_debt_desc: hasContracts ? sql`ct.debt desc nulls last, students.full_name` : sql`students.full_name`,
    name: sql`students.full_name asc`,
    gpa_desc: sql`${gpaExpr} desc nulls last, students.full_name`,
    gpa_asc: sql`${gpaExpr} asc nulls last, students.full_name`,
    att_asc: sql`${attExpr} asc nulls last, students.full_name`,
    att_desc: sql`${attExpr} desc nulls last, students.full_name`,
    absent_desc: sql`coalesce(${unexcExpr}, 0) desc, students.full_name`,
    debt_desc: sql`coalesce(${debtExpr}, 0) desc, students.full_name`,
    group: sql`g.name asc nulls last, students.full_name`,
    risk_desc: sql`rk.score desc nulls last, students.full_name`,
  };
  const size = Math.min(Math.max(f.size ?? 50, 10), Math.min(Math.max(f.maxSize ?? 200, 200), 5000));
  const page = Math.max(f.page ?? 1, 1);

  const from = sql`from students
    left join groups g on g.id = students.group_id
    left join departments dep on dep.id = students.faculty_id
    left join student_risk_scores rk on rk.student_id = students.id
    ${absenceJoin} ${academicJoin} ${attendanceJoin} ${contractJoin} ${visitJoin}
    where ${w}`;

  const rowsRes = await db.execute(sql`${withSql}select students.id, students.full_name, students.student_id_number,
      dep.name->>'uz' as faculty_name, g.name as group_name,
      ${lbl("h_course", sql`students.level_code`)} as course,
      ${lbl("h_payment_form", sql`students.payment_form_code`)} as payment,
      ${lbl("h_gender", sql`students.gender_code`)} as gender,
      ${lbl("h_social_category", sql`students.social_category_code`)} as social,
      ${gpaExpr} as gpa, ${debtExpr} as debt_subjects, ${excExpr} as absent_excused, ${unexcExpr} as absent_unexcused, ${attExpr} as attendance_pct, ${lbl("h_semester", sql`students.semester_code`)} as semester,
      ${hasContracts ? sql`ct.amount, ct.paid, ct.debt` : sql`null as amount, null as paid, null as debt`}, coalesce(vs.n, 0) as visits, vs.last as last_visit,
      (select coalesce(e.full_name, t.id::text) from tutor_students ts join tutors t on t.id = ts.tutor_id left join employees e on e.id = t.employee_id
         where ts.student_id = students.id and ts.valid_to is null limit 1) as tutor_name,
      rk.score as risk_score, rk.level as risk_level, rk.critical as risk_critical, ${livingDone} as living_complete
    ${from}
    order by ${order[f.sort ?? "name"]}
    limit ${size} offset ${(page - 1) * size}`);

  const sumRes = await db.execute(sql`${withSql}select count(*)::int as total,
      round(avg(${gpaExpr})::numeric, 2) as avg_gpa,
      count(*) filter (where ${gpaExpr} is null)::int as gpa_none,
      count(*) filter (where ${gpaExpr} < 3)::int as low_gpa,
      ${hasAcademic ? sql`count(*) filter (where ac.debt_subjects > 0)::int` : sql`null::int`} as with_debt,
      round(avg(${attExpr})::numeric, 1) as avg_att,
      ${hasContracts ? sql`count(*) filter (where ct.debt > 0)::int as c_debtors, sum(ct.debt) as c_debt_sum` : sql`null::int as c_debtors, null as c_debt_sum`},
      max(students.synced_at) as as_of
    ${from}`);

  const rowsOf = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const s0 = rowsOf(sumRes)[0] ?? {};
  const summary: RegistrySummary = {
    total: Number(s0.total ?? 0),
    avgGpa: num(s0.avg_gpa),
    gpaNone: Number(s0.gpa_none ?? 0),
    lowGpa: Number(s0.low_gpa ?? 0),
    withDebt: num(s0.with_debt),
    contractDebtors: num(s0.c_debtors),
    contractDebtSum: num(s0.c_debt_sum),
    avgAttendance: num(s0.avg_att),
    asOf: s0.as_of ? new Date(String(s0.as_of)).toISOString() : null,
    attendanceSynced: hasAttendance && num(s0.avg_att) !== null,
    academicSynced: hasAcademic && num(s0.with_debt) !== null,
  };
  const rows: RegistryRow[] = rowsOf(rowsRes).map((r) => ({
    id: String(r.id),
    fullName: String(r.full_name),
    studentIdNumber: (r.student_id_number as string | null) ?? null,
    facultyName: (r.faculty_name as string | null) ?? null,
    groupName: (r.group_name as string | null) ?? null,
    course: (r.course as string | null) ?? null,
    payment: (r.payment as string | null) ?? null,
    gender: (r.gender as string | null) ?? null,
    social: (r.social as string | null) ?? null,
    gpa: num(r.gpa),
    debtSubjects: num(r.debt_subjects),
    absentExcused: num(r.absent_excused),
    absentUnexcused: num(r.absent_unexcused),
    attendancePct: num(r.attendance_pct),
    tutorName: (r.tutor_name as string | null) ?? null,
    semester: (r.semester as string | null) ?? null,
    contractAmount: num(r.amount),
    contractPaid: num(r.paid),
    contractDebt: num(r.debt),
    visits: Number(r.visits ?? 0),
    lastVisitAt: r.last_visit ? new Date(String(r.last_visit instanceof Date ? r.last_visit.toISOString() : r.last_visit)).toISOString() : null,
    riskScore: num(r.risk_score),
    riskLevel: (r.risk_level as string | null) ?? null,
    riskCritical: r.risk_critical === true,
    livingComplete: r.living_complete === true,
  }));
  return { rows, summary, page, size };
}

/** Filtr variantlari (real klassifikatorlar va scope ichidagi fakultet/guruhlar). */
export async function registryOptions(ctx: RbacContext, facultyId?: string) {
  requirePermission(ctx, "students.read");
  const scope = studentScopeWhere(ctx, "students.read");
  const scoped = scope ? sql`and ${scope}` : sql``;
  const rowsOf = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));
  const [fac, grp, cls] = await Promise.all([
    db.execute(sql`select dep.id, dep.name->>'uz' as name, count(*)::int n from students join departments dep on dep.id = students.faculty_id where students.hemis_active ${scoped} group by 1,2 order by 2`),
    isUuid(facultyId)
      ? db.execute(sql`select g.id, g.name, count(*)::int n from students join groups g on g.id = students.group_id where students.hemis_active and students.faculty_id = ${facultyId} ${scoped} group by 1,2 order by 2`)
      : Promise.resolve([] as unknown),
    db.execute(sql`select classifier, code, name->>'uz' as name from classifiers where classifier in ('h_course','h_payment_form','h_gender') order by classifier, code`),
  ]);
  const c = rowsOf(cls);
  const pick = (k: string) => c.filter((r) => r.classifier === k).map((r) => ({ value: String(r.code), label: String(r.name) }));
  return {
    faculties: rowsOf(fac).map((r) => ({ value: String(r.id), label: `${r.name} (${r.n})` })),
    groups: rowsOf(grp).map((r) => ({ value: String(r.id), label: `${r.name} (${r.n})` })),
    courses: pick("h_course"),
    payments: pick("h_payment_form"),
    genders: pick("h_gender"),
  };
}

export type StudentDetail = RegistryRow & {
  hemisId: number;
  birthYear: number | null;
  status: string | null;
  educationForm: string | null;
  educationType: string | null;
  living: string | null;
  accommodation: string | null;
  province: string | null;
  semester: string | null;
  tutorId: string | null;
  syncedAt: string | null;
  academicHistory: { educationYear: string; gpa: number | null; creditSum: number | null; subjects: number | null; debtSubjects: number | null }[];
  absenceHistory: { educationYear: string; semester: string; excused: number; unexcused: number; total: number }[];
  /** Qarzdor fanlar qaysi (oxirgi yopilgan) o'quv yili bo'yicha; `debtSubjects = null` bo'lsa — sabab (I-QW05). */
  debtYear: string | null;
  debtReason: "not_synced" | "semester_not_closed" | null;
  /** Davomat soatlari `null` bo'lsa — sabab (talaba semestri hali sinxronlanmagan). */
  absenceReason: "not_synced" | null;
  contractHistory: { educationYear: string; amount: number; paid: number; debt: number }[];
  visitList: { id: string; visitedAt: string; kind: string; tutorName: string | null; result: string | null }[];
  attendanceDays: number;
};

/** Bitta talaba (scope ichida) yoki null → sahifa 404. PII (telefon, manzil) bu yerda QAYTMAYDI. */
export async function getStudentDetail(ctx: RbacContext, id: string): Promise<StudentDetail | null> {
  requirePermission(ctx, "students.read");
  if (!isUuid(id)) return null;
  const scope = studentScopeWhere(ctx, "students.read");
  const rowsOf = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const [hasAbsence, hasAcademic] = await Promise.all([tableExists("student_absence"), tableExists("student_academic")]);
  const r0 = rowsOf(
    await db.execute(sql`select students.id, students.hemis_id, students.full_name, students.student_id_number, students.birth_year, students.gpa, students.synced_at,
      dep.name->>'uz' as faculty_name, g.name as group_name,
      ${lbl("h_course", sql`students.level_code`)} as course,
      ${lbl("h_payment_form", sql`students.payment_form_code`)} as payment,
      ${lbl("h_gender", sql`students.gender_code`)} as gender,
      ${lbl("h_social_category", sql`students.social_category_code`)} as social,
      ${lbl("h_student_status", sql`students.student_status_code`)} as status,
      ${lbl("h_education_form", sql`students.education_form_code`)} as education_form,
      ${lbl("h_education_type", sql`students.education_type_code`)} as education_type,
      ${lbl("h_student_living_status", sql`students.living_status_code`)} as living,
      ${lbl("h_accommodation", sql`students.accommodation_code`)} as accommodation,
      ${lbl("h_soato", sql`students.province_code`)} as province,
      ${lbl("h_semester", sql`students.semester_code`)} as semester,
      (select t.id from tutor_students ts join tutors t on t.id = ts.tutor_id where ts.student_id = students.id and ts.valid_to is null limit 1) as tutor_id,
      (select e.full_name from tutor_students ts join tutors t on t.id = ts.tutor_id join employees e on e.id = t.employee_id where ts.student_id = students.id and ts.valid_to is null limit 1) as tutor_name
    from students left join groups g on g.id = students.group_id left join departments dep on dep.id = students.faculty_id
    where students.id = ${id} ${scope ? sql`and ${scope}` : sql``} limit 1`),
  )[0];
  if (!r0) return null;
  // I-QW05: joriy ochiq yilning bo'sh qatori (GPA yo'q, fan 0, qarz 0) — tarixga kirmaydi (soxta "0 0 0").
  const academic = hasAcademic
    ? rowsOf(
        await db.execute(sql`select education_year, gpa, credit_sum, subjects, debt_subjects from student_academic
          where student_id = ${id} and (gpa is not null or coalesce(subjects, 0) > 0 or coalesce(debt_subjects, 0) > 0) order by education_year desc`),
      ).map((a) => ({
        educationYear: String(a.education_year),
        gpa: num(a.gpa),
        creditSum: num(a.credit_sum),
        subjects: num(a.subjects),
        debtSubjects: num(a.debt_subjects),
      }))
    : [];
  const absence = hasAbsence
    ? rowsOf(await db.execute(sql`select education_year, semester, absent_excused, absent_unexcused, total_absences from student_absence where student_id = ${id} order by education_year desc, semester desc`)).map((a) => ({
        educationYear: String(a.education_year),
        semester: String(a.semester ?? ""),
        excused: Number(a.absent_excused ?? 0),
        unexcused: Number(a.absent_unexcused ?? 0),
        total: Number(a.total_absences ?? 0),
      }))
    : [];
  const str = (v: unknown) => (v === null || v === undefined ? null : String(v));
  const { closedYear } = hasAcademic ? await academicYears() : { closedYear: null };
  // Qarz: oxirgi yopilgan yil (yoki undan oldingi eng so'nggi ma'lumotli yil); ochiq yil qatori ishlatilmaydi.
  const debtRow = academic.find((a) => closedYear !== null && a.educationYear <= closedYear && ((a.subjects ?? 0) > 0 || a.gpa !== null));
  const debtReason: StudentDetail["debtReason"] = debtRow ? null : hasAcademic ? "semester_not_closed" : "not_synced";
  // Davomat: ro'yxatda yo'q = 0 soat FAQAT talaba semestri sinxronlangan bo'lsa.
  const absSynced =
    hasAbsence && !absence.length
      ? rowsOf(
          await db.execute(sql`select exists (select 1 from student_absence a join students s on s.semester_code = a.semester
            where s.id = ${id} and a.education_year = (select max(education_year) from student_absence)) as ok`),
        )[0]?.ok === true
      : absence.length > 0;
  const [hasContracts, hasAttendance] = await Promise.all([tableExists("student_contracts"), tableExists("attendance_group_daily")]);
  const contracts = hasContracts
    ? rowsOf(await db.execute(sql`select education_year, sum(amount) as amount, sum(coalesce(paid, 0)) as paid from student_contracts where student_id = ${id} group by 1 order by 1 desc`)).map((c) => {
        const amount = Number(c.amount ?? 0);
        const paid = Number(c.paid ?? 0);
        return { educationYear: String(c.education_year), amount, paid, debt: Math.max(amount - paid, 0) };
      })
    : [];
  const visitList = rowsOf(
    await db.execute(sql`select v.id, v.visited_at, v.kind, v.result, e.full_name as tutor_name from visits v
      left join tutors t on t.id = v.tutor_id left join employees e on e.id = t.employee_id
      where v.student_id = ${id} order by v.visited_at desc limit 50`),
  ).map((v) => ({
    id: String(v.id),
    visitedAt: new Date(String(v.visited_at instanceof Date ? v.visited_at.toISOString() : v.visited_at)).toISOString(),
    kind: String(v.kind),
    tutorName: str(v.tutor_name),
    result: str(v.result),
  }));
  const att = hasAttendance
    ? rowsOf(
        await db.execute(sql`select round((sum(d.total_percent * greatest(coalesce(d.lessons, 1), 1)) / nullif(sum(greatest(coalesce(d.lessons, 1), 1)), 0))::numeric, 1) as pct,
          count(distinct d.day)::int as days
          from attendance_group_daily d join groups g on g.hemis_id = d.group_hemis_id join students s on s.group_id = g.id
          where s.id = ${id} and d.day >= make_date(extract(year from current_date - interval '8 months')::int, 9, 1) and d.total_percent is not null`),
      )[0]
    : undefined;
  return {
    id: String(r0.id),
    hemisId: Number(r0.hemis_id),
    fullName: String(r0.full_name),
    studentIdNumber: str(r0.student_id_number),
    facultyName: str(r0.faculty_name),
    groupName: str(r0.group_name),
    course: str(r0.course),
    payment: str(r0.payment),
    gender: str(r0.gender),
    social: str(r0.social),
    // I-QW03: yagona GPA — GPA'li eng so'nggi student-gpa-list yili > student-list.avg_gpa
    gpa: academic.find((a) => a.gpa !== null && a.gpa > 0)?.gpa ?? (num(r0.gpa) !== null && num(r0.gpa)! > 0 ? num(r0.gpa) : null),
    debtSubjects: debtRow?.debtSubjects ?? null,
    debtYear: debtRow?.educationYear ?? null,
    debtReason,
    absentExcused: absence[0]?.excused ?? (absSynced ? 0 : null),
    absentUnexcused: absence[0]?.unexcused ?? (absSynced ? 0 : null),
    absenceReason: absence.length || absSynced ? null : "not_synced",
    attendancePct: att?.pct == null ? null : Number(att.pct),
    tutorName: str(r0.tutor_name),
    contractAmount: contracts[0]?.amount ?? null,
    contractPaid: contracts[0]?.paid ?? null,
    contractDebt: contracts[0]?.debt ?? null,
    visits: visitList.length,
    lastVisitAt: visitList[0]?.visitedAt ?? null,
    contractHistory: contracts,
    visitList,
    attendanceDays: Number(att?.days ?? 0),
    tutorId: str(r0.tutor_id),
    birthYear: num(r0.birth_year),
    status: str(r0.status),
    educationForm: str(r0.education_form),
    educationType: str(r0.education_type),
    living: str(r0.living),
    accommodation: str(r0.accommodation),
    province: str(r0.province),
    semester: str(r0.semester),
    syncedAt: r0.synced_at ? new Date(String(r0.synced_at)).toISOString() : null,
    academicHistory: academic,
    absenceHistory: absence,
  };
}

const STRICT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * S-W4-02 / I-W401: yengil scope tekshiruvi — `/students/[id]/layout.tsx` uni `loading.tsx` oqimidan OLDIN chaqiradi,
 * shunda scope tashqarisi / mavjud bo'lmagan talaba HTTP 404 bilan qaytadi (oqim boshlangach status o'zgarmaydi).
 * Ruxsat yo'q → `ForbiddenError` (chaqiruvchi sahifa `requirePageUser("students.read")` bilan oldin 404 beradi).
 */
export async function studentVisible(ctx: RbacContext, id: string): Promise<boolean> {
  requirePermission(ctx, "students.read");
  if (!STRICT_UUID.test(id)) return false;
  const scope = studentScopeWhere(ctx, "students.read");
  const r = await db.execute(sql`select 1 as ok from students where students.id = ${id} ${scope ? sql`and ${scope}` : sql``} limit 1`);
  const rows = (r as { rows?: unknown[] }).rows ?? (r as unknown as unknown[]);
  return rows.length > 0;
}
