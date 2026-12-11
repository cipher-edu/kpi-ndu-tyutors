/**
 * `/students/unassigned` — tyutorsiz faol talabalar (D-117). Faqat lokal baza (HEMIS sinxroni natijasi), HEMIS chaqirilmaydi.
 *
 * Tyutorsiz = `hemis_active` va faol (`valid_to is null`) `tutor_students` yozuvi YO'Q. Sabab (guruh bo'yicha):
 *  - `no_group`        — talabaning guruhi yo'q (HEMIS student-list'da guruh kelmagan / lokal guruh topilmagan);
 *  - `group_no_tutor`  — guruhga faol `tutor_groups` yo'q (HEMIS employee-list tutorGroups'da tayinlanmagan);
 *  - `group_conflict`  — guruh bir vaqtda 2+ tyutorda (konflikt, avtomatik yoyilmagan);
 *  - `not_spread`      — guruhda bitta tyutor bor, lekin talaba unga yoyilmagan (keyingi sinxron / qayta yoyish).
 * RBAC: `students.read` scope'i (dekan — faqat o'z fakulteti). Kodlar — `classifiers` NOMLARI bilan (D-66).
 * PII: telefon/manzil/pasport/PINFL QAYTMAYDI. Tezlik: CTE (bir marta materiallanadi), metrikalar faqat tyutorsizlar uchun.
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "../../db/client";
import { auditLog } from "../../db/schema/auth";
import { FeatureDisabledError, RateLimitError, ValidationError } from "../http/errors";
import { tashkentDate, type Actor, type RequestMeta } from "../http/service";
import { academicYears } from "../monitoring/academic";
import type { RbacContext } from "../rbac";
import { requirePermission, resolveScope } from "../rbac";
import { CSV_BOM, CSV_MIME, csvLine } from "../reports/csv";
import { EXPORT_MAX_ROWS, type ExportFormat } from "../reports/catalog";
import { XLSX_MIME, xlsxStream, type XlsxCell, type XlsxCellKind } from "../reports/xlsx";
import { redact } from "../security/redact";
import { hitRateLimit, RATE_RULES } from "../security/rate-limit";
import { isFeatureEnabled } from "../settings";
import { studentScopeWhere } from "./scope";

export const UNASSIGNED_REASONS = ["group_no_tutor", "group_conflict", "not_spread", "no_group"] as const;
export type UnassignedReason = (typeof UNASSIGNED_REASONS)[number];
export const REASON_LABEL: Record<UnassignedReason, string> = {
  group_no_tutor: "HEMIS'da guruhga tyutor tayinlanmagan",
  group_conflict: "Guruh ikki va undan ortiq tyutorda — konflikt",
  not_spread: "Guruhda tyutor bor, talaba hali yoyilmagan",
  no_group: "Guruhsiz",
};

export const UNASSIGNED_SORTS = ["name", "group", "faculty", "course", "year", "gpa_asc", "gpa_desc", "debt_desc", "contract_debt_desc"] as const;
export type UnassignedSort = (typeof UNASSIGNED_SORTS)[number];

/** Kesim o'lchamlari (URL parametr nomi = o'lcham kaliti). `none` — qiymat ko'rsatilmagan (NULL). */
export const FACETS = ["reason", "faculty", "etype", "eform", "course", "year", "payment", "lang"] as const;
export type FacetKey = (typeof FACETS)[number];

export type UnassignedFilter = {
  q?: string;
  faculty?: string;
  group?: string;
  etype?: string;
  eform?: string;
  course?: string;
  year?: string;
  payment?: string;
  lang?: string;
  reason?: string;
  gender?: string;
  sort?: UnassignedSort;
  page?: number;
  size?: number;
};

export type FacetItem = { value: string; label: string; n: number };

export type UnassignedOverview = {
  /** Scope ichidagi faol talabalar */
  activeStudents: number;
  /** Scope ichidagi tyutorsiz talabalar (filtrsiz) */
  unassigned: number;
  /** Faol talabasi bor guruhlar / ulardan faol tyutori yo'qlari */
  groupsTotal: number;
  groupsNoTutor: number;
  /** Tyutorsiz talabasi bor guruhlar */
  groupsWithUnassigned: number;
  reasons: { reason: UnassignedReason; label: string; n: number }[];
  /** `year_of_enter` to'ldirilgan tyutorsiz talabalar (0 → hali sinxronlanmagan) */
  yearKnown: number;
  asOf: string | null;
};

export type UnassignedRow = {
  id: string;
  fullName: string;
  studentIdNumber: string | null;
  gender: string | null;
  birthYear: number | null;
  faculty: string | null;
  specialty: string | null;
  groupId: string | null;
  group: string | null;
  course: string | null;
  semester: string | null;
  educationType: string | null;
  educationForm: string | null;
  language: string | null;
  yearOfEnter: number | null;
  payment: string | null;
  province: string | null;
  district: string | null;
  accommodation: string | null;
  livingStatus: string | null;
  social: string | null;
  gpa: number | null;
  attendancePct: number | null;
  debtSubjects: number | null;
  contractAmount: number | null;
  contractPaid: number | null;
  contractDebt: number | null;
  reason: UnassignedReason;
};

