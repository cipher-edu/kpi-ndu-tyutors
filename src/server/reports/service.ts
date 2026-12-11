/**
 * Hisobotlar servisi (`/reports`, docs/pages/admin-reports-auth.md §13; D-85, D-92). FAQAT lokal baza (HEMIS sinxroni
 * natijasi) — HEMIS chaqirilmaydi. Mavjud servislar ustiga qurilgan:
 *  - talaba hisobotlari → `getStudentRegistry` (yagona GPA/davomat/qarz qoidalari, D-65, I-QW02/03/05);
 *  - tyutorlar kesimi → `listTutors` (`reports.export` scope'i bilan);
 *  - davomat hududlari → `ATTENDANCE_ZONES` (monitoring), qarz yili → `academicYears`.
 * RBAC: `reports.export` (A / S — fakultet / O — tyutorning o'z talabalari). Scope tashqarisi ko'rinmaydi.
 * Ma'lumot yo'q → `availability.reason` ("Sinxronlanmagan: …"), soxta 0 emas (D-62).
 * PII: telefon/manzil/pasport hech qaysi hisobotda yo'q (ustunlar — `catalog.ts`).
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "../../db/client";
import { auditLog } from "../../db/schema/auth";
import { FeatureDisabledError, RateLimitError, ValidationError } from "../http/errors";
import { academicYearStart, tashkentDate, type Actor, type RequestMeta } from "../http/service";
import { academicYears } from "../monitoring/academic";
import { ATTENDANCE_ZONES } from "../monitoring/attendance-real";
import { lastSuccessAt, tableHasRows } from "../monitoring/reasons";
import { listTutors } from "../org/tutors";
import { hasPermission, requirePermission, resolveScope } from "../rbac";
import { redact } from "../security/redact";
import { hitRateLimit, RATE_RULES } from "../security/rate-limit";
import { isFeatureEnabled } from "../settings";
import { getStudentRegistry, registryOptions, type RegistryFilter, type RegistryRow } from "../students/registry";
import { studentScopeWhere } from "../students/scope";
import { CSV_BOM, CSV_MIME, csvLine } from "./csv";
import { EXPORT_MAX_ROWS, REPORTS, ZONE_LABEL, isOfficialReport, type AttendanceZoneKey, type ExportFormat, type ReportColumn, type ReportDef, type ReportType } from "./catalog";
import { officialReport, unassignedRows, type OfficialPeriod } from "./official";
import { getOfficialSettings } from "./official-settings";
import { XLSX_MIME, xlsxStream, type XlsxCellKind } from "./xlsx";
import { getContractDebt, sumRows, type DebtAgg } from "../finance/contract-debt";

const PERM = "reports.export" as const;

export type ReportParams = {
  facultyId?: string;
  course?: string;
  groupId?: string;
  tutorId?: string;
  /** `YYYY-MM-DD` (Toshkent), ikkalasi ham kiradi */
  from: string;
  to: string;
  /** D-122: chorak (`kpi_periods.id`, kind=quarter) — rasmiy choraklik hisobotlar */
  quarterId?: string;
  /** D-122: o'quv yili kaliti (`listNormYears`: yillik davr id yoki `ey:YYYY`) — yillik KPI hisoboti */
  yearKey?: string;
  /** D-130: kontrakt o'quv yili (`education_year`, "2026"); berilmasa — eng so'nggisi */
  contractYear?: string;
};

export type ReportValue = string | number | null;
export type ReportRow = Record<string, ReportValue>;
export type ReportStat = { label: string; value: string; split?: { label: string; value: string }[]; tone?: "primary" | "success" | "warning" | "danger" | "info" | "violet" | "neutral" };

/** Ma'lumot holati: `null` — bor; aks holda aniq sabab va harakat. */
export type ReportAvailability = { reason: string; hint: string } | null;

export type ReportPreview = {
  def: ReportDef;
  availability: ReportAvailability;
  rows: ReportRow[];
  total: number;
  stats: ReportStat[];
  notes: string[];
  /** D-122: rasmiy hisobot davri (sarlavha uchun) */
  period?: OfficialPeriod;
};

/* ───────── yordamchilar ───────── */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const COURSE = /^[A-Za-z0-9_-]{1,20}$/;
const YEAR_KEY = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|ey:\d{4})$/i;

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}
const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));
const fmtInt = (n: number) => new Intl.NumberFormat("en-US").format(Math.round(n)).replace(/,/g, " ");
/** `YYYY-MM-DD` → `dd.mm.yyyy` (D-84). */
const dmy = (d: string) => d.split("-").reverse().join(".");
/** HEMIS `education_year` "2025" → "2025-2026". */
const eduYear = (y: string) => (/^\d{4}$/.test(y) ? `${y}-${Number(y) + 1}` : y);
const fmtDec = (n: number, d = 2) => n.toFixed(d).replace(".", ",");

