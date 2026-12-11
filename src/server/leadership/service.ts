/**
 * D-122 · Rahbariyat paneli (`/dashboard/leadership`) — FAQAT lokal baza (HEMIS sinxroni + ERP yozuvlari), HEMIS chaqirilmaydi.
 * Mavjud servislar o'zgartirilmasdan qayta ishlatiladi:
 *  - KPI: `listResults` (kpi.read scope, kategoriya nomlari, "Baholanmagan" chiqarib tashlanadi);
 *  - tashrif normasi: `normFulfillmentByTutor` (D-120: Σ hisobga olingan / Σ norma, faqat qabul qilingan tashriflar);
 *  - choraklar: `listNormYears` (kpi_periods kind=quarter, o'quv yillari bo'yicha);
 *  - akademik yil: `academicYears` (qarzdorlik — oxirgi yopilgan yil), davomat — `attendance_group_daily` (chorak oralig'i).
 * Tyutorsiz talaba ta'rifi `students/unassigned` bilan bir xil (faol, faol `tutor_students` yo'q).
 * Kesh: 60 s (scope + filtr kaliti bo'yicha) — PGlite'ni og'ir agregatlar bilan bloklamaslik uchun.
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "../../db/client";
import { listResults } from "../kpi/results";
import { academicYears } from "../monitoring/academic";
import type { RbacContext } from "../rbac";
import { listNormYears, normFulfillmentByTutor, type QuarterDto } from "../visits/norms";
import { effectiveFaculties, leadershipAccess, type LeadershipAccess } from "./access";
import { compositeIndex, facultyScore, HEAT_METRICS, heatLevel, lastQuarters, pct, rankDesc, sumFulfillment, topBottom, type HeatMetricKey } from "./calc";

export type LeadershipFilters = { year?: string | null; quarter?: string | null; faculty?: string | null };

export type QuarterOption = { id: string; name: string; no: number; startsOn: string; endsOn: string; status: string };

export type FacultyRow = {
  id: string | null;
  name: string;
  students: number;
  tutors: number;
  kpiAvg: number | null;
  kpiN: number;
  attendancePct: number | null;
  academicDebtors: number | null;
  academicDebtPct: number | null;
  contractDebtors: number | null;
  contractDebtSum: number | null;
  visitPct: number | null;
  unassigned: number;
  score: number | null;
  rank: number | null;
};

export type TutorRow = {
  id: string;
  name: string;
  facultyName: string | null;
  students: number;
  kpi: number | null;
  category: string | null;
  metrics: Record<HeatMetricKey, number | null>;
  levels: Record<HeatMetricKey, number | null>;
  /** KPI bo'lsa — KPI ball, aks holda issiqlik darajalari o'rtachasi (0..100) */
  index: number | null;
};

export type DynamicsPoint = { id: string; label: string; kpiAvg: number | null; visitPct: number | null; attendancePct: number | null; future: boolean };

export type LeadershipDto = {
  access: LeadershipAccess;
  years: { key: string; name: string }[];
  year: { key: string; name: string } | null;
  quarters: QuarterOption[];
  quarter: QuarterOption | null;
  faculties: { id: string; name: string }[];
  lockedFacultyId: string | null;
  selectedFacultyId: string | null;
  totals: { students: number; tutors: number; unassigned: number; kpiAvg: number | null; kpiEvaluated: number; visitPct: number | null; attendancePct: number | null; academicDebtPct: number | null };
  facultyRows: FacultyRow[];
  tutorRows: TutorRow[];
  dynamics: DynamicsPoint[];
  topBottom: { basis: "kpi" | "index"; top: TutorRow[]; bottom: TutorRow[] };
  notes: { kpi: string | null; visits: string | null; attendance: string | null; academic: string | null; contracts: string | null };
  closedYear: string | null;
  generatedAt: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YEAR_KEY = /^(?:[0-9a-f-]{36}|ey:\d{4})$/i;

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}
const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const int = (v: unknown): number => num(v) ?? 0;
const round1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);

async function tableHas(name: string): Promise<boolean> {
  const r = rowsOf(await db.execute(sql`select to_regclass(${`public.${name}`}) is not null as ok`))[0];
  if (r?.ok !== true) return false;
  const e = rowsOf(await db.execute(sql`select exists (select 1 from ${sql.identifier(name)}) as ok`))[0];
  return e?.ok === true;
}

const tashkentToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());

/** O'quv yili va chorak (filtr) — noto'g'ri/yo'q qiymat → bugungi sanani o'z ichiga olgan yoki eng yaqin o'tgan. */
export async function resolvePeriod(f: Pick<LeadershipFilters, "year" | "quarter">, today = tashkentToday()) {
  const years = await listNormYears();
  const byQuarter = f.quarter && UUID.test(f.quarter) ? years.find((y) => y.quarters.some((q) => q.id === f.quarter)) : undefined;
  const year =
    (f.year && YEAR_KEY.test(f.year) ? years.find((y) => y.key === f.year) : undefined) ??
    byQuarter ??
    years.find((y) => y.quarters.some((q) => q.startsOn <= today && q.endsOn >= today)) ??
    years.find((y) => (y.quarters[0]?.startsOn ?? "9999") <= today) ??
    years[0] ??
    null;
  const opt = (q: QuarterDto): QuarterOption => ({ id: q.id, name: q.name, no: q.no, startsOn: q.startsOn, endsOn: q.endsOn, status: q.status });
  const quarters = (year?.quarters ?? []).map(opt);
  const quarter =
    quarters.find((q) => q.id === f.quarter) ??
    quarters.find((q) => q.startsOn <= today && q.endsOn >= today) ??
    [...quarters].reverse().find((q) => q.startsOn <= today) ??
    quarters[0] ??
    null;
  const allQuarters = years.flatMap((y) => y.quarters.map(opt));
  return { years: years.map((y) => ({ key: y.key, name: y.name })), year: year ? { key: year.key, name: year.name } : null, quarters, quarter, allQuarters };
}

/** Fakultet tanlovi variantlari (ruxsat ichida). */
async function facultyOptions(access: LeadershipAccess): Promise<{ id: string; name: string }[]> {
  if (access.kind === "none") return [];
  const where = access.kind === "faculties" ? sql`and d.id in (${sql.join(access.facultyIds.map((id) => sql`${id}::uuid`), sql`, `)})` : sql``;
  const res = await db.execute(sql`select d.id, d.name->>'uz' as name from departments d
    where exists (select 1 from students s where s.faculty_id = d.id and s.hemis_active) ${where} order by 2`);
  return rowsOf(res).map((r) => ({ id: String(r.id), name: String(r.name ?? "—") }));
}

const idList = (ids: readonly string[]) =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

/** Davomat CTE: guruh bo'yicha og'irlikli foiz (`lessons`), `[from, to]` oralig'ida. */
const attCte = (from: string, to: string) =>
  sql`at as (select d.group_hemis_id, sum(d.total_percent * greatest(coalesce(d.lessons, 1), 1)) / nullif(sum(greatest(coalesce(d.lessons, 1), 1)), 0) as pct
    from attendance_group_daily d where d.day between ${from}::date and ${to}::date and d.total_percent is not null group by 1)`;

type Sources = { attendance: boolean; academic: boolean; contracts: boolean; closedYear: string | null };

async function sources(): Promise<Sources> {
  const [attendance, academic, contracts] = await Promise.all([tableHas("attendance_group_daily"), tableHas("student_academic"), tableHas("student_contracts")]);
  const closedYear = academic ? (await academicYears()).closedYear : null;
  return { attendance, academic, contracts, closedYear };
}

function metricCtes(src: Sources, from: string, to: string): SQL {
  const ctes: SQL[] = [sql`tl as (select distinct on (student_id) student_id, tutor_id from tutor_students where valid_to is null order by student_id, valid_from desc)`];
  if (src.attendance) ctes.push(attCte(from, to));
  if (src.academic && src.closedYear) ctes.push(sql`acd as (select x.student_id, max(x.debt_subjects) as debt from student_academic x where x.student_id is not null and x.education_year = ${src.closedYear} group by 1)`);
  if (src.academic) ctes.push(sql`acg as (select distinct on (y.student_id) y.student_id, y.gpa from student_academic y where y.student_id is not null and y.gpa > 0 order by y.student_id, y.education_year desc)`);
  if (src.contracts)
    ctes.push(sql`ct as (select c.student_id, greatest(sum(c.amount) - sum(coalesce(c.paid, 0)), 0) as debt from student_contracts c
      where c.student_id is not null and c.education_year = (select max(education_year) from student_contracts) group by 1)`);
  return sql.join(ctes, sql`, `);
}