export type UnassignedGroupRow = {
  id: string;
  name: string;
  faculty: string | null;
  specialty: string | null;
  course: string | null;
  educationType: string | null;
  educationForm: string | null;
  language: string | null;
  /** Guruhdagi faol talabalar / ulardan tyutorsizlar */
  students: number;
  unassigned: number;
  reason: UnassignedReason;
  /** Faol tyutorlari (konflikt / yoyilmagan holatlar uchun) */
  tutors: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Za-z0-9_-]{1,20}$/;
const YEAR = /^\d{4}$/;

const rowsOf = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const isReason = (v: unknown): v is UnassignedReason => typeof v === "string" && (UNASSIGNED_REASONS as readonly string[]).includes(v);

/** URL qiymatlarini tozalash (whitelist). Noto'g'ri qiymat — e'tiborsiz (filtr qo'llanmaydi). */
export function cleanFilter(f: UnassignedFilter): UnassignedFilter {
  const code = (v?: string) => (v && (v === "none" || CODE.test(v)) ? v : undefined);
  return {
    q: f.q?.trim().slice(0, 100) || undefined,
    faculty: f.faculty && (f.faculty === "none" || UUID.test(f.faculty)) ? f.faculty : undefined,
    group: f.group && UUID.test(f.group) ? f.group : undefined,
    etype: code(f.etype),
    eform: code(f.eform),
    course: code(f.course),
    year: f.year && (f.year === "none" || YEAR.test(f.year)) ? f.year : undefined,
    payment: code(f.payment),
    lang: code(f.lang),
    reason: isReason(f.reason) ? f.reason : undefined,
    gender: code(f.gender),
    sort: (UNASSIGNED_SORTS as readonly string[]).includes(f.sort ?? "") ? f.sort : "name",
    page: Math.max(1, Math.floor(f.page ?? 1) || 1),
    size: Math.min(Math.max(Math.floor(f.size ?? 50) || 50, 10), 200),
  };
}

async function tableExists(name: string): Promise<boolean> {
  return rowsOf(await db.execute(sql`select to_regclass(${`public.${name}`}) is not null as ok`))[0]?.ok === true;
}

/** `col = v` yoki `v = none` → `col is null`. */
const eqOrNull = (col: SQL, v: string) => (v === "none" ? sql`${col} is null` : sql`${col} = ${v}`);

/**
 * Asosiy CTE'lar: `tgc` (guruh → faol tyutorlar soni), `u` (scope + filtrlar ichidagi tyutorsiz talabalar, sabab bilan).
 * `students` jadvali taxallussiz — `studentScopeWhere` `"students"."faculty_id"` ga bog'lanadi.
 */