function validDate(s: string): boolean {
  if (!DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

type SP = URLSearchParams | Record<string, string | string[] | undefined>;
function pick(sp: SP, k: string): string | undefined {
  const v = sp instanceof URLSearchParams ? sp.get(k) : sp[k];
  const s = Array.isArray(v) ? v[0] : v;
  return s === null || s === undefined || s.trim() === "" ? undefined : s.trim();
}

/** Faqat tyutor roli (boshqa rol yo'q) — "Mening hisobotlarim". */
export function isTutorOnly(actor: Actor): boolean {
  return actor.grants.length > 0 && actor.grants.every((g) => g.role === "tutor");
}

/** URL parametrlari → `ReportParams` (whitelist + format tekshiruvi). Noto'g'ri qiymat → 400 VALIDATION. */
export function parseReportParams(sp: SP, now: Date = new Date()): ReportParams {
  const errors: Record<string, string> = {};
  const id = (k: string) => {
    const v = pick(sp, k);
    if (v && !UUID.test(v)) errors[k] = "Identifikator noto'g'ri";
    return v && UUID.test(v) ? v.toLowerCase() : undefined;
  };
  const course = pick(sp, "course");
  if (course && !COURSE.test(course)) errors.course = "Kurs kodi noto'g'ri";
  const defFrom = tashkentDate(academicYearStart(now));
  const defTo = tashkentDate(now);
  const from = pick(sp, "from") ?? defFrom;
  const to = pick(sp, "to") ?? defTo;
  if (!validDate(from)) errors.from = "Sana formati: YYYY-MM-DD";
  if (!validDate(to)) errors.to = "Sana formati: YYYY-MM-DD";
  if (!errors.from && !errors.to && from > to) errors.from = "Boshlanish sanasi tugash sanasidan keyin bo'lmasin";
  const cyear = pick(sp, "cyear");
  if (cyear && !/^\d{4}$/.test(cyear)) errors.cyear = "O'quv yili formati: YYYY";
  const year = pick(sp, "year");
  if (year && !YEAR_KEY.test(year)) errors.year = "O'quv yili kaliti noto'g'ri";
  const p: ReportParams = {
    facultyId: id("faculty"),
    course: course && COURSE.test(course) ? course : undefined,
    groupId: id("group"),
    tutorId: id("tutor"),
    from,
    to,
    quarterId: id("quarter"),
    yearKey: year && YEAR_KEY.test(year) ? year.toLowerCase() : undefined,
    contractYear: cyear && /^\d{4}$/.test(cyear) ? cyear : undefined,
  };
  if (Object.keys(errors).length) throw new ValidationError("So'rov parametri noto'g'ri", errors);
  return p;
}

/** Tyutor faqat o'zini ko'radi — `tutor` filtri majburan o'zi (scope ham shuni ta'minlaydi). */
function effective(actor: Actor, p: ReportParams): ReportParams {
  return isTutorOnly(actor) ? { ...p, tutorId: actor.tutorId ?? undefined } : p;
}

/** Hisobot turi aktorga ochiqmi (tyutor — fakultet kesimisiz). */
export function reportAllowed(actor: Actor, type: ReportType): boolean {
  if (!hasPermission(actor, PERM)) return false;
  if ((type === "faculties" || type === "contract_debt" || isOfficialReport(type)) && isTutorOnly(actor)) return false;
  return true;
}

function assertAllowed(actor: Actor, type: ReportType): void {
  requirePermission(actor, PERM);
  if (!reportAllowed(actor, type)) throw new ValidationError("Bu hisobot turi siz uchun mavjud emas", { type: "Ruxsat etilmagan tur" });
}

function studentWhere(actor: Actor, p: ReportParams, alias = "students"): SQL {
  const parts: SQL[] = [sql`${sql.raw(alias)}.hemis_active`];
  const scope = studentScopeWhere(actor, PERM);
  if (scope) parts.push(alias === "students" ? scope : sql`${sql.raw(alias)}.id in (select students.id from students where ${scope})`);
  if (p.facultyId) parts.push(sql`${sql.raw(alias)}.faculty_id = ${p.facultyId}`);
  if (p.course) parts.push(sql`${sql.raw(alias)}.level_code = ${p.course}`);
  if (p.groupId) parts.push(sql`${sql.raw(alias)}.group_id = ${p.groupId}`);
  if (p.tutorId) parts.push(sql`exists (select 1 from tutor_students ts where ts.student_id = ${sql.raw(alias)}.id and ts.valid_to is null and ts.tutor_id = ${p.tutorId})`);
  return sql.join(parts, sql` and `);
}

async function anyRows(table: "students" | "tutors" | "tutor_students"): Promise<boolean> {
  const r = rowsOf(await db.execute(sql`select exists (select 1 from ${sql.identifier(table)}) as ok`))[0];
  return r?.ok === true;
}

const SYNC_HINT = "Sozlamalar → Sinxronlash bo'limida tegishli resursni ishga tushiring.";

/** Hisobot uchun manba jadvali bormi (D-62: yo'q bo'lsa aniq sabab). */
export async function reportAvailability(type: ReportType): Promise<ReportAvailability> {
  if (!(await anyRows("students"))) return { reason: "Sinxronlanmagan: talabalar ro'yxati (HEMIS student-list)", hint: SYNC_HINT };
  switch (type) {
    case "tutors":
      if (!(await anyRows("tutors"))) return { reason: "Sinxronlanmagan: tyutorlar (HEMIS xodimlar va tyutor biriktirishlari)", hint: SYNC_HINT };
      return null;
    case "contract_debtors":
    case "contract_debt":
      return (await tableHasRows("student_contracts")) ? null : { reason: "Sinxronlanmagan: kontraktlar (HEMIS contract-list)", hint: SYNC_HINT };
    case "academic_debtors":
      return (await tableHasRows("student_academic")) ? null : { reason: "Sinxronlanmagan: akademik ko'rsatkichlar (HEMIS student-gpa-list)", hint: SYNC_HINT };
    case "attendance_zones":
      return (await tableHasRows("attendance_group_daily")) ? null : { reason: "Sinxronlanmagan: guruh davomati (HEMIS attendance-stat)", hint: SYNC_HINT };
    case "tutor_quarterly":
    case "kpi_annual":
      if (!(await anyRows("tutors"))) return { reason: "Sinxronlanmagan: tyutorlar (HEMIS xodimlar va tyutor biriktirishlari)", hint: SYNC_HINT };
      return null;
    default:
      return null;
  }
}

/* ───────── talaba hisobotlari (registry ustida) ───────── */

function registryFilter(p: ReportParams): RegistryFilter {
  return { facultyId: p.facultyId, course: p.course, groupId: p.groupId, tutorId: p.tutorId };
}

function studentRow(r: RegistryRow): ReportRow {
  return {
    fullName: r.fullName,
    studentIdNumber: r.studentIdNumber,
    faculty: r.facultyName,
    group: r.groupName,
    course: r.course,
    payment: r.payment,
    gpa: r.gpa != null && r.gpa > 0 ? Math.round(r.gpa * 100) / 100 : null,
    attendancePct: r.attendancePct,
    absentExcused: r.absentExcused,
    absentUnexcused: r.absentUnexcused,
    debtSubjects: r.debtSubjects,
    contractAmount: r.contractAmount,
    contractPaid: r.contractPaid,
    contractDebt: r.contractDebt,
    // pastga yaxlitlash: 99.99% → 99.9 (to'liq to'lanmagan qarz "100%" ko'rinmasin)
    paidPct: r.contractAmount && r.contractAmount > 0 ? Math.floor(((r.contractPaid ?? 0) / r.contractAmount) * 1000) / 10 : null,
    tutor: r.tutorName ?? "Biriktirilmagan",
    visits: r.visits,
  };
}

const REG_CHUNK = 2500;

type RegistryMode = { sort: RegistryFilter["sort"]; keep?: (r: RegistryRow) => boolean };
const REG_MODE: Partial<Record<ReportType, RegistryMode>> = {
  students: { sort: "name" },
  contract_debtors: { sort: "contract_debt_desc", keep: (r) => (r.contractDebt ?? 0) > 0 },
  academic_debtors: { sort: "debt_desc", keep: (r) => (r.debtSubjects ?? 0) > 0 },
};

async function* registryChunks(actor: Actor, type: ReportType, p: ReportParams, limit = Infinity): AsyncGenerator<ReportRow[]> {
  const mode = REG_MODE[type]!;
  let page = 1;
  let sent = 0;
  for (;;) {
    const size = Math.min(REG_CHUNK, Math.max(10, limit - sent));
    const { rows } = await getStudentRegistry(actor, { ...registryFilter(p), sort: mode.sort, page, size, maxSize: REG_CHUNK });
    // Saralangan: qarz/qarzdorlik kamayish tartibida → birinchi "qarzsiz" qatordan keyin hammasi qarzsiz.
    const cut = mode.keep ? rows.findIndex((r) => !mode.keep!(r)) : -1;
    const take = (cut >= 0 ? rows.slice(0, cut) : rows).slice(0, Math.max(0, limit - sent));
    if (take.length) yield take.map(studentRow);
    sent += take.length;
    if (cut >= 0 || rows.length < size || sent >= limit) return;
    page++;
  }
}

async function registryPreview(actor: Actor, type: ReportType, p: ReportParams, limit: number): Promise<Omit<ReportPreview, "def" | "availability">> {
  const mode = REG_MODE[type]!;
  const { rows, summary } = await getStudentRegistry(actor, { ...registryFilter(p), sort: mode.sort, page: 1, size: Math.max(10, limit), maxSize: Math.max(200, limit) });
  const cut = mode.keep ? rows.findIndex((r) => !mode.keep!(r)) : -1;
  const list = (cut >= 0 ? rows.slice(0, cut) : rows).slice(0, limit).map(studentRow);
  const notes: string[] = [];
  if (type === "students") {
    if (!summary.attendanceSynced) notes.push("Davomat HEMIS'dan hali sinxronlanmagan — ustun bo'sh.");
    if (!summary.academicSynced) notes.push("Akademik qarzdorlik HEMIS'dan hali sinxronlanmagan — ustun bo'sh.");
    return {
      rows: list,
      total: summary.total,
      notes,
      stats: [
        { label: "Talabalar", value: fmtInt(summary.total), tone: "primary" },
        { label: "O'rtacha GPA (5 ballik)", value: summary.avgGpa == null ? "—" : fmtDec(summary.avgGpa), tone: "violet" },
        { label: "Past GPA (< 3.0)", value: fmtInt(summary.lowGpa), tone: "danger" },
        { label: "O'rtacha davomat", value: summary.avgAttendance == null ? "Sinxronlanmagan" : `${fmtDec(summary.avgAttendance, 1)}%`, tone: "warning" },
        { label: "Qarzdor fanli", value: summary.withDebt == null ? "Sinxronlanmagan" : fmtInt(summary.withDebt), tone: "danger" },
        { label: "Kontrakt qarzdorlari", value: summary.contractDebtors == null ? "Sinxronlanmagan" : fmtInt(summary.contractDebtors), tone: "danger" },
      ],
    };
  }
  if (type === "contract_debtors") {
    const n = summary.contractDebtors ?? 0;
    return {
      rows: list,
      total: n,
      notes: ["Qarz = oxirgi o'quv yili kontrakt summasi − to'langan (HEMIS contract-list)."],
      stats: [
        { label: "Qarzdor talabalar", value: fmtInt(n), tone: "danger" },
        { label: "Jami qarz", value: `${fmtInt(summary.contractDebtSum ?? 0)} so'm`, tone: "warning" },
        { label: "Filtr bo'yicha talabalar", value: fmtInt(summary.total), tone: "primary" },
      ],
    };
  }
  const { closedYear } = await academicYears();
  return {
    rows: list,
    total: summary.withDebt ?? 0,
    notes: [closedYear ? `Qarzdorlik ${eduYear(closedYear)} o'quv yili (oxirgi yopilgan) bo'yicha.` : "Yopilgan o'quv yili aniqlanmadi."],
    stats: [
      { label: "Qarzdor fanli talabalar", value: fmtInt(summary.withDebt ?? 0), tone: "danger" },
      { label: "O'quv yili", value: closedYear ? eduYear(closedYear) : "—", tone: "info" },
      { label: "Filtr bo'yicha talabalar", value: fmtInt(summary.total), tone: "primary" },
    ],
  };
}

/* ───────── tyutorlar kesimi ───────── */

async function tutorRows(actor: Actor, p: ReportParams): Promise<ReportRow[]> {
  const { items } = await listTutors(
    actor,
    { page: 1, size: 5000, sort: [{ field: "fullName", dir: "asc" }], filter: { active: ["true"], ...(p.facultyId ? { facultyId: [p.facultyId] } : {}) }, format: "json" },
    PERM,
  );
  let list = items;
  if (p.tutorId) list = list.filter((t) => t.id === p.tutorId);
  if (p.groupId || p.course) {
    const ids = new Set(
      rowsOf(
        await db.execute(sql`select distinct tg.tutor_id from tutor_groups tg join groups g on g.id = tg.group_id
          where tg.valid_to is null ${p.groupId ? sql`and g.id = ${p.groupId}` : sql``} ${p.course ? sql`and g.level_code = ${p.course}` : sql``}
          union select distinct ts.tutor_id from tutor_students ts join students s on s.id = ts.student_id
          where ts.valid_to is null ${p.groupId ? sql`and s.group_id = ${p.groupId}` : sql``} ${p.course ? sql`and s.level_code = ${p.course}` : sql``}`),
      ).map((r) => String(r.tutor_id)),
    );
    list = list.filter((t) => ids.has(t.id));
  }
  if (!list.length) return [];
  const idList = sql.join(
    list.map((t) => sql`${t.id}::uuid`),
    sql`, `,
  );
  const vis = new Map(
    rowsOf(
      await db.execute(sql`select v.tutor_id, count(*)::int as n,
          count(distinct v.student_id) filter (where exists (select 1 from tutor_students ts where ts.tutor_id = v.tutor_id and ts.student_id = v.student_id and ts.valid_to is null))::int as linked
        from visits v where v.deleted_at is null and v.tutor_id in (${idList})
          and v.visited_at >= (${p.from}::date)::timestamp at time zone 'Asia/Tashkent'
          and v.visited_at < ((${p.to}::date + 1))::timestamp at time zone 'Asia/Tashkent'
        group by 1`),
    ).map((r) => [String(r.tutor_id), { n: Number(r.n ?? 0), linked: Number(r.linked ?? 0) }]),
  );
  const LOAD = { under: "Me'yordan kam", ok: "Me'yorda", over: "Me'yordan ortiq" } as const;
  return list.map((t) => {
    const v = vis.get(t.id) ?? { n: 0, linked: 0 };
    return {
      tutor: t.fullName,
      faculty: t.facultyName,
      groups: t.groupCount,
      students: t.studentCount,
      norm: `${t.normMin}–${t.normMax}`,
      load: t.studentCount === 0 ? "Biriktirilmagan" : LOAD[t.load],
      visits: v.n,
      visitedStudents: v.linked,
      coverage: t.studentCount > 0 ? Math.round((v.linked / t.studentCount) * 1000) / 10 : null,
    };
  });
}

function tutorStats(rows: ReportRow[]): ReportStat[] {
  const n = (k: string) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const over = rows.filter((r) => r.load === "Me'yordan ortiq").length;
  const unlinked = rows.filter((r) => r.load === "Biriktirilmagan").length;
  return [
    { label: "Tyutorlar", value: fmtInt(rows.length), tone: "primary" },
    { label: "Biriktirilgan talabalar", value: fmtInt(n("students")), tone: "info" },
    { label: "Me'yordan ortiq yuklama", value: fmtInt(over), tone: "danger" },
    { label: "Talaba biriktirilmagan", value: fmtInt(unlinked), tone: "warning" },
    { label: "Tashriflar (davr)", value: fmtInt(n("visits")), tone: "success" },
  ];
}

/* ───────── fakultetlar kesimi ───────── */

async function tableExists(name: string): Promise<boolean> {
  const r = rowsOf(await db.execute(sql`select to_regclass(${`public.${name}`}) is not null as ok`))[0];
  return r?.ok === true;
}

const attWindow = sql`make_date(extract(year from current_date - interval '8 months')::int, 9, 1)`;

async function facultyRows(actor: Actor, p: ReportParams): Promise<ReportRow[]> {
  const [hasAcademic, hasAttendance, hasContracts] = await Promise.all([tableExists("student_academic"), tableExists("attendance_group_daily"), tableExists("student_contracts")]);
  const { closedYear } = hasAcademic ? await academicYears() : { closedYear: null };
  const ctes: SQL[] = [sql`tl as (select distinct on (student_id) student_id, tutor_id from tutor_students where valid_to is null order by student_id, valid_from desc)`];
  if (hasAcademic)
    ctes.push(sql`acg as (select distinct on (y.student_id) y.student_id, y.gpa from student_academic y where y.student_id is not null and y.gpa > 0 order by y.student_id, y.education_year desc),
      acd as (select x.student_id, x.debt_subjects from student_academic x where x.student_id is not null and x.education_year = ${closedYear ?? ""})`);
  if (hasAttendance)
    ctes.push(sql`at as (select d.group_hemis_id, sum(d.total_percent * greatest(coalesce(d.lessons, 1), 1)) / nullif(sum(greatest(coalesce(d.lessons, 1), 1)), 0) as pct
      from attendance_group_daily d where d.day >= ${attWindow} and d.total_percent is not null group by 1)`);
  if (hasContracts)
    ctes.push(sql`ct as (select c.student_id, greatest(sum(c.amount) - sum(coalesce(c.paid, 0)), 0) as debt from student_contracts c
      where c.student_id is not null and c.education_year = (select max(education_year) from student_contracts) group by 1)`);
  const gpa = hasAcademic ? sql`coalesce(acg.gpa, nullif(students.gpa, 0))` : sql`nullif(students.gpa, 0)`;
  const res = await db.execute(sql`with ${sql.join(ctes, sql`, `)},
    st as (select students.id, students.faculty_id, students.group_id, ${gpa} as gpa, tl.tutor_id,
        ${hasAcademic ? sql`acd.debt_subjects` : sql`null::int`} as debt, ${hasAttendance ? sql`at.pct` : sql`null::numeric`} as pct,
        ${hasContracts ? sql`ct.debt` : sql`null::numeric`} as cdebt
      from students left join groups g on g.id = students.group_id left join tl on tl.student_id = students.id
        ${hasAcademic ? sql`left join acg on acg.student_id = students.id left join acd on acd.student_id = students.id` : sql``}
        ${hasAttendance ? sql`left join at on at.group_hemis_id = g.hemis_id` : sql``}
        ${hasContracts ? sql`left join ct on ct.student_id = students.id` : sql``}
      where ${studentWhere(actor, p)}),
    vs as (select s.faculty_id, count(*)::int as n from visits v join students s on s.id = v.student_id
      where v.deleted_at is null and ${studentWhere(actor, p, "s")}
        and v.visited_at >= (${p.from}::date)::timestamp at time zone 'Asia/Tashkent'
        and v.visited_at < ((${p.to}::date + 1))::timestamp at time zone 'Asia/Tashkent'
      group by 1),
    -- I-QX05: "Tyutorlar" — /tutors va monitoring bilan bir xil manba: faol tyutorlar, tyutorning fakulteti bo'yicha
    tf as (select faculty_id, count(*)::int as n from tutors where active group by 1)
    select coalesce(dep.name->>'uz', 'Fakultet ko''rsatilmagan') as faculty, count(*)::int as students,
      count(distinct st.group_id)::int as groups, coalesce(max(tf.n), 0)::int as tutors,
      round(100.0 * count(st.tutor_id) / nullif(count(*), 0), 1) as linked_pct,
      round(avg(st.gpa)::numeric, 2) as avg_gpa, count(*) filter (where st.gpa < 3)::int as low_gpa,
      ${hasAcademic && closedYear ? sql`count(*) filter (where st.debt > 0)::int` : sql`null::int`} as debtors,
      round(avg(st.pct)::numeric, 1) as avg_att,
      ${hasAttendance ? sql`count(*) filter (where st.pct < ${ATTENDANCE_ZONES.warn})::int` : sql`null::int`} as red_att,
      ${hasContracts ? sql`count(*) filter (where st.cdebt > 0)::int` : sql`null::int`} as c_debtors,
      ${hasContracts ? sql`sum(st.cdebt)` : sql`null::numeric`} as c_debt,
      coalesce(max(vs.n), 0)::int as visits
    from st left join departments dep on dep.id = st.faculty_id left join vs on vs.faculty_id is not distinct from st.faculty_id
      left join tf on tf.faculty_id is not distinct from st.faculty_id
    group by dep.name->>'uz' order by 1`);
  return rowsOf(res).map((r) => ({
    faculty: str(r.faculty),
    students: num(r.students),
    groups: num(r.groups),
    tutors: num(r.tutors),
    linkedPct: num(r.linked_pct),
    avgGpa: num(r.avg_gpa),
    lowGpa: num(r.low_gpa),
    debtors: num(r.debtors),
    avgAttendance: num(r.avg_att),
    redAttendance: num(r.red_att),
    contractDebtors: num(r.c_debtors),
    contractDebt: r.c_debtors == null ? null : (num(r.c_debt) ?? 0),
    visits: num(r.visits),
  }));
}

function facultyStats(rows: ReportRow[]): ReportStat[] {
  const n = (k: string) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const nullAll = (k: string) => rows.length > 0 && rows.every((r) => r[k] == null);
  return [
    { label: "Fakultetlar", value: fmtInt(rows.length), tone: "primary" },
    { label: "Talabalar", value: fmtInt(n("students")), tone: "info" },
    { label: "Qarzdor fanli", value: nullAll("debtors") ? "Sinxronlanmagan" : fmtInt(n("debtors")), tone: "danger" },
    { label: "Kontrakt qarzdorlari", value: nullAll("contractDebtors") ? "Sinxronlanmagan" : fmtInt(n("contractDebtors")), tone: "danger" },
    { label: "Tashriflar (davr)", value: fmtInt(n("visits")), tone: "success" },
  ];
}

/* ───────── davomat hududlari (guruhlar) ───────── */

function zoneOf(pct: number | null): AttendanceZoneKey {
  if (pct == null) return "none";
  if (pct >= ATTENDANCE_ZONES.good) return "good";
  if (pct >= ATTENDANCE_ZONES.warn) return "warn";
  return "bad";
}

async function attendanceRows(actor: Actor, p: ReportParams): Promise<ReportRow[]> {
  const res = await db.execute(sql`with d as (
      select a.group_hemis_id, round((sum(a.total_percent * greatest(coalesce(a.lessons, 1), 1)) / nullif(sum(greatest(coalesce(a.lessons, 1), 1)), 0))::numeric, 1) as pct,
             count(distinct a.day)::int as days
        from attendance_group_daily a where a.day between ${p.from}::date and ${p.to}::date and a.total_percent is not null group by 1),
    sg as (select students.group_id, count(*)::int as n, min(students.level_code) as level from students where ${studentWhere(actor, p)} and students.group_id is not null group by 1),
    tgn as (select tg.group_id, string_agg(distinct e.full_name, ', ') as names from tutor_groups tg join tutors t on t.id = tg.tutor_id
      join employees e on e.id = t.employee_id where tg.valid_to is null and tg.group_id in (select group_id from sg) group by 1),
    tsn as (select s2.group_id, string_agg(distinct e.full_name, ', ') as names from students s2 join tutor_students ts on ts.student_id = s2.id and ts.valid_to is null
      join tutors t on t.id = ts.tutor_id join employees e on e.id = t.employee_id where s2.hemis_active and s2.group_id in (select group_id from sg) group by 1)
    select g.name as grp, dep.name->>'uz' as faculty,
      (select c.name->>'uz' from classifiers c where c.classifier = 'h_course' and c.code = coalesce(g.level_code, sg.level)) as course,
      coalesce(tgn.names, tsn.names) as tutor, sg.n as students, d.pct, d.days
    from sg join groups g on g.id = sg.group_id left join departments dep on dep.id = g.faculty_id left join d on d.group_hemis_id = g.hemis_id
      left join tgn on tgn.group_id = g.id left join tsn on tsn.group_id = g.id
    order by d.pct asc nulls last, g.name`);
  return rowsOf(res).map((r) => {
    const pct = num(r.pct);
    return {
      group: str(r.grp),
      faculty: str(r.faculty),
      course: str(r.course),
      tutor: str(r.tutor) ?? "Biriktirilmagan",
      students: num(r.students),
      attendancePct: pct,
      zone: ZONE_LABEL[zoneOf(pct)],
      days: num(r.days) ?? 0,
    };
  });
}

function attendanceStats(rows: ReportRow[]): ReportStat[] {
  const by = (z: AttendanceZoneKey) => rows.filter((r) => r.zone === ZONE_LABEL[z]);
  const st = (rs: ReportRow[]) => rs.reduce((a, r) => a + (Number(r.students) || 0), 0);
  const cell = (z: AttendanceZoneKey) => ({ value: `${fmtInt(st(by(z)))} talaba`, split: [{ label: "Guruhlar", value: fmtInt(by(z).length) }] });
  return [
    { label: ZONE_LABEL.good, ...cell("good"), tone: "success" },
    { label: ZONE_LABEL.warn, ...cell("warn"), tone: "warning" },
    { label: ZONE_LABEL.bad, ...cell("bad"), tone: "danger" },
    { label: "Davomat qayd etilmagan", ...cell("none"), tone: "neutral" },
  ];
}

/* ───────── D-130: kontrakt qarzdorligi jamlanmasi ───────── */

async function contractDebtReport(actor: Actor, p: ReportParams): Promise<{ rows: ReportRow[]; stats: ReportStat[]; notes: string[] }> {
  const d = await getContractDebt(actor, PERM, { facultyId: p.facultyId, course: p.course, year: p.contractYear });
  if (!d) return { rows: [], stats: [], notes: [] };
  const row = (section: string, name: string, a: DebtAgg): ReportRow => ({
    section,
    name,
    students: a.students,
    debtors: a.debtors,
    debtorPct: a.debtorPct,
    amount: a.amount,
    paid: a.paid,
    debt: a.debt,
    paidPct: a.paidPct,
    share: a.share,
  });
  const rows: ReportRow[] = [
    ...d.faculties.map((f) => row("Fakultet", f.name, f)),
    row("Fakultet", "JAMI", sumRows(d.faculties, d.total.debt)),
    ...d.courses.map((c) => row("Kurs", c.name, c)),
    row("Kurs", "JAMI", sumRows(d.courses, d.total.debt)),
  ];
  const t = d.total;
  return {
    rows,
    notes: [`O'quv yili: ${d.yearLabel}. Qarz = kontrakt summasi − to'langan (HEMIS contract-list, faol talabalar).`],
    stats: [
      { label: "Jami kontrakt summasi", value: `${fmtInt(t.amount)} so'm`, tone: "primary", split: [{ label: "Kontraktli talabalar", value: fmtInt(t.students) }] },
      { label: "Jami to'langan", value: `${fmtInt(t.paid)} so'm`, tone: "success", split: [{ label: "To'lov", value: t.paidPct == null ? "—" : `${fmtDec(t.paidPct, 1)}%` }] },
      { label: "Jami qarz", value: `${fmtInt(t.debt)} so'm`, tone: "danger" },
      { label: "Qarzdor talabalar", value: fmtInt(t.debtors), tone: "warning", split: [{ label: "Ulushi", value: t.debtorPct == null ? "—" : `${fmtDec(t.debtorPct, 1)}%` }] },
    ],
  };
}

/* ───────── umumiy API ───────── */

/** Sahifa uchun: oldindan ko'rish (≤ `limit` qator) + jami + qisqa statistikalar. */
export async function previewReport(actor: Actor, type: ReportType, params: ReportParams, limit = 100): Promise<ReportPreview> {
  assertAllowed(actor, type);
  const def = REPORTS[type];
  const p = effective(actor, params);
  const availability = await reportAvailability(type);
  if (availability) return { def, availability, rows: [], total: 0, stats: [], notes: [] };
  if (REG_MODE[type]) return { def, availability, ...(await registryPreview(actor, type, p, limit)) };
  if (type === "contract_debt") {
    const r = await contractDebtReport(actor, p);
    return { def, availability, rows: r.rows.slice(0, limit), total: r.rows.length, stats: r.stats, notes: r.notes };
  }
  if (isOfficialReport(type)) {
    const r = await officialReport(actor, type, p, studentWhere(actor, p), limit);
    if (r.unavailable) return { def, availability: { reason: r.unavailable, hint: "KPI → Davrlar bo'limida o'quv yili choraklarini yarating." }, rows: [], total: 0, stats: [], notes: [], period: r.period };
    return { def, availability, rows: r.rows, total: r.total, stats: r.stats, notes: [`Hisobot davri: ${r.period.label}.`, ...r.notes], period: r.period };
  }
  const all = type === "tutors" ? await tutorRows(actor, p) : type === "faculties" ? await facultyRows(actor, p) : await attendanceRows(actor, p);
  const stats = type === "tutors" ? tutorStats(all) : type === "faculties" ? facultyStats(all) : attendanceStats(all);
  const notes = def.periodNote ? [`Davr: ${dmy(p.from)} — ${dmy(p.to)}. ${def.periodNote}`] : [];
  return { def, availability, rows: all.slice(0, limit), total: all.length, stats, notes };
}

/** Eksport uchun barcha qatorlar (bo'laklab). */
export async function* reportChunks(actor: Actor, type: ReportType, params: ReportParams): AsyncGenerator<ReportRow[]> {
  assertAllowed(actor, type);
  const p = effective(actor, params);
  if (REG_MODE[type]) {
    yield* registryChunks(actor, type, p, EXPORT_MAX_ROWS);
    return;
  }
  if (type === "contract_debt") {
    yield (await contractDebtReport(actor, p)).rows;
    return;
  }
  if (type === "unassigned") {
    const all = await unassignedRows(studentWhere(actor, p), EXPORT_MAX_ROWS);
    for (let i = 0; i < all.length; i += 1000) yield all.slice(i, i + 1000);
    return;
  }
  if (isOfficialReport(type)) {
    const r = await officialReport(actor, type, p, studentWhere(actor, p), null);
    for (let i = 0; i < r.rows.length; i += 1000) yield r.rows.slice(i, i + 1000);
    return;
  }
  const all = type === "tutors" ? await tutorRows(actor, p) : type === "faculties" ? await facultyRows(actor, p) : await attendanceRows(actor, p);
  for (let i = 0; i < all.length; i += 1000) yield all.slice(i, i + 1000);
}

/** Filtr variantlari (scope ichida, nomlar bilan — D-66). */
export async function reportOptions(actor: Actor, facultyId?: string) {
  requirePermission(actor, PERM);
  const base = await registryOptions(actor, facultyId);
  const tutorOnly = isTutorOnly(actor);
  const tutors = tutorOnly
    ? []
    : (
        await listTutors(
          actor,
          { page: 1, size: 5000, sort: [{ field: "fullName", dir: "asc" }], filter: { active: ["true"], ...(facultyId && UUID.test(facultyId) ? { facultyId: [facultyId] } : {}) }, format: "json" },
          PERM,
        )
      ).items.map((t) => ({ value: t.id, label: t.fullName }));
  return { faculties: base.faculties, groups: base.groups, courses: base.courses, tutors };
}

/* ───────── eksport (oqim, audit, rate-limit) ───────── */

const XLSX_KIND: Record<ReportColumn["kind"], XlsxCellKind> = { text: "text", int: "int", num1: "num1", num2: "num2", pct: "num1", money: "int" };

function cellOf(c: ReportColumn, v: ReportValue): ReportValue {
  if (v === null || v === undefined) return null;
  if (c.kind === "text") return String(v);
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  if (c.kind === "int" || c.kind === "money") return Math.round(n);
  if (c.kind === "num2") return Math.round(n * 100) / 100;
  return Math.round(n * 10) / 10;
}

async function* numbered(def: ReportDef, chunks: AsyncIterable<ReportRow[]>): AsyncGenerator<ReportValue[][]> {
  let i = 0;
  for await (const chunk of chunks) yield chunk.map((r) => def.columns.map((c) => (c.key === "n" ? ++i : cellOf(c, r[c.key] ?? null))));
}

function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[ʻʼ'`‘’]/g, "")
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "x"
  );
}

async function filterLabels(p: ReportParams): Promise<{ faculty: string | null; group: string | null; tutor: string | null; course: string | null }> {
  const r = rowsOf(
    await db.execute(sql`select
      (select name->>'uz' from departments where id = ${p.facultyId ?? null}::uuid) as faculty,
      (select name from groups where id = ${p.groupId ?? null}::uuid) as grp,
      (select e.full_name from tutors t join employees e on e.id = t.employee_id where t.id = ${p.tutorId ?? null}::uuid) as tutor,
      (select name->>'uz' from classifiers where classifier = 'h_course' and code = ${p.course ?? null}) as course`),
  )[0];
  return { faculty: str(r?.faculty), group: str(r?.grp), tutor: str(r?.tutor), course: str(r?.course) };
}

/** Sarlavhadagi fakultet nomi: filtr bo'lmasa, scope bitta fakultet bo'lsa (dekan) — o'sha fakultet nomi. */
async function facultyLabel(actor: Actor, chosen: string | null): Promise<string> {
  if (chosen) return chosen;
  const sc = resolveScope(actor, PERM);
  if (sc.kind === "limited" && sc.facultyIds.length === 1 && !sc.self) {
    const r = rowsOf(await db.execute(sql`select name->>'uz' as name from departments where id = ${sc.facultyIds[0]!}::uuid`))[0];
    if (r?.name) return String(r.name);
  }
  return "Hammasi (ruxsat doirasida)";
}

export type ExportResult = { filename: string; contentType: string; body: ReadableStream<Uint8Array>; rows: number };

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

/**
 * Server eksporti: ruxsat + flag `export.excel` + rate-limit 20/soat + qator chegarasi (20 000) + audit (fail-closed, D-92) →
 * oqimli javob tanasi. Audit yozilmasa — eksport bo'lmaydi.
 */
export async function exportReport(actor: Actor, type: ReportType, params: ReportParams, format: ExportFormat, meta: RequestMeta = {}): Promise<ExportResult> {
  assertAllowed(actor, type);
  if (!(await isFeatureEnabled("export.excel"))) throw new FeatureDisabledError("Eksport o'chirilgan (Sozlamalar → Funksiya kalitlari: export.excel)");
  const def = REPORTS[type];
  const p = effective(actor, params);
  const pre = await previewReport(actor, type, p, 10);
  if (pre.availability) throw new ValidationError(pre.availability.reason, { type: pre.availability.reason });
  if (pre.total > EXPORT_MAX_ROWS)
    throw new ValidationError(`Juda ko'p qator (${pre.total}). Bir faylda ko'pi bilan ${EXPORT_MAX_ROWS} — fakultet yoki kurs bo'yicha toraytiring.`, { rows: String(pre.total) });
  const rl = await hitRateLimit(RATE_RULES.export, actor.userId);
  if (rl.limited) throw new RateLimitError(`Soatiga ${RATE_RULES.export.max} ta eksport chegarasi. ${Math.ceil(rl.retryAfterMs / 60_000)} daqiqadan so'ng urining.`, rl.retryAfterMs / 1000);

  const labels = await filterLabels(p);
  const now = new Date();
  const scope = resolveScope(actor, PERM);
  // D-92: audit fail-closed — xato bo'lsa eksport boshlanmaydi (writeAudit xatoni yutadi, shuning uchun to'g'ridan-to'g'ri).
  await db.insert(auditLog).values({
    action: "export.report",
    entity: "report",
    entityId: type,
    actorUserId: actor.userId,
    actorLabel: actor.user?.name ?? actor.user?.login ?? null,
    actorRoles: [...new Set(actor.grants.map((g) => g.role))],
    facultyId: p.facultyId ?? null,
    after: redact({ type, format, rows: pre.total, scope: scope.kind, filters: { faculty: labels.faculty, course: labels.course, group: labels.group, tutor: labels.tutor, from: p.from, to: p.to, period: pre.period?.label ?? null } }),
    ip: meta.ip?.slice(0, 64) ?? null,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
    requestId: meta.requestId?.slice(0, 64) ?? null,
  });

  const date = tashkentDate(now);
  const filename = [def.fileBase, labels.faculty ? slug(labels.faculty) : null, date].filter(Boolean).join("_") + `.${format}`;
  const rows = numbered(def, reportChunks(actor, type, p));

  if (format === "csv") {
    const gen = (async function* () {
      const te = new TextEncoder();
      yield te.encode(CSV_BOM + csvLine(def.columns.map((c) => c.header)));
      for await (const chunk of rows) yield te.encode(chunk.map((r) => csvLine(r)).join(""));
    })();
    return { filename, contentType: CSV_MIME, body: toStream(gen), rows: pre.total };
  }

  const asOf = Object.values(await lastSuccessAt(["students"]).catch(() => ({}) as Record<string, string | null>)).find(Boolean) ?? null;
  const fmtTs = (d: Date) => new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Tashkent", dateStyle: "short", timeStyle: "short" }).format(d);
  const official = await getOfficialSettings();
  const metaRows: ReportValue[][] = [
    ["Hisobot", isTutorOnly(actor) && def.tutorTitle ? def.tutorTitle : def.title],
    ["Universitet", official.university],
    ...(pre.period ? [["Hisobot davri", pre.period.label] as ReportValue[]] : []),
    ["Fakultet", labels.faculty ?? "Hammasi (ruxsat doirasida)"],
    ["Kurs", labels.course ?? "Hammasi"],
    ["Guruh", labels.group ?? "Hammasi"],
    ["Tyutor", labels.tutor ?? "Hammasi"],
    ...(def.filters.includes("period") ? [["Davr", `${dmy(p.from)} — ${dmy(p.to)}`] as ReportValue[]] : []),
    ...(def.filters.includes("contractYear") ? [["O'quv yili (kontrakt)", pre.notes[0]?.match(/\d{4}-\d{4}/)?.[0] ?? (p.contractYear ? eduYear(p.contractYear) : "Eng so'nggi")] as ReportValue[]] : []),
    ["Qatorlar soni", pre.total],
    ["Ma'lumot holati", asOf ? `${fmtTs(new Date(asOf))} (HEMIS sinxroni)` : "HEMIS sinxroni hali bajarilmagan"],
    ["Manba", "Lokal baza (HEMIS sinxroni natijasi); HEMIS'ga to'g'ridan-to'g'ri so'rov yo'q"],
    ["Yaratilgan", fmtTs(now)],
    ["Yaratdi", [actor.user?.name ?? actor.user?.login ?? "—", [...new Set(actor.grants.map((g) => g.role))].join(", ")].join(" · ")],
    ["Maxfiylik", "Telefon, manzil va boshqa shaxsiy aloqa ma'lumotlari hisobotga kiritilmaydi"],
  ];
  const gen = xlsxStream(
    [
      {
        name: def.title,
        columns: def.columns.map((c) => ({ header: c.header, kind: XLSX_KIND[c.kind], width: c.width })),
        rows,
        // D-122: rasmiy shakl — sarlavha (universitet, hisobot nomi, davr, fakultet, sana) va imzo joylari.
        ...(isOfficialReport(type)
          ? {
              preamble: [official.university, def.title, `Hisobot davri: ${pre.period?.label ?? "—"}`, `Fakultet: ${await facultyLabel(actor, labels.faculty)}`, `Yaratilgan sana: ${fmtTs(now)}`],
              footer: official.signers.map((s) => [null, s.position, "____________________", s.name || "(F.I.O.)"]),
            }
          : {}),
      },
      { name: "Ma'lumot", columns: [{ header: "Maydon", kind: "text", width: 22 }, { header: "Qiymat", kind: "text", width: 70 }], rows: [metaRows] },
    ],
    now,
  );
  return { filename, contentType: XLSX_MIME, body: toStream(gen), rows: pre.total };
}

/* ───────── D-122: rasmiy hisobot — chop etish / PDF (brauzer print) ───────── */

export type PrintableReport = {
  def: ReportDef;
  preview: ReportPreview;
  university: string;
  signers: { position: string; name: string }[];
  facultyLabel: string;
  courseLabel: string | null;
  generatedAt: string;
};

/**
 * Chop etish sahifasi (`/reports/print/[key]`) ma'lumoti: faqat rasmiy hisobotlar, flag `export.pdf`, ≤ 20 000 qator,
 * audit `export.report` (format `print`, fail-closed — eksport bilan bir xil siyosat, D-92).
 */
export async function printableReport(actor: Actor, type: ReportType, params: ReportParams, meta: RequestMeta = {}): Promise<PrintableReport> {
  assertAllowed(actor, type);
  if (!isOfficialReport(type)) throw new ValidationError("Bu hisobot turi uchun chop etish shakli yo'q", { type: "Rasmiy hisobot emas" });
  if (!(await isFeatureEnabled("export.pdf"))) throw new FeatureDisabledError("PDF / chop etish o'chirilgan (Sozlamalar → Funksiya kalitlari: export.pdf)");
  const def = REPORTS[type];
  const p = effective(actor, params);
  const preview = await previewReport(actor, type, p, EXPORT_MAX_ROWS);
  if (preview.availability) throw new ValidationError(preview.availability.reason, { type: preview.availability.reason });
  if (preview.total > EXPORT_MAX_ROWS)
    throw new ValidationError(`Juda ko'p qator (${preview.total}). Bir hujjatda ko'pi bilan ${EXPORT_MAX_ROWS} — fakultet bo'yicha toraytiring.`, { rows: String(preview.total) });
  const [labels, official] = await Promise.all([filterLabels(p), getOfficialSettings()]);
  const scope = resolveScope(actor, PERM);
  await db.insert(auditLog).values({
    action: "export.report",
    entity: "report",
    entityId: type,
    actorUserId: actor.userId,
    actorLabel: actor.user?.name ?? actor.user?.login ?? null,
    actorRoles: [...new Set(actor.grants.map((g) => g.role))],
    facultyId: p.facultyId ?? null,
    after: redact({ type, format: "print", rows: preview.total, scope: scope.kind, filters: { faculty: labels.faculty, course: labels.course, period: preview.period?.label ?? null } }),
    ip: meta.ip?.slice(0, 64) ?? null,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
    requestId: meta.requestId?.slice(0, 64) ?? null,
  });
  return {
    def,
    preview,
    university: official.university,
    signers: official.signers,
    facultyLabel: await facultyLabel(actor, labels.faculty),
    courseLabel: labels.course,
    generatedAt: new Date().toISOString(),
  };
}
