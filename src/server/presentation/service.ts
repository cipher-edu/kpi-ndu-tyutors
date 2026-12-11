/**
 * D-132 · Taqdimot (`/presentation`) ma'lumoti — FAQAT lokal baza, faqat o'qish, HEMIS chaqirilmaydi.
 * Qayta ishlatiladi (o'zgartirilmasdan):
 *  - `getLeadershipDashboard` (D-122): davr, tyutorlar (KPI, tashrif normasi, kompozit indeks), fakultet reytingi, chorak dinamikasi;
 *  - `listUnassignedGroups` (D-117): tyutorsiz guruhlar; `livingCompletionByFaculty` (D-125): yashash ma'lumoti;
 *  - `contractYears` (D-130): kontrakt yili; `academicYears`: yopilgan o'quv yili; `resolvePeriod`: chorak/oldingi chorak.
 * Talaba kesimidagi ko'rsatkichlar — bitta "kub" so'rovi (fakultet × kurs × jins × shakl × to'lov), ta'riflar D-122/D-130 bilan bir xil:
 *  davomat — `attendance_group_daily` (guruh, darslar bo'yicha og'irlikli, chorak oralig'i), akademik qarz — yopilgan yil,
 *  kontrakt qarzi — oxirgi yil, talaba bo'yicha round(summa) − round(to'lov), GPA — oxirgi GPA > 0, xavf — `student_risk_scores`.
 * Talaba ismlari DTO'ga kirmaydi (faqat agregat); tyutor ismlari — faqat peshqadamlar/past norma ro'yxatlarida.
 * Kesh: 90 s (doira + filtr kaliti).
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "../../db/client";
import { contractYears, eduYearLabel } from "../finance/contract-debt";
import { getLeadershipDashboard, resolvePeriod, type LeadershipDto, type TutorRow } from "../leadership/service";
import { effectiveFaculties } from "../leadership/access";
import { livingCompletionByFaculty } from "../living/service";
import { academicYears } from "../monitoring/academic";
import type { RbacContext } from "../rbac";
import { listUnassignedGroups } from "../students/unassigned";
import { presentationAccess, serviceContext, compareFaculties, type PresentationAccess } from "./access";
import {
  buildAlerts,
  buildHighlights,
  deltaOf,
  groupCube,
  loadBuckets,
  metricsOf,
  NONE_KEY,
  totalCube,
  type CubeRow,
  type Delta,
  type Dim,
  type Insight,
  type InsightInput,
  type Metrics,
  type NamedMetrics,
} from "./calc";

export type PresentationFilters = { year?: string | null; quarter?: string | null; faculty?: string | null; course?: string | null; gender?: string | null; compare?: string | null };

export type Opt = { id: string; name: string };
export type Slice = { key: string; name: string; m: Metrics };
export type GroupAtt = { id: string; name: string; faculty: string | null; students: number; pct: number };
export type TutorBrief = { id: string; name: string; faculty: string | null; students: number; value: number | null; category: string | null };
export type FacultyRank = { id: string | null; name: string; score: number | null; rank: number | null; kpiAvg: number | null; kpiN: number; visitPct: number | null; attendancePct: number | null; academicDebtPct: number | null; tutors: number };

export type CompareSide = { id: string; name: string; m: Metrics; rank: FacultyRank | null; courses: Slice[] };

export type PresentationDto = {
  access: PresentationAccess;
  faculties: Opt[];
  lockedFacultyId: string | null;
  selectedFacultyId: string | null;
  selectedFacultyName: string | null;
  years: { key: string; name: string }[];
  year: { key: string; name: string } | null;
  quarters: { id: string; name: string; no: number }[];
  quarter: { id: string; name: string; startsOn: string; endsOn: string } | null;
  prevQuarter: { id: string; name: string } | null;
  course: string | null;
  gender: string | null;
  courseOptions: Opt[];
  genderOptions: Opt[];
  sources: { attendance: boolean; academic: boolean; contracts: boolean; risk: boolean; closedYear: string | null; contractYear: string | null; riskComputedAt: string | null };
  total: Metrics;
  byFaculty: Slice[];
  byCourse: Slice[];
  byGender: Slice[];
  byForm: Slice[];
  /** Fakultet × kurs (heatmap) — tanlangan doira */
  byFacultyCourse: { faculty: string; course: string; m: Metrics }[];
  /** Kurs × jins (talabalar soni) — stacked ustunlar uchun */
  byCourseGender: { course: string; gender: string; n: number }[];
  byPayment: Slice[];
  tutors: {
    active: number;
    withStudents: number;
    avgLoad: number | null;
    buckets: { key: string; label: string; n: number }[];
    byFaculty: { id: string | null; name: string; tutors: number; students: number; unassigned: number }[];
    unassignedGroups: number;
    unassignedGroupsTop: { id: string; name: string; faculty: string | null; course: string | null; students: number; unassigned: number }[];
    livingPct: number | null;
  };
  attendance: { delta: Delta; topGroups: GroupAtt[]; bottomGroups: GroupAtt[] };
  visits: {
    count: number;
    prevCount: number | null;
    approved: number;
    rejected: number;
    pending: number;
    normPct: number | null;
    prevNormPct: number | null;
    byFaculty: { id: string | null; name: string; count: number; approved: number; normPct: number | null }[];
    lowNorm: TutorBrief[];
    lowNormCount: number;
  };
  kpi: {
    avg: number | null;
    prevAvg: number | null;
    evaluated: number;
    tutors: number;
    note: string | null;
    byFaculty: FacultyRank[];
    categories: { name: string; n: number }[];
  };
  /** Chorak dinamikasi (D-122, oxirgi 4 chorak; tanlangan doira) */
  dynamics: LeadershipDto["dynamics"];
  /** Fakultetlar reytingi (D-122 reyting balli), o'rin bo'yicha; bahosizlar oxirida */
  ranking: FacultyRank[];
  leaders: { faculties: FacultyRank[]; tutors: TutorBrief[]; basis: "kpi" | "index" };
  highlights: Insight[];
  alerts: Insight[];
  compare: [CompareSide, CompareSide] | null;
  notes: { tutorFilters: string | null; kpi: string | null; visits: string | null; attendance: string | null; academic: string | null; contracts: string | null; risk: string | null };
  generatedAt: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Za-z0-9_-]{1,20}$/;

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}
const num = (v: unknown): number => (v === null || v === undefined || v === "" ? 0 : Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));
const tashkentToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());
const idList = (ids: readonly string[]) =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