function baseCtes(ctx: RbacContext, f: UnassignedFilter): SQL {
  const where: SQL[] = [sql`students.hemis_active`, sql`not exists (select 1 from tutor_students ts where ts.student_id = students.id and ts.valid_to is null)`];
  const scope = studentScopeWhere(ctx, "students.read");
  if (scope) where.push(scope);
  if (f.q) where.push(sql`(students.full_name ilike ${`%${f.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`} or students.student_id_number = ${f.q})`);
  if (f.faculty) where.push(f.faculty === "none" ? sql`students.faculty_id is null` : sql`students.faculty_id = ${f.faculty}`);
  if (f.group) where.push(sql`students.group_id = ${f.group}`);
  if (f.etype) where.push(eqOrNull(sql`students.education_type_code`, f.etype));
  if (f.eform) where.push(eqOrNull(sql`students.education_form_code`, f.eform));
  if (f.course) where.push(eqOrNull(sql`students.level_code`, f.course));
  if (f.year) where.push(f.year === "none" ? sql`students.year_of_enter is null` : sql`students.year_of_enter = ${Number(f.year)}`);
  if (f.payment) where.push(eqOrNull(sql`students.payment_form_code`, f.payment));
  if (f.lang) where.push(eqOrNull(sql`g.education_lang_code`, f.lang));
  if (f.gender) where.push(eqOrNull(sql`students.gender_code`, f.gender));
  return sql`tgc as (select tg.group_id, count(distinct tg.tutor_id)::int as n from tutor_groups tg where tg.valid_to is null group by 1),
    u0 as materialized (select students.id, students.full_name, students.student_id_number, students.gender_code, students.birth_year,
        students.faculty_id, students.group_id, students.level_code, students.semester_code, students.education_type_code,
        students.education_form_code, students.payment_form_code, students.year_of_enter, students.province_code, students.district_code,
        students.accommodation_code, students.living_status_code, students.social_category_code, students.gpa,
        g.name as group_name, g.hemis_id as group_hemis_id, g.specialty_name, g.education_lang_code as lang_code,
        case when students.group_id is null then 'no_group' when tgc.n is null then 'group_no_tutor' when tgc.n > 1 then 'group_conflict' else 'not_spread' end as reason
      from students left join groups g on g.id = students.group_id left join tgc on tgc.group_id = students.group_id
      where ${sql.join(where, sql` and `)}),
    u as materialized (select * from u0 ${f.reason ? sql`where u0.reason = ${f.reason}` : sql``})`;
}

const cls = (classifier: string, alias: string, col: SQL) =>
  sql`left join classifiers ${sql.raw(alias)} on ${sql.raw(alias)}.classifier = ${classifier} and ${sql.raw(alias)}.code = ${col}`;

/** Umumiy xulosa (faqat scope, filtrsiz) — sahifa tepasidagi kartalar. */
export async function getUnassignedOverview(ctx: RbacContext): Promise<UnassignedOverview> {
  requirePermission(ctx, "students.read");
  const scope = studentScopeWhere(ctx, "students.read");
  const sc = scope ? sql`and ${scope}` : sql``;
  const [r] = rowsOf(
    await db.execute(sql`with ${baseCtes(ctx, {})},
      act as (select students.group_id from students where students.hemis_active ${sc}),
      grp as (select distinct act.group_id from act where act.group_id is not null)
      select (select count(*)::int from act) as active_students,
        (select count(*)::int from u) as unassigned,
        (select count(*)::int from grp) as groups_total,
        (select count(*)::int from grp where not exists (select 1 from tgc where tgc.group_id = grp.group_id)) as groups_no_tutor,
        (select count(distinct u.group_id)::int from u) as groups_with_unassigned,
        (select count(u.year_of_enter)::int from u) as year_known,
        (select json_agg(json_build_object('reason', x.reason, 'n', x.n)) from (select u.reason, count(*)::int as n from u group by 1) x) as reasons,
        (select max(s.synced_at) from students s) as as_of`),
  );
  const rs = ((r?.reasons as { reason: string; n: number }[] | null) ?? []).filter((x) => isReason(x.reason));
  return {
    activeStudents: Number(r?.active_students ?? 0),
    unassigned: Number(r?.unassigned ?? 0),
    groupsTotal: Number(r?.groups_total ?? 0),
    groupsNoTutor: Number(r?.groups_no_tutor ?? 0),
    groupsWithUnassigned: Number(r?.groups_with_unassigned ?? 0),
    reasons: UNASSIGNED_REASONS.map((reason) => ({ reason, label: REASON_LABEL[reason], n: Number(rs.find((x) => x.reason === reason)?.n ?? 0) })),
    yearKnown: Number(r?.year_known ?? 0),
    asOf: r?.as_of ? new Date(String(r.as_of instanceof Date ? r.as_of.toISOString() : r.as_of)).toISOString() : null,
  };
}

/** Kesimlar (joriy filtrlar bilan): har o'lcham bo'yicha sonlar — yig'indisi filtrlangan jamiga teng (NULL → "none"). */
export async function getUnassignedFacets(ctx: RbacContext, filter: UnassignedFilter): Promise<{ total: number; facets: Record<FacetKey, FacetItem[]> }> {
  requirePermission(ctx, "students.read");
  const f = cleanFilter(filter);
  const res = rowsOf(
    await db.execute(sql`with ${baseCtes(ctx, f)},
      fc as (
        select 'reason' as dim, u.reason as k, count(*)::int as n from u group by 2
        union all select 'faculty', u.faculty_id::text, count(*)::int from u group by 2
        union all select 'etype', u.education_type_code, count(*)::int from u group by 2
        union all select 'eform', u.education_form_code, count(*)::int from u group by 2
        union all select 'course', u.level_code, count(*)::int from u group by 2
        union all select 'year', u.year_of_enter::text, count(*)::int from u group by 2
        union all select 'payment', u.payment_form_code, count(*)::int from u group by 2
        union all select 'lang', u.lang_code, count(*)::int from u group by 2)
      select fc.dim, fc.k, fc.n,
        case fc.dim
          when 'faculty' then (select d.name->>'uz' from departments d where d.id::text = fc.k)
          when 'etype' then (select c.name->>'uz' from classifiers c where c.classifier = 'h_education_type' and c.code = fc.k)
          when 'eform' then (select c.name->>'uz' from classifiers c where c.classifier = 'h_education_form' and c.code = fc.k)
          when 'course' then (select c.name->>'uz' from classifiers c where c.classifier = 'h_course' and c.code = fc.k)
          when 'payment' then (select c.name->>'uz' from classifiers c where c.classifier = 'h_payment_form' and c.code = fc.k)
          when 'lang' then (select c.name->>'uz' from classifiers c where c.classifier = 'h_language' and c.code = fc.k)
        end as label
      from fc`),
  );
  const facets = Object.fromEntries(FACETS.map((k) => [k, [] as FacetItem[]])) as Record<FacetKey, FacetItem[]>;
  for (const r of res) {
    const dim = String(r.dim) as FacetKey;
    if (!facets[dim]) continue;
    const k = str(r.k);
    const label =
      dim === "reason"
        ? isReason(k) ? REASON_LABEL[k] : String(k)
        : dim === "year"
          ? k ?? "Noma'lum (sinxron kutilmoqda)"
          : k === null
            ? "Ko'rsatilmagan"
            : str(r.label) ?? `Kod ${k} (klassifikatorda yo'q)`;
    facets[dim].push({ value: k ?? "none", label, n: Number(r.n ?? 0) });
  }
  for (const k of FACETS) {
    if (k === "reason") facets[k].sort((a, b) => UNASSIGNED_REASONS.indexOf(a.value as UnassignedReason) - UNASSIGNED_REASONS.indexOf(b.value as UnassignedReason));
    else if (k === "course" || k === "year") facets[k].sort((a, b) => (a.value === "none" ? 1 : b.value === "none" ? -1 : a.value.localeCompare(b.value)));
    else facets[k].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
  }
  const total = facets.reason.reduce((s, x) => s + x.n, 0);
  return { total, facets };
}

/** Metrikalar CTE'lari — faqat `u` talabalari uchun (GPA, qarz, davomat, kontrakt; registry bilan bir xil qoidalar). */
async function metricParts() {
  const [hasAcademic, hasAttendance, hasContracts] = await Promise.all([tableExists("student_academic"), tableExists("attendance_group_daily"), tableExists("student_contracts")]);
  const { closedYear } = hasAcademic ? await academicYears() : { closedYear: null };
  const ctes: SQL[] = [];
  if (hasAcademic)
    ctes.push(sql`acd as (select x.student_id, x.debt_subjects from student_academic x
        where x.student_id in (select id from u) and x.education_year = ${closedYear ?? ""}),
      acg as (select distinct on (y.student_id) y.student_id, y.gpa from student_academic y
        where y.student_id in (select id from u) and y.gpa > 0 order by y.student_id, y.education_year desc)`);
  if (hasAttendance)
    ctes.push(sql`at as (select d.group_hemis_id, round((sum(d.total_percent * greatest(coalesce(d.lessons, 1), 1)) / nullif(sum(greatest(coalesce(d.lessons, 1), 1)), 0))::numeric, 1) as pct
      from attendance_group_daily d where d.group_hemis_id in (select group_hemis_id from u)
        and d.day >= make_date(extract(year from current_date - interval '8 months')::int, 9, 1) and d.total_percent is not null group by 1)`);
  if (hasContracts)
    ctes.push(sql`ct as (select c.student_id, sum(c.amount) as amount, sum(coalesce(c.paid, 0)) as paid, greatest(sum(c.amount) - sum(coalesce(c.paid, 0)), 0) as debt
      from student_contracts c where c.student_id in (select id from u) and c.education_year = (select max(education_year) from student_contracts) group by 1)`);
  return {
    ctes: ctes.length ? sql`, ${sql.join(ctes, sql`, `)}` : sql``,
    joins: sql`${hasAcademic ? sql`left join acd on acd.student_id = u.id left join acg on acg.student_id = u.id` : sql``}
      ${hasAttendance ? sql`left join at on at.group_hemis_id = u.group_hemis_id` : sql``}
      ${hasContracts ? sql`left join ct on ct.student_id = u.id` : sql``}`,
    gpa: hasAcademic ? sql`coalesce(acg.gpa, nullif(u.gpa, 0))` : sql`nullif(u.gpa, 0)`,
    debt: hasAcademic ? sql`acd.debt_subjects` : sql`null::int`,
    att: hasAttendance ? sql`at.pct` : sql`null::numeric`,
    contract: hasContracts ? sql`ct.amount, ct.paid, ct.debt` : sql`null as amount, null as paid, null as debt`,
    contractDebt: hasContracts ? sql`ct.debt` : sql`null::numeric`,
  };
}

function mapRow(r: Record<string, unknown>): UnassignedRow {
  return {
    id: String(r.id),
    fullName: String(r.full_name),
    studentIdNumber: str(r.student_id_number),
    gender: str(r.gender),
    birthYear: num(r.birth_year),
    faculty: str(r.faculty),
    specialty: str(r.specialty_name),
    groupId: str(r.group_id),
    group: str(r.group_name),
    course: str(r.course),
    semester: str(r.semester),
    educationType: str(r.education_type),
    educationForm: str(r.education_form),
    language: str(r.language),
    yearOfEnter: num(r.year_of_enter),
    payment: str(r.payment),
    province: str(r.province),
    district: str(r.district),
    accommodation: str(r.accommodation),
    livingStatus: str(r.living),
    social: str(r.social),
    gpa: num(r.gpa),
    attendancePct: num(r.attendance_pct),
    debtSubjects: num(r.debt_subjects),
    contractAmount: num(r.amount),
    contractPaid: num(r.paid),
    contractDebt: num(r.debt),
    reason: isReason(r.reason) ? r.reason : "group_no_tutor",
  };
}

async function queryRows(ctx: RbacContext, f: UnassignedFilter, limit: number, offset: number): Promise<UnassignedRow[]> {
  const m = await metricParts();
  const order: Record<UnassignedSort, SQL> = {
    name: sql`u.full_name asc, u.id`,
    group: sql`u.group_name asc nulls last, u.full_name, u.id`,
    faculty: sql`dep.name->>'uz' asc nulls last, u.group_name, u.full_name, u.id`,
    course: sql`u.level_code asc nulls last, u.group_name, u.full_name, u.id`,
    year: sql`u.year_of_enter desc nulls last, u.full_name, u.id`,
    gpa_asc: sql`${m.gpa} asc nulls last, u.full_name, u.id`,
    gpa_desc: sql`${m.gpa} desc nulls last, u.full_name, u.id`,
    debt_desc: sql`coalesce(${m.debt}, 0) desc, u.full_name, u.id`,
    contract_debt_desc: sql`${m.contractDebt} desc nulls last, u.full_name, u.id`,
  };
  // Filtrlar korrelyatsiyasi (shakl × kurs) tufayli rejalashtiruvchi `u` ni ~1 qator deb baholab, metrika jadvallariga
  // nested loop (har talaba uchun to'liq skan) tanlashi mumkin — bitta so'rov uchun o'chiriladi (hash join).
  const res = await db.transaction(async (tx) => {
    await tx.execute(sql`set local enable_nestloop = off`);
    return tx.execute(sql`with ${baseCtes(ctx, f)}${m.ctes}
    select u.id, u.full_name, u.student_id_number, u.birth_year, u.group_id, u.group_name, u.specialty_name, u.year_of_enter, u.reason,
      dep.name->>'uz' as faculty,
      c_gender.name->>'uz' as gender, c_course.name->>'uz' as course, c_sem.name->>'uz' as semester,
      c_type.name->>'uz' as education_type, c_form.name->>'uz' as education_form, c_lang.name->>'uz' as language,
      c_pay.name->>'uz' as payment, c_prov.name->>'uz' as province, c_dist.name->>'uz' as district,
      c_acc.name->>'uz' as accommodation, c_liv.name->>'uz' as living, c_soc.name->>'uz' as social,
      ${m.gpa} as gpa, ${m.debt} as debt_subjects, ${m.att} as attendance_pct, ${m.contract}
    from u
      left join departments dep on dep.id = u.faculty_id
      ${cls("h_gender", "c_gender", sql`u.gender_code`)}
      ${cls("h_course", "c_course", sql`u.level_code`)}
      ${cls("h_semester", "c_sem", sql`u.semester_code`)}
      ${cls("h_education_type", "c_type", sql`u.education_type_code`)}
      ${cls("h_education_form", "c_form", sql`u.education_form_code`)}
      ${cls("h_language", "c_lang", sql`u.lang_code`)}
      ${cls("h_payment_form", "c_pay", sql`u.payment_form_code`)}
      ${cls("h_soato", "c_prov", sql`u.province_code`)}
      ${cls("h_soato", "c_dist", sql`u.district_code`)}
      ${cls("h_accommodation", "c_acc", sql`u.accommodation_code`)}
      ${cls("h_student_living_status", "c_liv", sql`u.living_status_code`)}
      ${cls("h_social_category", "c_soc", sql`u.social_category_code`)}
      ${m.joins}
    order by ${order[f.sort ?? "name"]}
    limit ${limit} offset ${offset}`);
  });
  return rowsOf(res).map(mapRow);
}

/** Talabalar ko'rinishi: sahifalangan qatorlar + filtrlangan jami. */
export async function listUnassignedStudents(ctx: RbacContext, filter: UnassignedFilter) {
  requirePermission(ctx, "students.read");
  const f = cleanFilter(filter);
  const [rows, cnt] = await Promise.all([
    queryRows(ctx, f, f.size!, (f.page! - 1) * f.size!),
    db.execute(sql`with ${baseCtes(ctx, f)} select count(*)::int as n from u`),
  ]);
  return { rows, total: Number(rowsOf(cnt)[0]?.n ?? 0), page: f.page!, size: f.size! };
}

/** Guruhlar ko'rinishi: tyutorsiz talabasi bor guruhlar (filtrlar bilan), tyutorsizlar soni bo'yicha. */
export async function listUnassignedGroups(ctx: RbacContext, filter: UnassignedFilter): Promise<UnassignedGroupRow[]> {
  requirePermission(ctx, "students.read");
  const f = cleanFilter(filter);
  const res = await db.execute(sql`with ${baseCtes(ctx, f)},
      ug as (select u.group_id, min(u.reason) as reason, count(*)::int as n from u where u.group_id is not null group by 1)
    select g.id, g.name, g.specialty_name, dep.name->>'uz' as faculty, ug.n as unassigned, ug.reason,
      (select count(*)::int from students s where s.group_id = g.id and s.hemis_active) as students,
      (select c.name->>'uz' from classifiers c where c.classifier = 'h_course'
         and c.code = coalesce(g.level_code, (select s.level_code from students s where s.group_id = g.id and s.hemis_active and s.level_code is not null
                                              group by s.level_code order by count(*) desc limit 1))) as course,
      (select c.name->>'uz' from classifiers c where c.classifier = 'h_education_type' and c.code = g.education_type_code) as education_type,
      (select c.name->>'uz' from classifiers c where c.classifier = 'h_education_form' and c.code = g.education_form_code) as education_form,
      (select c.name->>'uz' from classifiers c where c.classifier = 'h_language' and c.code = g.education_lang_code) as language,
      (select string_agg(distinct coalesce(e.full_name, '—'), ', ') from tutor_groups tg join tutors t on t.id = tg.tutor_id left join employees e on e.id = t.employee_id
         where tg.group_id = g.id and tg.valid_to is null) as tutors
    from ug join groups g on g.id = ug.group_id left join departments dep on dep.id = g.faculty_id
    order by ug.n desc, dep.name->>'uz', g.name
    limit 2000`);
  return rowsOf(res).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    faculty: str(r.faculty),
    specialty: str(r.specialty_name),
    course: str(r.course),
    educationType: str(r.education_type),
    educationForm: str(r.education_form),
    language: str(r.language),
    students: Number(r.students ?? 0),
    unassigned: Number(r.unassigned ?? 0),
    reason: isReason(r.reason) ? r.reason : "group_no_tutor",
    tutors: str(r.tutors),
  }));
}