function metricJoins(src: Sources): SQL {
  return sql`left join groups g on g.id = s.group_id
    ${src.attendance ? sql`left join at on at.group_hemis_id = g.hemis_id` : sql``}
    ${src.academic && src.closedYear ? sql`left join acd on acd.student_id = s.id` : sql``}
    ${src.academic ? sql`left join acg on acg.student_id = s.id` : sql``}
    ${src.contracts ? sql`left join ct on ct.student_id = s.id` : sql``}`;
}

function metricSelects(src: Sources): SQL {
  const hasAcd = src.academic && !!src.closedYear;
  return sql`${src.attendance ? sql`avg(at.pct)` : sql`null::numeric`} as att,
    ${hasAcd ? sql`count(acd.student_id)::int` : sql`null::int`} as acad_n,
    ${hasAcd ? sql`count(*) filter (where acd.debt > 0)::int` : sql`null::int`} as acad_debtors,
    ${src.contracts ? sql`count(ct.student_id)::int` : sql`null::int`} as c_n,
    ${src.contracts ? sql`count(*) filter (where ct.debt > 0)::int` : sql`null::int`} as c_debtors,
    ${src.contracts ? sql`sum(ct.debt)` : sql`null::numeric`} as c_sum,
    avg(${src.academic ? sql`coalesce(acg.gpa, nullif(s.gpa, 0))` : sql`nullif(s.gpa, 0)`}) as gpa`;
}

async function tutorRawMetrics(src: Sources, facultyIds: string[] | null, from: string, to: string): Promise<Record<string, unknown>[]> {
  const facIn = facultyIds ? sql`and t.faculty_id in (${idList(facultyIds)})` : sql``;
  return rowsOf(
    await db.execute(sql`with ${metricCtes(src, from, to)}
    select t.id, e.full_name as name, t.faculty_id, dep.name->>'uz' as faculty, count(s.id)::int as students, ${metricSelects(src)}
    from tutors t join employees e on e.id = t.employee_id left join departments dep on dep.id = t.faculty_id
      left join tl on tl.tutor_id = t.id left join students s on s.id = tl.student_id and s.hemis_active ${metricJoins(src)}
    where t.active ${facIn}
    group by t.id, e.full_name, t.faculty_id, dep.name->>'uz'`),
  );
}

export type TutorStudentMetrics = { students: number; attendancePct: number | null; academicDebtors: number | null; academicDebtPct: number | null; contractDebtors: number | null; gpa: number | null };

/**
 * Tyutor → biriktirilgan faol talabalari ko'rsatkichlari (davomat `[from, to]`, akademik qarz — oxirgi yopilgan yil, kontrakt — oxirgi yil).
 * Hisobotlar (`tutor_quarterly`) va panel bir xil manbadan foydalanadi. `facultyIds` — tyutor fakulteti filtri (null — hammasi).
 */
export async function tutorStudentMetrics(facultyIds: string[] | null, from: string, to: string): Promise<{ byTutor: Map<string, TutorStudentMetrics>; closedYear: string | null }> {
  const src = await sources();
  const raw = await tutorRawMetrics(src, facultyIds, from, to);
  const byTutor = new Map<string, TutorStudentMetrics>(
    raw.map((r) => [
      String(r.id),
      {
        students: int(r.students),
        attendancePct: round1(num(r.att)),
        academicDebtors: r.acad_n === null ? null : int(r.acad_debtors),
        academicDebtPct: r.acad_n === null ? null : pct(int(r.acad_debtors), int(r.acad_n)),
        contractDebtors: r.c_n === null ? null : int(r.c_debtors),
        gpa: num(r.gpa) === null ? null : Math.round(num(r.gpa)! * 100) / 100,
      },
    ]),
  );
  return { byTutor, closedYear: src.closedYear };
}

const kpiOf = (r: { total: number; categoryCode: string | null }) => (r.categoryCode && r.categoryCode !== "not_evaluated" ? r.total : null);