async function tableHas(name: string): Promise<boolean> {
  const r = rowsOf(await db.execute(sql`select to_regclass(${`public.${name}`}) is not null as ok`))[0];
  if (r?.ok !== true) return false;
  return rowsOf(await db.execute(sql`select exists (select 1 from ${sql.identifier(name)}) as ok`))[0]?.ok === true;
}

const attCte = (name: string, from: string, to: string) =>
  sql`${sql.identifier(name)} as (select d.group_hemis_id, sum(d.total_percent * greatest(coalesce(d.lessons, 1), 1)) / nullif(sum(greatest(coalesce(d.lessons, 1), 1)), 0) as pct
    from attendance_group_daily d where d.day between ${from}::date and ${to}::date and d.total_percent is not null group by 1)`;

type Src = { attendance: boolean; academic: boolean; contracts: boolean; risk: boolean; closedYear: string | null; contractYear: string | null };
type Range = { from: string; to: string } | null;

/** Talabalar filtri (alias `s`): doira fakultetlari, kurs, jins. */
function studentWhere(facultyIds: string[] | null, course: string | null, gender: string | null): SQL {
  const parts: SQL[] = [sql`s.hemis_active`];
  if (facultyIds) parts.push(facultyIds.length ? sql`s.faculty_id in (${idList(facultyIds)})` : sql`false`);
  if (course) parts.push(sql`s.level_code = ${course}`);
  if (gender) parts.push(sql`s.gender_code = ${gender}`);
  return sql.join(parts, sql` and `);
}