/** Menyu badge'i: scope ichidagi tyutorsiz faol talabalar soni (60 s kesh, scope kaliti bo'yicha). */
const badgeCache = new Map<string, { at: number; n: number }>();
export async function countUnassigned(ctx: RbacContext): Promise<number> {
  const s = resolveScope(ctx, "students.read");
  if (s.kind === "none") return 0;
  const key = s.kind === "all" ? "all" : `${[...s.facultyIds].sort().join(",")}|${s.self ? ctx.tutorId : ""}`;
  const hit = badgeCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.n;
  const scope = studentScopeWhere(ctx, "students.read");
  const r = rowsOf(
    await db.execute(sql`select count(*)::int as n from students where students.hemis_active ${scope ? sql`and ${scope}` : sql``}
      and not exists (select 1 from tutor_students ts where ts.student_id = students.id and ts.valid_to is null)`),
  )[0];
  const n = Number(r?.n ?? 0);
  badgeCache.set(key, { at: Date.now(), n });
  return n;
}

/* ───────── eksport (reports bilan bir xil siyosat: flag, rate-limit, ≤ 20 000, audit fail-closed) ───────── */

type ExportCol = { key: keyof UnassignedRow | "n" | "reasonLabel"; header: string; kind: XlsxCellKind; width: number };
/** PII yo'q: telefon, manzil, pasport, PINFL ustunlari QO'SHILMAYDI. */
export const UNASSIGNED_EXPORT_COLUMNS: readonly ExportCol[] = [
  { key: "n", header: "№", kind: "int", width: 6 },
  { key: "fullName", header: "F.I.O.", kind: "text", width: 34 },
  { key: "studentIdNumber", header: "Talaba ID (HEMIS)", kind: "text", width: 16 },
  { key: "gender", header: "Jinsi", kind: "text", width: 8 },
  { key: "birthYear", header: "Tug'ilgan yili", kind: "int", width: 9 },
  { key: "faculty", header: "Fakultet", kind: "text", width: 30 },
  { key: "specialty", header: "Mutaxassislik", kind: "text", width: 34 },
  { key: "group", header: "Guruh", kind: "text", width: 14 },
  { key: "course", header: "Kurs", kind: "text", width: 9 },
  { key: "semester", header: "Semestr", kind: "text", width: 11 },
  { key: "educationType", header: "Ta'lim turi", kind: "text", width: 12 },
  { key: "educationForm", header: "Ta'lim shakli", kind: "text", width: 18 },
  { key: "language", header: "Ta'lim tili", kind: "text", width: 12 },
  { key: "yearOfEnter", header: "O'qishga kirgan yil", kind: "int", width: 10 },
  { key: "payment", header: "To'lov shakli", kind: "text", width: 16 },
  { key: "province", header: "Viloyat", kind: "text", width: 20 },
  { key: "district", header: "Tuman", kind: "text", width: 20 },
  { key: "accommodation", header: "Yashash joyi", kind: "text", width: 20 },
  { key: "livingStatus", header: "Hudud holati", kind: "text", width: 12 },
  { key: "social", header: "Ijtimoiy toifa", kind: "text", width: 26 },
  { key: "gpa", header: "GPA (5 ballik)", kind: "num2", width: 9 },
  { key: "attendancePct", header: "Davomat, % (guruh)", kind: "num1", width: 10 },
  { key: "debtSubjects", header: "Qarzdor fanlar", kind: "int", width: 9 },
  { key: "contractAmount", header: "Kontrakt summasi, so'm", kind: "int", width: 14 },
  { key: "contractPaid", header: "To'langan, so'm", kind: "int", width: 14 },
  { key: "contractDebt", header: "Kontrakt qarzi, so'm", kind: "int", width: 14 },
  { key: "reasonLabel", header: "Tyutorsizlik sababi", kind: "text", width: 36 },
];