async function compute(ctx: RbacContext, f: LeadershipFilters): Promise<LeadershipDto> {
  const access = leadershipAccess(ctx.grants);
  const requested = f.faculty && UUID.test(f.faculty) ? f.faculty.toLowerCase() : null;
  const eff = effectiveFaculties(access, requested);
  const [period, faculties, src] = await Promise.all([resolvePeriod(f), facultyOptions(access), sources()]);
  const q = period.quarter;
  const today = tashkentToday();
  const from = q?.startsOn ?? today;
  const to = q ? (q.endsOn < today ? q.endsOn : today) : today;
  const facIn = (col: SQL) => (eff.facultyIds ? sql`and ${col} in (${idList(eff.facultyIds)})` : sql``);

  // ── fakultetlar (talaba fakulteti bo'yicha) ──
  const facRes = await db.execute(sql`with ${metricCtes(src, from, to)},
    tf as (select faculty_id, count(*)::int as n from tutors where active group by 1)
    select s.faculty_id as id, coalesce(dep.name->>'uz', 'Fakultet ko''rsatilmagan') as name, count(*)::int as students,
      coalesce(max(tf.n), 0)::int as tutors, count(*) filter (where tl.tutor_id is null)::int as unassigned, ${metricSelects(src)}
    from students s left join tl on tl.student_id = s.id left join departments dep on dep.id = s.faculty_id
      left join tf on tf.faculty_id is not distinct from s.faculty_id ${metricJoins(src)}
    where s.hemis_active ${facIn(sql`s.faculty_id`)}
    group by s.faculty_id, dep.name->>'uz'`);

  // ── tyutorlar (biriktirilgan faol talabalari bo'yicha) ──
  const tutRaw = await tutorRawMetrics(src, eff.facultyIds, from, to);
  const tutorIds = tutRaw.map((r) => String(r.id));

  // ── KPI (tanlangan chorak) va tashrif normasi ──
  const [kpi, norm] = await Promise.all([
    q ? listResults(ctx, { periodId: q.id }).catch(() => null) : Promise.resolve(null),
    q && tutorIds.length ? normFulfillmentByTutor(tutorIds, q.startsOn, q.endsOn).catch(() => null) : Promise.resolve(null),
  ]);
  const kpiRows = kpi && kpi.state === "ok" ? kpi.rows : [];
  const kpiByTutor = new Map(kpiRows.map((r) => [r.tutorId, r]));
  const tutorFaculty = new Map(tutRaw.map((r) => [String(r.id), r.faculty_id ? String(r.faculty_id) : null]));

  const tutorRows: TutorRow[] = tutRaw.map((r) => {
    const id = String(r.id);
    const k = kpiByTutor.get(id);
    const v = norm?.byTutor.get(id);
    const students = int(r.students);
    const metrics: Record<HeatMetricKey, number | null> = {
      kpi: k ? kpiOf(k) : null,
      visitPct: v && v.value !== null ? round1(v.value) : null,
      attendancePct: round1(num(r.att)),
      gpa: num(r.gpa) === null ? null : Math.round(num(r.gpa)! * 100) / 100,
      academicDebtPct: r.acad_n === null ? null : pct(int(r.acad_debtors), int(r.acad_n)),
      contractDebtPct: r.c_n === null ? null : pct(int(r.c_debtors), int(r.c_n)),
    };
    const levels = Object.fromEntries(HEAT_METRICS.map((m) => [m.key, heatLevel(metrics[m.key], m)])) as Record<HeatMetricKey, number | null>;
    return {
      id,
      name: String(r.name ?? "—"),
      facultyName: r.faculty ? String(r.faculty) : null,
      students,
      kpi: metrics.kpi,
      category: k && kpiOf(k) !== null ? k.categoryLabel : null,
      metrics,
      levels,
      index: metrics.kpi ?? compositeIndex(HEAT_METRICS.filter((m) => m.key !== "kpi").map((m) => levels[m.key])),
    };
  });
  tutorRows.sort((a, b) => (b.index ?? -1) - (a.index ?? -1) || a.name.localeCompare(b.name, "uz"));

  // fakultet bo'yicha KPI va tashrif (tyutor fakulteti bo'yicha)
  const kpiFac = new Map<string, number[]>();
  const visFac = new Map<string, { num: number; den: number }[]>();
  for (const id of tutorIds) {
    const fac = tutorFaculty.get(id) ?? "none";
    const k = kpiByTutor.get(id);
    const kv = k ? kpiOf(k) : null;
    if (kv !== null) kpiFac.set(fac, [...(kpiFac.get(fac) ?? []), kv]);
    const v = norm?.byTutor.get(id);
    if (v && v.den > 0) visFac.set(fac, [...(visFac.get(fac) ?? []), { num: v.num, den: v.den }]);
  }
  const avg = (xs: number[] | undefined) => (xs && xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

  const facultyRows = rankDesc(
    rowsOf(facRes).map((r) => {
      const id = r.id ? String(r.id) : null;
      const key = id ?? "none";
      const base = {
        id,
        name: String(r.name),
        students: int(r.students),
        tutors: int(r.tutors),
        kpiAvg: avg(kpiFac.get(key)),
        kpiN: kpiFac.get(key)?.length ?? 0,
        attendancePct: round1(num(r.att)),
        academicDebtors: r.acad_n === null ? null : int(r.acad_debtors),
        academicDebtPct: r.acad_n === null ? null : pct(int(r.acad_debtors), int(r.acad_n)),
        contractDebtors: r.c_n === null ? null : int(r.c_debtors),
        contractDebtSum: r.c_n === null ? null : Math.round(num(r.c_sum) ?? 0),
        visitPct: sumFulfillment(visFac.get(key) ?? []).pct,
        unassigned: int(r.unassigned),
      };
      return { ...base, score: facultyScore(base) };
    }),
    (r) => r.score,
  ).map((r) => r as FacultyRow);

  // ── chorak dinamikasi (oxirgi 4 chorak) ──
  const dynQ = q ? lastQuarters(period.allQuarters, q.id, 4) : [];
  const dynamics = await quarterDynamics(dynQ, tutorIds, eff.facultyIds, src, today);

  // ── jami ──
  const allKpi = tutorRows.map((t) => t.kpi).filter((x): x is number => x !== null);
  const sumStudents = facultyRows.reduce((a, r) => a + r.students, 0);
  const attW = facultyRows.filter((r) => r.attendancePct !== null);
  const acadRows = facultyRows.filter((r) => r.academicDebtors !== null);
  const vis = sumFulfillment(tutorIds.map((id) => norm?.byTutor.get(id)).filter((v): v is NonNullable<typeof v> => !!v && v.den > 0));
  const basis: "kpi" | "index" = allKpi.length > 0 ? "kpi" : "index";
  const tb = topBottom(tutorRows, (t) => (basis === "kpi" ? t.kpi : t.index), 10);

  const kpiNote =
    !q ? "KPI choraklari yaratilmagan (KPI → Davrlar)." : !kpi || kpi.state !== "ok" ? `KPI sozlanmagan: ${kpi && kpi.state === "not_configured" ? kpi.message : "ma'lumot yo'q"}` : allKpi.length === 0 ? `${q.name}: KPI natijalari hali hisoblanmagan.` : null;

  return {
    access,
    years: period.years,
    year: period.year,
    quarters: period.quarters,
    quarter: q,
    faculties,
    lockedFacultyId: eff.locked,
    selectedFacultyId: eff.facultyIds && eff.facultyIds.length === 1 ? eff.facultyIds[0]! : null,
    totals: {
      students: sumStudents,
      tutors: tutorRows.length,
      unassigned: facultyRows.reduce((a, r) => a + r.unassigned, 0),
      kpiAvg: allKpi.length ? Math.round((allKpi.reduce((a, b) => a + b, 0) / allKpi.length) * 10) / 10 : null,
      kpiEvaluated: allKpi.length,
      visitPct: vis.pct,
      attendancePct: attW.length ? round1(attW.reduce((a, r) => a + r.attendancePct! * r.students, 0) / Math.max(1, attW.reduce((a, r) => a + r.students, 0))) : null,
      academicDebtPct: acadRows.length ? pct(acadRows.reduce((a, r) => a + r.academicDebtors!, 0), acadRows.reduce((a, r) => a + r.students, 0)) : null,
    },
    facultyRows,
    tutorRows,
    dynamics,
    topBottom: { basis, ...tb },
    notes: {
      kpi: kpiNote,
      visits: !q ? "Choraklar yo'q — tashrif normasi hisoblanmaydi." : vis.den === 0 ? `${q.name}: tashrif normasi belgilanmagan (Tashriflar → Normalar).` : null,
      attendance: src.attendance ? null : "Sinxronlanmagan: guruh davomati (HEMIS attendance-stat).",
      academic: src.academic && src.closedYear ? null : "Sinxronlanmagan: akademik ko'rsatkichlar (HEMIS student-gpa-list).",
      contracts: src.contracts ? null : "Sinxronlanmagan: kontraktlar (HEMIS contract-list).",
    },
    closedYear: src.closedYear,
    generatedAt: new Date().toISOString(),
  };
}

async function quarterDynamics(quarters: QuarterOption[], tutorIds: string[], facultyIds: string[] | null, src: Sources, today: string): Promise<DynamicsPoint[]> {
  if (!quarters.length) return [];
  const past = quarters.filter((q) => q.startsOn <= today);
  const facT = facultyIds ? sql`and t.faculty_id in (${idList(facultyIds)})` : sql``;
  const kpiRes = past.length
    ? rowsOf(
        await db.execute(sql`select r.period_id, avg(r.total)::float as avg from kpi_results r join tutors t on t.id = r.tutor_id
          where r.period_id in (${idList(past.map((q) => q.id))}) and r.category_code is not null and r.category_code <> 'not_evaluated' and t.active ${facT}
          group by 1`),
      )
    : [];
  const kpiBy = new Map(kpiRes.map((r) => [String(r.period_id), num(r.avg)]));
  let attBy = new Map<string, number | null>();
  if (src.attendance && past.length) {
    const qv = sql.join(
      past.map((q) => sql`(${q.id}::uuid, ${q.startsOn}::date, ${(q.endsOn < today ? q.endsOn : today)}::date)`),
      sql`, `,
    );
    const facS = facultyIds ? sql`and s.faculty_id in (${idList(facultyIds)})` : sql``;
    const res = await db.execute(sql`with q(id, a, b) as (values ${qv}),
      gp as (select q.id as qid, d.group_hemis_id, sum(d.total_percent * greatest(coalesce(d.lessons, 1), 1)) / nullif(sum(greatest(coalesce(d.lessons, 1), 1)), 0) as pct
        from q join attendance_group_daily d on d.day between q.a and q.b and d.total_percent is not null group by 1, 2)
      select gp.qid, avg(gp.pct)::float as pct from students s join groups g on g.id = s.group_id join gp on gp.group_hemis_id = g.hemis_id
      where s.hemis_active ${facS} group by 1`);
    attBy = new Map(rowsOf(res).map((r) => [String(r.qid), num(r.pct)]));
  }
  const vis = await Promise.all(
    past.map(async (q) => {
      if (!tutorIds.length) return [q.id, null] as const;
      const n = await normFulfillmentByTutor(tutorIds, q.startsOn, q.endsOn).catch(() => null);
      return [q.id, n ? sumFulfillment([...n.byTutor.values()].filter((v) => v.den > 0)).pct : null] as const;
    }),
  );
  const visBy = new Map(vis);
  return quarters.map((q) => ({
    id: q.id,
    label: q.name,
    kpiAvg: round1(kpiBy.get(q.id) ?? null),
    visitPct: visBy.get(q.id) ?? null,
    attendancePct: round1(attBy.get(q.id) ?? null),
    future: q.startsOn > today,
  }));
}

const cache = new Map<string, { at: number; v: Promise<LeadershipDto> }>();
const TTL = 60_000;

/** Panel ma'lumoti (60 s kesh). Ruxsat yo'q → `access.kind = "none"` (sahifa 404 beradi). */
export async function getLeadershipDashboard(ctx: RbacContext, f: LeadershipFilters): Promise<LeadershipDto> {
  const access = leadershipAccess(ctx.grants);
  if (access.kind === "none") throw new Error("leadership: access denied");
  const key = JSON.stringify([access, f.year ?? "", f.quarter ?? "", f.faculty ?? ""]);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.v;
  const v = compute(ctx, f);
  cache.set(key, { at: Date.now(), v });
  v.catch(() => cache.delete(key));
  if (cache.size > 200) for (const k of [...cache.keys()].slice(0, 100)) cache.delete(k);
  return v;
}

export function clearLeadershipCache(): void {
  cache.clear();
}