async function cube(src: Src, where: SQL, cur: Range, prev: Range): Promise<CubeRow[]> {
  const ctes: SQL[] = [
    sql`sel as (select s.id, s.group_id, s.faculty_id, s.level_code, s.gender_code, s.education_form_code, s.payment_form_code, s.gpa from students s where ${where})`,
    sql`tl as (select distinct on (ts.student_id) ts.student_id, ts.tutor_id from tutor_students ts join sel on sel.id = ts.student_id where ts.valid_to is null order by ts.student_id, ts.valid_from desc)`,
  ];
  const att = src.attendance && cur;
  const attp = src.attendance && prev;
  if (att) ctes.push(attCte("at", cur.from, cur.to));
  if (attp) ctes.push(attCte("atp", prev.from, prev.to));
  const acd = src.academic && src.closedYear;
  if (acd) ctes.push(sql`acd as (select x.student_id, max(x.debt_subjects) as debt from student_academic x join sel on sel.id = x.student_id where x.education_year = ${src.closedYear} group by 1)`);
  if (src.academic) ctes.push(sql`acg as (select distinct on (y.student_id) y.student_id, y.gpa from student_academic y join sel on sel.id = y.student_id where y.gpa > 0 order by y.student_id, y.education_year desc)`);
  if (src.contracts && src.contractYear)
    ctes.push(sql`ct0 as (select c.student_id, round(coalesce(sum(c.amount), 0)) as amount, round(sum(coalesce(c.paid, 0))) as paid from student_contracts c join sel on sel.id = c.student_id
      where c.education_year = ${src.contractYear} group by 1), ct as (select *, greatest(amount - paid, 0) as debt from ct0)`);
  const ct = src.contracts && src.contractYear;
  const gpaExpr = src.academic ? sql`coalesce(acg.gpa, nullif(sel.gpa, 0))` : sql`nullif(sel.gpa, 0)`;
  const res = await db.execute(sql`with ${sql.join(ctes, sql`, `)}
    select sel.faculty_id, sel.level_code, sel.gender_code, sel.education_form_code, sel.payment_form_code,
      count(*)::int as n, count(tl.tutor_id)::int as assigned,
      ${att ? sql`count(at.pct)::int as att_n, coalesce(sum(at.pct), 0)::float as att_sum,` : sql`0 as att_n, 0 as att_sum,`}
      ${attp ? sql`count(atp.pct)::int as attp_n, coalesce(sum(atp.pct), 0)::float as attp_sum,` : sql`0 as attp_n, 0 as attp_sum,`}
      ${acd ? sql`count(acd.student_id)::int as acad_n, (count(*) filter (where acd.debt > 0))::int as acad_debtors,` : sql`0 as acad_n, 0 as acad_debtors,`}
      count(${gpaExpr})::int as gpa_n, coalesce(sum(${gpaExpr}), 0)::float as gpa_sum, (count(*) filter (where ${gpaExpr} < 3))::int as gpa_low,
      ${
        ct
          ? sql`count(ct.student_id)::int as c_n, (count(*) filter (where ct.debt > 0))::int as c_debtors, coalesce(sum(ct.debt), 0)::float as c_debt,
          coalesce(sum(ct.amount), 0)::float as c_amount, coalesce(sum(ct.paid), 0)::float as c_paid,`
          : sql`0 as c_n, 0 as c_debtors, 0 as c_debt, 0 as c_amount, 0 as c_paid,`
      }
      ${src.risk ? sql`count(rk.student_id)::int as risk_n, (count(*) filter (where rk.level = 'high'))::int as risk_high, (count(*) filter (where rk.level = 'medium'))::int as risk_medium` : sql`0 as risk_n, 0 as risk_high, 0 as risk_medium`}
    from sel left join tl on tl.student_id = sel.id
      ${att || attp ? sql`left join groups g on g.id = sel.group_id` : sql``}
      ${att ? sql`left join at on at.group_hemis_id = g.hemis_id` : sql``}
      ${attp ? sql`left join atp on atp.group_hemis_id = g.hemis_id` : sql``}
      ${acd ? sql`left join acd on acd.student_id = sel.id` : sql``}
      ${src.academic ? sql`left join acg on acg.student_id = sel.id` : sql``}
      ${ct ? sql`left join ct on ct.student_id = sel.id` : sql``}
      ${src.risk ? sql`left join student_risk_scores rk on rk.student_id = sel.id` : sql``}
    group by 1, 2, 3, 4, 5`);
  return rowsOf(res).map((r) => ({
    faculty: str(r.faculty_id),
    level: str(r.level_code),
    gender: str(r.gender_code),
    form: str(r.education_form_code),
    payment: str(r.payment_form_code),
    n: num(r.n),
    assigned: num(r.assigned),
    attN: num(r.att_n),
    attSum: num(r.att_sum),
    attpN: num(r.attp_n),
    attpSum: num(r.attp_sum),
    acadN: num(r.acad_n),
    acadDebtors: num(r.acad_debtors),
    gpaN: num(r.gpa_n),
    gpaSum: num(r.gpa_sum),
    gpaLow: num(r.gpa_low),
    cN: num(r.c_n),
    cDebtors: num(r.c_debtors),
    cDebt: num(r.c_debt),
    cAmount: num(r.c_amount),
    cPaid: num(r.c_paid),
    riskN: num(r.risk_n),
    riskHigh: num(r.risk_high),
    riskMedium: num(r.risk_medium),
  }));
}

