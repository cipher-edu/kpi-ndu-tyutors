/**
 * D-130: Kontrakt qarzdorligi — umumiy summa, fakultet / kurs (ta'lim turi bilan) kesimlari va fakultet × kurs matritsasi.
 * FAQAT lokal baza (HEMIS contract-list sinxroni, `student_contracts`) — HEMIS chaqirilmaydi, demo yo'q.
 *
 * Qoidalar (talabalar reyestri bilan bir xil — qatorni bosganda /students raqamlari mos keladi):
 *  - talaba bo'yicha yig'iladi (bir talabada bir necha shartnoma bo'lishi mumkin): summa = Σamount, to'langan = Σpaid;
 *  - qarz = max(summa − to'langan, 0); qarzdor — qarz > 0; faqat faol (HEMIS'da ko'rilgan) talabalar;
 *  - o'quv yili — tanlangan (`education_year`, masalan "2026" = 2026-2027), standart — eng so'nggisi;
 *  - to'lov % = Σto'langan / Σsumma; ulush = qator qarzi / jami qarz.
 * Bitta agregat SQL (`grouping sets`), natija 60 s keshlanadi (kalit: scope + filtrlar + yil).
 * RBAC: `perm` scope'i (dashboard.read / reports.export) — dekan faqat o'z fakulteti, tyutor (O) — o'z talabalari.
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "../../db/client";
import type { Permission, RbacContext } from "../rbac";
import { requirePermission, resolveScope } from "../rbac";
import { studentScopeWhere } from "../students/scope";

export type DebtAgg = {
  /** Kontraktli talabalar (tanlangan yilda shartnomasi bor) */
  students: number;
  debtors: number;
  amount: number;
  paid: number;
  debt: number;
  /** To'lov foizi (Σto'langan / Σsumma), summa 0 bo'lsa null */
  paidPct: number | null;
  /** Jami qarzdagi ulushi, % */
  share: number | null;
  /** Qarzdorlar ulushi (qarzdor / kontraktli), % */
  debtorPct: number | null;
};

export type DebtFacultyRow = DebtAgg & { facultyId: string | null; name: string };
export type DebtCourseRow = DebtAgg & { key: string; level: string | null; etype: string | null; name: string };
export type DebtCell = { facultyId: string | null; courseKey: string; debt: number; debtors: number; students: number };

export type ContractDebtDto = {
  year: string;
  yearLabel: string;
  years: { value: string; label: string }[];
  total: DebtAgg;
  faculties: DebtFacultyRow[];
  courses: DebtCourseRow[];
  matrix: DebtCell[];
};

export type ContractDebtFilters = { facultyId?: string; course?: string; etype?: string; year?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Za-z0-9_-]{1,20}$/;
export const YEAR_RE = /^\d{4}$/;

/** HEMIS `education_year` "2026" → "2026-2027". */
export const eduYearLabel = (y: string) => (YEAR_RE.test(y) ? `${y}-${Number(y) + 1}` : y);

/** Kurs kesimi kaliti: `level:etype` (masalan "11:12" — magistratura 1-kurs). */
export const courseKey = (level: string | null, etype: string | null) => `${level ?? ""}:${etype ?? ""}`;

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}
const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v) || 0);
const s = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

/** Sof: xom yig'indilar → `DebtAgg` (foizlar 1 xona). Test qilinadi. */
export function toAgg(r: { students: number; debtors: number; amount: number; paid: number; debt: number }, totalDebt: number): DebtAgg {
  return {
    students: r.students,
    debtors: r.debtors,
    amount: Math.round(r.amount),
    paid: Math.round(r.paid),
    debt: Math.round(r.debt),
    paidPct: r.amount > 0 ? Math.floor((r.paid / r.amount) * 1000) / 10 : null,
    share: pct(r.debt, totalDebt),
    debtorPct: pct(r.debtors, r.students),
  };
}