function cellOf(c: ExportCol, r: UnassignedRow): XlsxCell {
  if (c.key === "reasonLabel") return REASON_LABEL[r.reason];
  const v = r[c.key as keyof UnassignedRow];
  if (v === null || v === undefined) return null;
  if (c.kind === "text") return String(v);
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return c.kind === "int" ? Math.round(n) : c.kind === "num2" ? Math.round(n * 100) / 100 : Math.round(n * 10) / 10;
}

function toStream(gen: AsyncGenerator<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      try {
        const { value, done } = await gen.next();
        if (done) ctrl.close();
        else ctrl.enqueue(value);
      } catch (e) {
        ctrl.error(e);
      }
    },
    async cancel() {
      await gen.return(undefined);
    },
  });
}

export async function exportUnassigned(ctx: Actor, filter: UnassignedFilter, format: ExportFormat, meta: RequestMeta = {}) {
  requirePermission(ctx, "students.read");
  requirePermission(ctx, "reports.export");
  if (!(await isFeatureEnabled("export.excel"))) throw new FeatureDisabledError("Eksport o'chirilgan (Sozlamalar → Funksiya kalitlari: export.excel)");
  const f = { ...cleanFilter(filter), page: 1 };
  const total = Number(rowsOf(await db.execute(sql`with ${baseCtes(ctx, f)} select count(*)::int as n from u`))[0]?.n ?? 0);
  if (total > EXPORT_MAX_ROWS) throw new ValidationError(`Juda ko'p qator (${total}). Bir faylda ko'pi bilan ${EXPORT_MAX_ROWS}.`, { rows: String(total) });
  const rl = await hitRateLimit(RATE_RULES.export, ctx.userId);
  if (rl.limited) throw new RateLimitError(`Soatiga ${RATE_RULES.export.max} ta eksport chegarasi. ${Math.ceil(rl.retryAfterMs / 60_000)} daqiqadan so'ng urining.`, rl.retryAfterMs / 1000);
  const scope = resolveScope(ctx, "students.read");
  const filters = Object.fromEntries(Object.entries(f).filter(([k, v]) => v !== undefined && k !== "page" && k !== "size"));
  // D-92: audit fail-closed — yozilmasa eksport boshlanmaydi.
  await db.insert(auditLog).values({
    action: "export.report",
    entity: "report",
    entityId: "students_unassigned",
    actorUserId: ctx.userId,
    actorLabel: ctx.user?.name ?? ctx.user?.login ?? null,
    actorRoles: [...new Set(ctx.grants.map((g) => g.role))],
    facultyId: f.faculty && f.faculty !== "none" ? f.faculty : null,
    after: redact({ type: "students_unassigned", format, rows: total, scope: scope.kind, filters }),
    ip: meta.ip?.slice(0, 64) ?? null,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
    requestId: meta.requestId?.slice(0, 64) ?? null,
  });
  const CHUNK = 2000;
  async function* chunks(): AsyncGenerator<XlsxCell[][]> {
    let i = 0;
    for (let off = 0; off < total; off += CHUNK) {
      const rows = await queryRows(ctx, f, CHUNK, off);
      if (!rows.length) break;
      yield rows.map((r) => UNASSIGNED_EXPORT_COLUMNS.map((c) => (c.key === "n" ? ++i : cellOf(c, r))));
    }
  }
  const now = new Date();
  const filename = `tyutorsiz_talabalar_${tashkentDate(now)}.${format}`;
  if (format === "csv") {
    const gen = (async function* () {
      const te = new TextEncoder();
      yield te.encode(CSV_BOM + csvLine(UNASSIGNED_EXPORT_COLUMNS.map((c) => c.header)));
      for await (const chunk of chunks()) yield te.encode(chunk.map((r) => csvLine(r)).join(""));
    })();
    return { filename, contentType: CSV_MIME, body: toStream(gen), rows: total };
  }
  const fmtTs = (d: Date) => new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Tashkent", dateStyle: "short", timeStyle: "short" }).format(d);
  const metaRows: XlsxCell[][] = [
    ["Hisobot", "Tyutorsiz talabalar"],
    ["Qatorlar soni", total],
    ["Filtrlar", Object.entries(filters).filter(([k, v]) => v && k !== "sort").map(([k, v]) => `${k}=${v}`).join("; ") || "Yo'q (ruxsat doirasidagi barcha tyutorsiz talabalar)"],
    ["Sabab", "Talabaning guruhiga HEMIS'da (employee-list tutorGroups) tyutor tayinlanmagan yoki biriktirish yoyilmagan"],
    ["O'qishga kirgan yil", "HEMIS student-list year_of_enter; bo'sh — keyingi tungi sinxronda (00:00) yuklanadi"],
    ["Manba", "Lokal baza (HEMIS sinxroni natijasi); HEMIS'ga to'g'ridan-to'g'ri so'rov yo'q"],
    ["Yaratilgan", fmtTs(now)],
    ["Maxfiylik", "Telefon, manzil, pasport va PINFL hisobotga kiritilmaydi"],
  ];
  const gen = xlsxStream(
    [
      { name: "Tyutorsiz talabalar", columns: UNASSIGNED_EXPORT_COLUMNS.map((c) => ({ header: c.header, kind: c.kind, width: c.width })), rows: chunks() },
      { name: "Ma'lumot", columns: [{ header: "Maydon", kind: "text", width: 22 }, { header: "Qiymat", kind: "text", width: 80 }], rows: [metaRows] },
    ],
    now,
  );
  return { filename, contentType: XLSX_MIME, body: toStream(gen), rows: total };
}