async function groupAttendance(src: Src, where: SQL, cur: Range): Promise<GroupAtt[]> {
  if (!src.attendance || !cur) return [];
  const res = await db.execute(sql`with ${attCte("at", cur.from, cur.to)}
    select g.id, g.name, dep.name->>'uz' as faculty, count(*)::int as students, max(at.pct)::float as pct
    from students s join groups g on g.id = s.group_id join at on at.group_hemis_id = g.hemis_id left join departments dep on dep.id = g.faculty_id
    where ${where} group by g.id, g.name, dep.name->>'uz' having count(*) >= 5`);
  return rowsOf(res).map((r) => ({ id: String(r.id), name: String(r.name ?? "—"), faculty: str(r.faculty)?.replace(/\s+/g, " ").trim() ?? null, students: num(r.students), pct: Math.round(num(r.pct) * 10) / 10 }));
}

async function visitStats(where: SQL, cur: Range, prev: Range) {
  if (!cur) return { rows: [] as { faculty: string | null; status: string; cur: number; prev: number }[] };
  const p = prev ?? { from: "1900-01-01", to: "1900-01-01" };
  const res = await db.execute(sql`with v as (select v.review_status, s.faculty_id, (v.visited_at at time zone 'Asia/Tashkent')::date as d
      from visits v join students s on s.id = v.student_id where v.deleted_at is null and ${where})
    select faculty_id, review_status, (count(*) filter (where d between ${cur.from}::date and ${cur.to}::date))::int as cur,
      (count(*) filter (where d between ${p.from}::date and ${p.to}::date))::int as prev
    from v group by 1, 2`);
  return { rows: rowsOf(res).map((r) => ({ faculty: str(r.faculty_id), status: String(r.review_status), cur: num(r.cur), prev: num(r.prev) })) };
}

async function labels(facultyIds: string[]): Promise<{ cls: Map<string, string>; deps: Map<string, string> }> {
  const [c, d] = await Promise.all([
    db.execute(sql`select classifier, code, name->>'uz' as name from classifiers where classifier in ('h_course', 'h_gender', 'h_education_form', 'h_payment_form')`),
    facultyIds.length ? db.execute(sql`select id, name->>'uz' as name from departments where id in (${idList(facultyIds)})`) : Promise.resolve([]),
  ]);
  return {
    cls: new Map(rowsOf(c).map((r) => [`${r.classifier}:${r.code}`, String(r.name ?? r.code)])),
    deps: new Map(rowsOf(d).map((r) => [String(r.id), String(r.name ?? "—").replace(/\s+/g, " ").trim()])),
  };
}

async function filterOptions(facultyIds: string[] | null): Promise<{ level: string[]; gender: string[] }> {
  const w = studentWhere(facultyIds, null, null);
  const res = await db.execute(sql`select 'level' as k, s.level_code as c from students s where ${w} and s.level_code is not null group by 2
    union all select 'gender', s.gender_code from students s where ${w} and s.gender_code is not null group by 2`);
  const rows = rowsOf(res);
  const of = (k: string) => rows.filter((r) => r.k === k).map((r) => String(r.c)).sort((a, b) => a.localeCompare(b, "uz", { numeric: true }));
  return { level: of("level"), gender: of("gender") };
}