/** Sof: qatorlardan JAMI (qatorlar yig'indisi — kesim to'liq bo'lsa umumiy jami bilan teng). */
export function sumRows(rows: readonly DebtAgg[], totalDebt: number): DebtAgg {
  const t = rows.reduce((a, r) => ({ students: a.students + r.students, debtors: a.debtors + r.debtors, amount: a.amount + r.amount, paid: a.paid + r.paid, debt: a.debt + r.debt }), {
    students: 0,
    debtors: 0,
    amount: 0,
    paid: 0,
    debt: 0,
  });
  return toAgg(t, totalDebt);
}

/** Mavjud o'quv yillari (yangisi birinchi). */
export async function contractYears(): Promise<string[]> {
  if (!(await hasContracts())) return [];
  const r = rowsOf(await db.execute(sql`select distinct education_year as y from student_contracts order by 1 desc`));
  return r.map((x) => String(x.y)).filter(Boolean);
}

async function hasContracts(): Promise<boolean> {
  const reg = rowsOf(await db.execute(sql`select to_regclass('public.student_contracts') is not null as ok`))[0];
  if (!reg?.ok) return false;
  return rowsOf(await db.execute(sql`select exists (select 1 from student_contracts) as ok`))[0]?.ok === true;
}

/* ───────── kesh (60 s) ───────── */

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; value: ContractDebtDto | null }>();
export function clearContractDebtCache() {
  cache.clear();
}

function cacheKey(ctx: RbacContext, perm: Permission, f: ContractDebtFilters): string {
  return JSON.stringify([perm, resolveScope(ctx, perm), ctx.tutorId ?? null, f.facultyId ?? null, f.course ?? null, f.etype ?? null, f.year ?? null]);
}

/**
 * Agregat. `null` — kontrakt ma'lumoti sinxronlanmagan (jadval bo'sh). Scope bo'sh bo'lsa — nol qatorlar bilan DTO.
 * Noto'g'ri formatdagi filtr qiymatlari e'tiborsiz qoldiriladi (400 emas).
 */
export async function getContractDebt(ctx: RbacContext, perm: Permission, raw: ContractDebtFilters = {}): Promise<ContractDebtDto | null> {
  requirePermission(ctx, perm);
  const f: ContractDebtFilters = {
    facultyId: raw.facultyId && UUID.test(raw.facultyId) ? raw.facultyId : undefined,
    course: raw.course && CODE.test(raw.course) ? raw.course : undefined,
    etype: raw.etype && CODE.test(raw.etype) ? raw.etype : undefined,
    year: raw.year && YEAR_RE.test(raw.year) ? raw.year : undefined,
  };
  const key = cacheKey(ctx, perm, f);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = await compute(ctx, perm, f);
  if (cache.size > 500) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}