/* ───────── tyutor biriktirish formasi uchun ───────── */

export type AssignContext = {
  group: { id: string; name: string; facultyId: string | null; faculty: string | null; specialty: string | null; course: string | null; students: number; unassigned: number; tutors: string | null };
  tutors: { id: string; name: string; faculty: string | null; sameFaculty: boolean; students: number; normMax: number }[];
};

/** Guruh (scope ichida) + faol tyutorlar ro'yxati (avval guruh fakulteti). Guruh topilmasa / scope tashqarisi → null. */
export async function getAssignContext(ctx: RbacContext, groupId: string): Promise<AssignContext | null> {
  requirePermission(ctx, "tutors.manage");
  if (!UUID.test(groupId)) return null;
  const s = resolveScope(ctx, "tutors.manage");
  if (s.kind === "none") return null;
  const gScope = s.kind === "all" ? sql`` : s.facultyIds.length ? sql`and g.faculty_id in (${sql.join(s.facultyIds.map((x) => sql`${x}::uuid`), sql`, `)})` : sql`and false`;
  const [g] = rowsOf(
    await db.execute(sql`select g.id, g.name, g.faculty_id, g.specialty_name, dep.name->>'uz' as faculty,
        (select c.name->>'uz' from classifiers c where c.classifier = 'h_course' and c.code = coalesce(g.level_code,
           (select s.level_code from students s where s.group_id = g.id and s.hemis_active and s.level_code is not null group by 1 order by count(*) desc limit 1))) as course,
        (select count(*)::int from students s where s.group_id = g.id and s.hemis_active) as students,
        (select count(*)::int from students s where s.group_id = g.id and s.hemis_active
           and not exists (select 1 from tutor_students ts where ts.student_id = s.id and ts.valid_to is null)) as unassigned,
        (select string_agg(distinct coalesce(e.full_name, '—'), ', ') from tutor_groups tg join tutors t on t.id = tg.tutor_id left join employees e on e.id = t.employee_id
           where tg.group_id = g.id and tg.valid_to is null) as tutors
      from groups g left join departments dep on dep.id = g.faculty_id where g.id = ${groupId} ${gScope} limit 1`),
  );
  if (!g) return null;
  const tutors = rowsOf(
    await db.execute(sql`select t.id, e.full_name, dep.name->>'uz' as faculty, (t.faculty_id is not distinct from ${str(g.faculty_id)}::uuid) as same, t.norm_max,
        (select count(*)::int from tutor_students ts where ts.tutor_id = t.id and ts.valid_to is null) as students
      from tutors t join employees e on e.id = t.employee_id left join departments dep on dep.id = t.faculty_id
      where t.active ${s.kind === "all" ? sql`` : s.facultyIds.length ? sql`and t.faculty_id in (${sql.join(s.facultyIds.map((x) => sql`${x}::uuid`), sql`, `)})` : sql`and false`}
      order by 4 desc, e.full_name`),
  ).map((t) => ({ id: String(t.id), name: String(t.full_name), faculty: str(t.faculty), sameFaculty: t.same === true, students: Number(t.students ?? 0), normMax: Number(t.norm_max ?? 150) }));
  return {
    group: {
      id: String(g.id),
      name: String(g.name),
      facultyId: str(g.faculty_id),
      faculty: str(g.faculty),
      specialty: str(g.specialty_name),
      course: str(g.course),
      students: Number(g.students ?? 0),
      unassigned: Number(g.unassigned ?? 0),
      tutors: str(g.tutors),
    },
    tutors,
  };
}