async function riskComputedAt(enabled: boolean): Promise<string | null> {
  if (!enabled) return null;
  const r = rowsOf(await db.execute(sql`select max(computed_at) as at from student_risk_scores`))[0];
  return r?.at ? new Date(String(r.at)).toISOString() : null;
}

const facultyRank = (r: LeadershipDto["facultyRows"][number]): FacultyRank => ({
  id: r.id,
  name: r.name.replace(/\s+/g, " ").trim(),
  score: r.score,
  rank: r.rank,
  kpiAvg: r.kpiAvg,
  kpiN: r.kpiN,
  visitPct: r.visitPct,
  attendancePct: r.attendancePct,
  academicDebtPct: r.academicDebtPct,
  tutors: r.tutors,
});
const tutorBrief = (t: TutorRow, value: number | null): TutorBrief => ({ id: t.id, name: t.name, faculty: t.facultyName?.replace(/\s+/g, " ").trim() ?? null, students: t.students, value, category: t.category });

async function compute(actor: RbacContext, f: PresentationFilters): Promise<PresentationDto> {
  const access = presentationAccess(actor.grants);
  const svc = serviceContext(actor, access);
  if (!svc) throw new Error("presentation: access denied");
  const requested = f.faculty && UUID.test(f.faculty) ? f.faculty.toLowerCase() : null;
  const eff = effectiveFaculties(access, requested);
  const scopeIds = access.kind === "faculties" ? access.facultyIds : null;
  const course = f.course && CODE.test(f.course) ? f.course : null;
  const gender = f.gender && CODE.test(f.gender) ? f.gender : null;
  const selectedFacultyId = eff.facultyIds && eff.facultyIds.length === 1 ? eff.facultyIds[0]! : null;

  const today = tashkentToday();
  const [period, years, closed, hasAtt, hasAcad, hasCt, hasRisk] = await Promise.all([
    resolvePeriod({ year: f.year, quarter: f.quarter }, today),
    contractYears().catch(() => [] as string[]),
    academicYears().catch(() => ({ closedYear: null, openYear: null })),
    tableHas("attendance_group_daily"),
    tableHas("student_academic"),
    tableHas("student_contracts"),
    tableHas("student_risk_scores"),
  ]);
  const src: Src = { attendance: hasAtt, academic: hasAcad, contracts: hasCt, risk: hasRisk, closedYear: hasAcad ? closed.closedYear : null, contractYear: years[0] ?? null };
  const q = period.quarter;
  const sorted = [...period.allQuarters].sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const qi = q ? sorted.findIndex((x) => x.id === q.id) : -1;
  const pq = qi > 0 ? sorted[qi - 1]! : null;
  const cur: Range = q ? { from: q.startsOn, to: q.endsOn < today ? q.endsOn : today } : null;
  const prev: Range = pq ? { from: pq.startsOn, to: pq.endsOn } : null;

  const leadF = { year: period.year?.key ?? null, quarter: q?.id ?? null };
  const scopeWhere = studentWhere(scopeIds, course, gender);
  const selWhere = studentWhere(eff.facultyIds, course, gender);

  const [leadAll, leadSel, rows, groups, vis, opts, unGroups, living, riskAt] = await Promise.all([
    getLeadershipDashboard(svc, { ...leadF, faculty: null }),
    selectedFacultyId ? getLeadershipDashboard(svc, { ...leadF, faculty: selectedFacultyId }) : Promise.resolve(null),
    cube(src, scopeWhere, cur, prev),
    groupAttendance(src, selWhere, cur),
    visitStats(selWhere, cur, prev),
    filterOptions(scopeIds),
    listUnassignedGroups(svc, { faculty: selectedFacultyId ?? undefined, course: course ?? undefined, gender: gender ?? undefined }).catch(() => []),
    livingCompletionByFaculty(svc, selectedFacultyId).catch(() => null),
    riskComputedAt(hasRisk),
  ]);
  const lead = leadSel ?? leadAll;

  const facIds = [...new Set(rows.map((r) => r.faculty).filter((x): x is string => !!x))];
  const { cls, deps } = await labels(facIds);
  const lbl = (c: string, code: string) => (code === NONE_KEY ? "Ko'rsatilmagan" : (cls.get(`${c}:${code}`) ?? code));
  const facName = (id: string) => (id === NONE_KEY ? "Fakultet ko'rsatilmagan" : (deps.get(id) ?? "—"));

  const inSel = (r: CubeRow) => !eff.facultyIds || (r.faculty !== null && eff.facultyIds.includes(r.faculty));
  const slices = (dim: Dim, c: string, keep?: (r: CubeRow) => boolean): Slice[] =>
    [...groupCube(rows, dim, keep).entries()].map(([key, s]) => ({ key, name: dim === "faculty" ? facName(key) : lbl(c, key), m: metricsOf(s) }));
  const byCode = (a: Slice, b: Slice) => (a.key === NONE_KEY ? 1 : b.key === NONE_KEY ? -1 : a.key.localeCompare(b.key, "uz", { numeric: true }));

  const total = metricsOf(totalCube(rows, inSel));
  const byFaculty = slices("faculty", "").sort((a, b) => b.m.students - a.m.students);
  const byCourse = slices("level", "h_course", inSel).sort(byCode);
  const byGender = slices("gender", "h_gender", inSel).sort(byCode);
  const byForm = slices("form", "h_education_form", inSel).sort((a, b) => b.m.students - a.m.students);
  const byPayment = slices("payment", "h_payment_form", inSel).sort((a, b) => b.m.students - a.m.students);

  const cg = new Map<string, number>();
  for (const r of rows) if (inSel(r)) {
    const k = `${r.level ?? NONE_KEY}|${r.gender ?? NONE_KEY}`;
    cg.set(k, (cg.get(k) ?? 0) + r.n);
  }
  const byCourseGender = [...cg.entries()].map(([k, n]) => {
    const [course, gender] = k.split("|") as [string, string];
    return { course, gender, n };
  });

  const fcMap = new Map<string, CubeRow[]>();
  for (const r of rows) if (inSel(r)) {
    const k = `${r.faculty ?? NONE_KEY}|${r.level ?? NONE_KEY}`;
    fcMap.set(k, [...(fcMap.get(k) ?? []), r]);
  }
  const byFacultyCourse = [...fcMap.entries()].map(([k, rs]) => {
    const [faculty, course] = k.split("|") as [string, string];
    return { faculty, course, m: metricsOf(totalCube(rs)) };
  });

  // ── tyutorlar ──
  const loads = lead.tutorRows.map((t) => t.students).filter((n) => n > 0);
  const tutorsByFaculty = leadAll.facultyRows.map((r) => {
    const s = byFaculty.find((x) => x.key === (r.id ?? NONE_KEY));
    return { id: r.id, name: r.name.replace(/\s+/g, " ").trim(), tutors: r.tutors, students: s?.m.students ?? 0, unassigned: s?.m.unassigned ?? 0 };
  });

  // ── tashriflar ──
  const vRows = vis.rows;
  const vSum = (pred: (r: (typeof vRows)[number]) => boolean, k: "cur" | "prev") => vRows.filter(pred).reduce((a, r) => a + r[k], 0);
  const vFac = new Map<string, { count: number; approved: number }>();
  for (const r of vRows) {
    const k = r.faculty ?? NONE_KEY;
    const e = vFac.get(k) ?? { count: 0, approved: 0 };
    e.count += r.cur;
    if (r.status === "approved") e.approved += r.cur;
    vFac.set(k, e);
  }
  const dynPrev = pq ? lead.dynamics.find((d) => d.id === pq.id) : undefined;
  const normRows = lead.tutorRows.filter((t) => t.metrics.visitPct !== null);
  const lowNormAll = normRows.filter((t) => t.metrics.visitPct! < 50).sort((a, b) => a.metrics.visitPct! - b.metrics.visitPct!);

  // ── KPI ──
  const cats = new Map<string, number>();
  for (const t of lead.tutorRows) if (t.kpi !== null && t.category) cats.set(t.category, (cats.get(t.category) ?? 0) + 1);

  const facultyRanks = leadAll.facultyRows.map(facultyRank);
  const named = (xs: Slice[]): NamedMetrics[] => xs.map((x) => ({ id: x.key === NONE_KEY ? null : x.key, name: x.name, m: x.m }));
  const visitsAgg = {
    count: vSum(() => true, "cur"),
    prevCount: prev ? vSum(() => true, "prev") : null,
    approved: vSum((r) => r.status === "approved", "cur"),
    rejected: vSum((r) => r.status === "rejected", "cur"),
    pending: vSum((r) => r.status === "pending", "cur"),
    normPct: lead.totals.visitPct,
    prevNormPct: dynPrev?.visitPct ?? null,
  };
  const tutorsAgg = {
    active: lead.tutorRows.length,
    withStudents: loads.length,
    avgLoad: loads.length ? Math.round(loads.reduce((a, b) => a + b, 0) / loads.length) : null,
    overloaded: loads.filter((n) => n > 180).length,
    underloaded: loads.filter((n) => n < 100).length,
  };
  const kpiAgg = { avg: lead.totals.kpiAvg, prevAvg: dynPrev?.kpiAvg ?? null, evaluated: lead.totals.kpiEvaluated, tutors: lead.tutorRows.length };
  const insightIn: InsightInput = {
    total,
    faculties: named(eff.facultyIds ? byFaculty.filter((x) => eff.facultyIds!.includes(x.key)) : byFaculty),
    courses: named(byCourse),
    genders: named(byGender),
    kpi: kpiAgg,
    visits: visitsAgg,
    tutors: tutorsAgg,
    unassignedGroups: unGroups.length,
    lowNormTutors: lowNormAll.length,
  };

  // ── solishtirish ──
  const cmp = compareFaculties(
    access,
    f.compare,
    byFaculty.map((x) => x.key),
  );
  const side = (id: string): CompareSide => ({
    id,
    name: facName(id),
    m: byFaculty.find((x) => x.key === id)!.m,
    rank: facultyRanks.find((r) => r.id === id) ?? null,
    courses: slices("level", "h_course", (r) => r.faculty === id).sort(byCode),
  });

  const sortedFac = [...facultyRanks].filter((r) => r.score !== null).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
  const basis = lead.topBottom.basis;
  const hasTutorFilter = !!(course || gender);
  return {
    access,
    faculties: leadAll.faculties.map((x) => ({ id: x.id, name: x.name.replace(/\s+/g, " ").trim() })),
    lockedFacultyId: eff.locked,
    selectedFacultyId,
    selectedFacultyName: selectedFacultyId ? facName(selectedFacultyId) : null,
    years: period.years,
    year: period.year,
    quarters: period.quarters.map((x) => ({ id: x.id, name: x.name, no: x.no })),
    quarter: q ? { id: q.id, name: q.name, startsOn: q.startsOn, endsOn: q.endsOn } : null,
    prevQuarter: pq ? { id: pq.id, name: pq.name } : null,
    course,
    gender,
    courseOptions: opts.level.map((c) => ({ id: c, name: lbl("h_course", c) })),
    genderOptions: opts.gender.map((c) => ({ id: c, name: lbl("h_gender", c) })),
    sources: { ...src, closedYear: src.closedYear ? eduYearLabel(src.closedYear) : null, contractYear: src.contractYear ? eduYearLabel(src.contractYear) : null, riskComputedAt: riskAt },
    total,
    byFaculty,
    byCourse,
    byGender,
    byForm,
    byCourseGender,
    byFacultyCourse,
    byPayment,
    tutors: {
      ...tutorsAgg,
      buckets: loadBuckets(loads),
      byFaculty: selectedFacultyId ? tutorsByFaculty.filter((x) => x.id === selectedFacultyId) : tutorsByFaculty,
      unassignedGroups: unGroups.length,
      unassignedGroupsTop: unGroups.slice(0, 10).map((g) => ({ id: g.id, name: g.name, faculty: g.faculty?.replace(/\s+/g, " ").trim() ?? null, course: g.course, students: g.students, unassigned: g.unassigned })),
      livingPct: living && living.total > 0 ? living.pct : null,
    },
    attendance: {
      delta: deltaOf(total.attendancePct, total.attendancePrevPct),
      topGroups: [...groups].sort((a, b) => b.pct - a.pct || b.students - a.students).slice(0, 10),
      bottomGroups: [...groups].sort((a, b) => a.pct - b.pct || b.students - a.students).slice(0, 10),
    },
    visits: {
      ...visitsAgg,
      byFaculty: [...vFac.entries()]
        .map(([k, v]) => ({ id: k === NONE_KEY ? null : k, name: facName(k), ...v, normPct: facultyRanks.find((r) => (r.id ?? NONE_KEY) === k)?.visitPct ?? null }))
        .sort((a, b) => b.count - a.count),
      lowNorm: lowNormAll.slice(0, 8).map((t) => tutorBrief(t, t.metrics.visitPct)),
      lowNormCount: lowNormAll.length,
    },
    kpi: {
      ...kpiAgg,
      note: lead.notes.kpi,
      byFaculty: facultyRanks.filter((r) => r.kpiAvg !== null).sort((a, b) => b.kpiAvg! - a.kpiAvg!),
      categories: [...cats.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n),
    },
    dynamics: lead.dynamics,
    ranking: [...sortedFac, ...facultyRanks.filter((r) => r.score === null)],
    leaders: { faculties: sortedFac.slice(0, 3), tutors: lead.topBottom.top.slice(0, 10).map((t) => tutorBrief(t, basis === "kpi" ? t.kpi : t.index)), basis },
    highlights: buildHighlights(insightIn),
    alerts: buildAlerts(insightIn),
    compare: cmp ? [side(cmp[0]), side(cmp[1])] : null,
    notes: {
      tutorFilters: hasTutorFilter ? "Kurs/jins filtri tyutor kesimidagi ko'rsatkichlarga (KPI, tashrif normasi, yuklama, peshqadamlar) qo'llanmaydi." : null,
      kpi: lead.notes.kpi,
      visits: lead.notes.visits,
      attendance: !src.attendance ? "Sinxronlanmagan: guruh davomati (HEMIS attendance-stat)." : !q ? "Choraklar yaratilmagan — davomat davri aniqlanmadi." : null,
      academic: !src.academic ? "Sinxronlanmagan: akademik ko'rsatkichlar (HEMIS student-gpa-list)." : !src.closedYear ? "Yopilgan o'quv yili aniqlanmadi — akademik qarz hisoblanmagan." : null,
      contracts: src.contracts && src.contractYear ? null : "Sinxronlanmagan: kontraktlar (HEMIS contract-list).",
      risk: src.risk ? null : "Xavf modeli hali hisoblanmagan (Sozlamalar → Xavf modeli).",
    },
    generatedAt: new Date().toISOString(),
  };
}