async function compute(ctx: RbacContext, perm: Permission, f: ContractDebtFilters): Promise<ContractDebtDto | null> {
  const years = await contractYears();
  if (!years.length) return null;
  const year = f.year && years.includes(f.year) ? f.year : years[0]!;

  const where: SQL[] = [sql`students.hemis_active`, sql`c.education_year = ${year}`];
  const scope = studentScopeWhere(ctx, perm);
  if (scope) where.push(scope);
  if (f.facultyId) where.push(sql`students.faculty_id = ${f.facultyId}`);
  if (f.course) where.push(sql`students.level_code = ${f.course}`);
  if (f.etype) where.push(sql`students.education_type_code = ${f.etype}`);

  // Bitta so'rov: talaba bo'yicha yig'ish → grouping sets (jami, fakultet, kurs×ta'lim turi, fakultet×kurs).
  const res = await db.execute(sql`
    with per as (
      select students.id, students.faculty_id, students.level_code, students.education_type_code,
             -- talaba darajasida butun so'mga yaxlitlanadi → JAMI = ko'rsatilgan qatorlar yig'indisi (tiyin farqisiz)
             round(coalesce(sum(c.amount), 0)) as amount, round(sum(coalesce(c.paid, 0))) as paid
        from student_contracts c
        join students on students.id = c.student_id
       where ${sql.join(where, sql` and `)}
       group by students.id
    ),
    p as (select *, greatest(amount - paid, 0) as debt from per),
    g as (
      select grouping(faculty_id) as gf, grouping(level_code) as gl,
             faculty_id, level_code, education_type_code,
             count(*)::int as students, (count(*) filter (where debt > 0))::int as debtors,
             sum(amount) as amount, sum(paid) as paid, sum(debt) as debt
        from p
       group by grouping sets ((), (faculty_id), (level_code, education_type_code), (faculty_id, level_code, education_type_code))
    )
    select g.*, d.name->>'uz' as faculty_name,
           (select x.name->>'uz' from classifiers x where x.classifier = 'h_course' and x.code = g.level_code) as level_name,
           (select x.name->>'uz' from classifiers x where x.classifier = 'h_education_type' and x.code = g.education_type_code) as etype_name
      from g left join departments d on d.id = g.faculty_id`);

  const raw = rowsOf(res).map((r) => ({
    gf: n(r.gf),
    gl: n(r.gl),
    facultyId: s(r.faculty_id),
    level: s(r.level_code),
    etype: s(r.education_type_code),
    facultyName: s(r.faculty_name),
    levelName: s(r.level_name),
    etypeName: s(r.etype_name),
    students: n(r.students),
    debtors: n(r.debtors),
    amount: n(r.amount),
    paid: n(r.paid),
    debt: n(r.debt),
  }));
  const totRaw = raw.find((r) => r.gf === 1 && r.gl === 1);
  const totalDebt = totRaw?.debt ?? 0;
  const total = toAgg(totRaw ?? { students: 0, debtors: 0, amount: 0, paid: 0, debt: 0 }, totalDebt);

  const faculties: DebtFacultyRow[] = raw
    .filter((r) => r.gf === 0 && r.gl === 1)
    .map((r) => ({ ...toAgg(r, totalDebt), facultyId: r.facultyId, name: r.facultyName ?? "Fakultet ko'rsatilmagan" }))
    .sort((a, b) => b.debt - a.debt || a.name.localeCompare(b.name, "uz"));

  const courseRaw = raw.filter((r) => r.gf === 1 && r.gl === 0);
  // Ta'lim turi bir nechta bo'lsa (bakalavr + magistr) — nomda ko'rsatiladi; bitta bo'lsa faqat "1-kurs".
  const multiType = new Set(courseRaw.map((r) => r.etype)).size > 1;
  const courseName = (r: (typeof raw)[number]) => {
    const lvl = r.levelName ?? (r.level ? `Kurs ${r.level}` : "Kurs ko'rsatilmagan");
    return multiType ? `${r.etypeName ?? "Ta'lim turi ko'rsatilmagan"} · ${lvl}` : lvl;
  };
  const courses: DebtCourseRow[] = courseRaw
    .map((r) => ({ ...toAgg(r, totalDebt), key: courseKey(r.level, r.etype), level: r.level, etype: r.etype, name: courseName(r) }))
    .sort((a, b) => (a.etype ?? "~").localeCompare(b.etype ?? "~", "uz", { numeric: true }) || (a.level ?? "~").localeCompare(b.level ?? "~", "uz", { numeric: true }));

  const matrix: DebtCell[] = raw
    .filter((r) => r.gf === 0 && r.gl === 0)
    .map((r) => ({ facultyId: r.facultyId, courseKey: courseKey(r.level, r.etype), debt: Math.round(r.debt), debtors: r.debtors, students: r.students }));

  return { year, yearLabel: eduYearLabel(year), years: years.map((y) => ({ value: y, label: eduYearLabel(y) })), total, faculties, courses, matrix };
}