const cache = new Map<string, { at: number; v: Promise<PresentationDto> }>();
const TTL = 90_000;

export function normalizeFilters(f: PresentationFilters): PresentationFilters {
  const pick = (v: string | null | undefined, re: RegExp) => (v && re.test(v) ? v : null);
  return {
    year: f.year && /^(?:[0-9a-f-]{36}|ey:\d{4})$/i.test(f.year) ? f.year : null,
    quarter: pick(f.quarter, UUID),
    faculty: pick(f.faculty, UUID)?.toLowerCase() ?? null,
    course: pick(f.course, CODE),
    gender: pick(f.gender, CODE),
    compare: f.compare && /^[0-9a-f-]{36},[0-9a-f-]{36}$/i.test(f.compare) ? f.compare.toLowerCase() : null,
  };
}

/** Taqdimot ma'lumoti (90 s kesh). Ruxsat yo'q → xato (sahifa oldinroq 404 beradi). */
export async function getPresentation(actor: RbacContext, raw: PresentationFilters): Promise<PresentationDto> {
  const access = presentationAccess(actor.grants);
  if (access.kind === "none") throw new Error("presentation: access denied");
  const f = normalizeFilters(raw);
  const key = JSON.stringify([access, f]);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.v;
  const v = compute(actor, f);
  cache.set(key, { at: Date.now(), v });
  v.catch(() => cache.delete(key));
  if (cache.size > 200) for (const k of [...cache.keys()].slice(0, 100)) cache.delete(k);
  return v;
}
