/**
 * D-122 · Vazirlik shaklidagi rasmiy hisobotlar (qatorlar). FAQAT lokal baza; mavjud servislar o'zgartirilmasdan qayta ishlatiladi:
 *  - `tutor_quarterly` — `listTutors` (reports.export scope) + `normFulfillmentByTutor` (D-120) + `tutorStudentMetrics` (panel bilan
 *    bir xil manba) + `listResults` (chorak KPI);
 *  - `kpi_annual` — yil choraklari (va yillik davr, bo'lsa) bo'yicha `listResults`; 501-son nizom bloklari (I–VII);
 *  - `housing_visits` — talabalar (`h_accommodation`) × chorakdagi tashriflar (`visits`, qabul qilingan / kutilayotgan);
 *  - `unassigned` — D-117 ta'rifi (faol, faol `tutor_students` yo'q; sabab — guruh tyutorlari soni bo'yicha).
 * Tyutor (faqat o'zi) uchun yopiq (`reportAllowed`). PII yo'q (telefon/manzil/pasport/PINFL ustunlari yo'q).
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "../../db/client";
import type { Actor } from "../http/service";
import { listResults, type ResultRowDto } from "../kpi/results";
import { resolvePeriod, tutorStudentMetrics, type QuarterOption } from "../leadership/service";
import { rankDesc, sumFulfillment } from "../leadership/calc";
import { listTutors, type TutorDto } from "../org/tutors";
import { resolveScope } from "../rbac";
import { REASON_LABEL, UNASSIGNED_REASONS, type UnassignedReason } from "../students/unassigned";
import { listNormYears, normFulfillmentByTutor } from "../visits/norms";
import { KPI_501_BLOCKS, type ReportType } from "./catalog";

const PERM = "reports.export" as const;

type Value = string | number | null;
type Row = Record<string, Value>;
type Stat = { label: string; value: string; split?: { label: string; value: string }[]; tone?: "primary" | "success" | "warning" | "danger" | "info" | "violet" | "neutral" };

export type OfficialParams = { facultyId?: string; course?: string; quarterId?: string; yearKey?: string };

/** Hisobot davri (sarlavha uchun). */
export type OfficialPeriod = { label: string; from: string | null; to: string | null; quarter: QuarterOption | null; year: { key: string; name: string } | null; quarters: QuarterOption[] };

export type OfficialResult = { rows: Row[]; stats: Stat[]; notes: string[]; period: OfficialPeriod; unavailable?: string };

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}
const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));
const fmtInt = (n: number) => new Intl.NumberFormat("en-US").format(Math.round(n)).replace(/,/g, " ");
const fmtDec = (n: number, d = 1) => n.toFixed(d).replace(".", ",");
export const dmy = (d: string) => d.split("-").reverse().join(".");
const tashkentToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());
const idList = (ids: readonly string[]) =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

/** reports.export scope → tyutor fakulteti filtri (`null` — hammasi). So'ralgan fakultet scope tashqarisida → bo'sh ro'yxat. */
export function officialFaculties(actor: Actor, facultyId?: string): string[] | null {
  const s = resolveScope(actor, PERM);
  if (s.kind === "none") return [];
  if (s.kind === "all") return facultyId ? [facultyId] : null;
  if (facultyId) return s.facultyIds.includes(facultyId) ? [facultyId] : [];
  return s.facultyIds;
}

export async function officialPeriod(type: ReportType, p: OfficialParams): Promise<OfficialPeriod> {
  const today = tashkentToday();
  if (type === "unassigned") return { label: `${dmy(today)} holatiga`, from: null, to: today, quarter: null, year: null, quarters: [] };
  const r = await resolvePeriod({ year: p.yearKey, quarter: p.quarterId });
  if (type === "kpi_annual") {
    const first = r.quarters[0];
    const last = r.quarters[r.quarters.length - 1];
    return { label: r.year ? `${r.year.name}${first && last ? ` (${dmy(first.startsOn)} — ${dmy(last.endsOn)})` : ""}` : "O'quv yili aniqlanmadi", from: first?.startsOn ?? null, to: last?.endsOn ?? null, quarter: null, year: r.year, quarters: r.quarters };
  }
  const q = r.quarter;
  return { label: q ? `${q.name} (${dmy(q.startsOn)} — ${dmy(q.endsOn)})` : "Chorak aniqlanmadi", from: q?.startsOn ?? null, to: q?.endsOn ?? null, quarter: q, year: r.year, quarters: r.quarters };
}

async function scopedTutors(actor: Actor, facultyId?: string): Promise<TutorDto[]> {
  const { items } = await listTutors(
    actor,
    { page: 1, size: 5000, sort: [{ field: "fullName", dir: "asc" }], filter: { active: ["true"], ...(facultyId ? { facultyId: [facultyId] } : {}) }, format: "json" },
    PERM,
  );
  return items;
}

const evaluated = (r: ResultRowDto) => !!r.categoryCode && r.categoryCode !== "not_evaluated";

async function kpiByTutor(actor: Actor, periodId: string) {
  const res = await listResults(actor, { periodId }).catch(() => null);
  if (!res || res.state !== "ok") return { ok: false as const, rows: new Map<string, ResultRowDto>(), res };
  return { ok: true as const, rows: new Map(res.rows.filter(evaluated).map((r) => [r.tutorId, r])), res };
}

/** Filtr variantlari: o'quv yillari va ularning choraklari (yangidan eskiga). */
export async function periodChoices(): Promise<{ key: string; name: string; quarters: { id: string; name: string }[] }[]> {
  return (await listNormYears()).map((y) => ({ key: y.key, name: y.name, quarters: y.quarters.map((q) => ({ id: q.id, name: q.name })) }));
}

/* ───────── 1. Tyutorlar faoliyati choraklik hisoboti ───────── */

async function tutorQuarterly(actor: Actor, p: OfficialParams, period: OfficialPeriod): Promise<OfficialResult> {
  const q = period.quarter;
  if (!q) return { rows: [], stats: [], notes: [], period, unavailable: "KPI choraklari yaratilmagan (KPI → Davrlar) — hisobot davri aniqlanmaydi." };
  const today = tashkentToday();
  const to = q.endsOn < today ? q.endsOn : today;
  const tutors = await scopedTutors(actor, p.facultyId);
  const ids = tutors.map((t) => t.id);
  const [norm, metrics, kpi, vis] = await Promise.all([
    ids.length ? normFulfillmentByTutor(ids, q.startsOn, q.endsOn) : Promise.resolve(null),
    tutorStudentMetrics(officialFaculties(actor, p.facultyId), q.startsOn, to),
    kpiByTutor(actor, q.id),
    ids.length
      ? db.execute(sql`select v.tutor_id, count(*) filter (where v.review_status = 'approved')::int as a, count(*) filter (where v.review_status = 'pending')::int as p
          from visits v where v.deleted_at is null and v.tutor_id in (${idList(ids)})
            and v.visited_at >= (${q.startsOn}::date)::timestamp at time zone 'Asia/Tashkent'
            and v.visited_at < ((${q.endsOn}::date + 1))::timestamp at time zone 'Asia/Tashkent'
          group by 1`)
      : Promise.resolve(null),
  ]);
  const visBy = new Map(rowsOf(vis).map((r) => [String(r.tutor_id), { a: num(r.a) ?? 0, p: num(r.p) ?? 0 }]));
  const rows: Row[] = tutors.map((t) => {
    const n = norm?.byTutor.get(t.id);
    const m = metrics.byTutor.get(t.id);
    const k = kpi.rows.get(t.id);
    const v = visBy.get(t.id) ?? { a: 0, p: 0 };
    return {
      tutor: t.fullName,
      faculty: t.facultyName,
      groups: t.groupCount,
      students: t.studentCount,
      normDen: n && n.den > 0 ? n.den : null,
      normNum: n && n.den > 0 ? n.num : null,
      visitPct: n && n.value !== null ? Math.round(n.value * 10) / 10 : null,
      visitsApproved: v.a,
      visitsPending: v.p,
      attendancePct: m?.attendancePct ?? null,
      academicDebtors: m?.academicDebtors ?? null,
      kpi: k ? k.total : null,
      category: k ? k.categoryLabel : kpi.ok ? "Baholanmagan" : null,
    };
  });
  const fsum = sumFulfillment(tutors.map((t) => norm?.byTutor.get(t.id)).filter((x): x is NonNullable<typeof x> => !!x && x.den > 0));
  const kpis = rows.map((r) => r.kpi).filter((x): x is number => typeof x === "number");
  const notes: string[] = [];
  if (fsum.den === 0) notes.push(`${q.name}: talabalar uchun tashrif normasi belgilanmagan — bajarilish ustunlari bo'sh (Tashriflar → Normalar).`);
  if (!kpis.length) notes.push(kpi.ok ? `${q.name}: KPI natijalari hali hisoblanmagan — KPI ustunlari "Baholanmagan".` : "KPI modeli/davri sozlanmagan — KPI ustunlari bo'sh.");
  if (metrics.closedYear) notes.push(`Akademik qarzdorlik — ${metrics.closedYear}-${Number(metrics.closedYear) + 1} o'quv yili (oxirgi yopilgan) bo'yicha.`);
  return {
    rows,
    period,
    notes,
    stats: [
      { label: "Tyutorlar", value: fmtInt(rows.length), tone: "primary" },
      { label: "Biriktirilgan talabalar", value: fmtInt(rows.reduce((a, r) => a + (Number(r.students) || 0), 0)), tone: "info" },
      { label: "Tashrif normasi bajarilishi", value: fsum.pct === null ? "Norma yo'q" : `${fmtDec(fsum.pct)}%`, split: fsum.den ? [{ label: "Bajarilgan / norma", value: `${fmtInt(fsum.num)} / ${fmtInt(fsum.den)}` }] : undefined, tone: "success" },
      { label: "Qabul qilingan tashriflar", value: fmtInt(rows.reduce((a, r) => a + (Number(r.visitsApproved) || 0), 0)), tone: "success" },
      { label: "KPI o'rtacha", value: kpis.length ? fmtDec(kpis.reduce((a, b) => a + b, 0) / kpis.length, 2) : "Hisoblanmagan", tone: "violet" },
    ],
  };
}

/* ───────── 2. Yillik yakuniy KPI hisoboti (501-son nizom) ───────── */

async function kpiAnnual(actor: Actor, p: OfficialParams, period: OfficialPeriod): Promise<OfficialResult> {
  if (!period.year || !period.quarters.length) return { rows: [], stats: [], notes: [], period, unavailable: "O'quv yili choraklari (KPI davrlari) yaratilmagan." };
  const today = tashkentToday();
  const started = period.quarters.filter((q) => q.startsOn <= today);
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const [tutors, yearRes, ...qRes] = await Promise.all([
    scopedTutors(actor, p.facultyId),
    UUID.test(period.year.key) ? kpiByTutor(actor, period.year.key) : Promise.resolve(null),
    ...started.map((q) => kpiByTutor(actor, q.id)),
  ]);
  const anyOk = [yearRes, ...qRes].find((x) => x?.ok && x.res && x.res.state === "ok");
  const okRes = anyOk?.res && anyOk.res.state === "ok" ? anyOk.res : null;
  const cats = okRes ? [...okRes.categories].sort((a, b) => b.minScore - a.minScore) : [];
  const catOf = (total: number) => cats.find((c) => total >= c.minScore)?.label ?? null;
  const qIndex = new Map(started.map((q, i) => [q.id, i]));

  const base = tutors.map((t) => {
    const row: Row = { tutor: t.fullName, faculty: t.facultyName, q1: null, q2: null, q3: null, q4: null };
    const quarterRows: ResultRowDto[] = [];
    started.forEach((q) => {
      const r = qRes[qIndex.get(q.id)!]?.rows.get(t.id);
      if (r) {
        row[`q${q.no}`] = r.total;
        quarterRows.push(r);
      }
    });
    const y = yearRes?.rows.get(t.id);
    let total: number | null = null;
    let category: string | null = null;
    let basis = "Baholanmagan";
    const blocks: Record<string, number | null> = Object.fromEntries(KPI_501_BLOCKS.map((b) => [b, null]));
    if (y) {
      total = y.total;
      category = y.categoryLabel;
      basis = "Yillik KPI davri natijasi";
      for (const b of y.blocks) if (b.code in blocks) blocks[b.code] = b.points;
    } else if (quarterRows.length) {
      total = Math.round((quarterRows.reduce((a, r) => a + r.total, 0) / quarterRows.length) * 100) / 100;
      category = catOf(total);
      basis = `${quarterRows.length} chorak o'rtachasi`;
      for (const code of KPI_501_BLOCKS) {
        const pts = quarterRows.map((r) => r.blocks.find((b) => b.code === code)?.points).filter((x): x is number => typeof x === "number");
        blocks[code] = pts.length ? Math.round((pts.reduce((a, b) => a + b, 0) / pts.length) * 10) / 10 : null;
      }
    }
    for (const code of KPI_501_BLOCKS) row[`b${code}`] = blocks[code] ?? null;
    return { ...row, total, category: category ?? (okRes ? "Baholanmagan" : null), basis };
  });
  const ranked = rankDesc(base, (r) => (typeof r.total === "number" ? r.total : null)).map((r) => ({ ...r, rank: r.rank }) as Row);
  const totals = ranked.map((r) => r.total).filter((x): x is number => typeof x === "number");
  const notes: string[] = [];
  if (okRes) notes.push(`Bloklar: ${okRes.blocks.map((b) => `${b.code} — ${b.name} (${b.max})`).join("; ")}.`);
  if (!totals.length) notes.push(`${period.year.name}: KPI natijalari hali hisoblanmagan — ballar bo'sh, toifa "Baholanmagan".`);
  if (started.length < period.quarters.length) notes.push(`Boshlanmagan choraklar: ${period.quarters.filter((q) => q.startsOn > today).map((q) => q.name).join(", ")}.`);
  const dist = cats.map((c) => ({ label: c.label, value: fmtInt(ranked.filter((r) => r.category === c.label).length) }));
  return {
    rows: ranked,
    period,
    notes,
    stats: [
      { label: "Tyutorlar", value: fmtInt(ranked.length), tone: "primary" },
      { label: "Baholangan", value: fmtInt(totals.length), tone: "info" },
      { label: "Yillik o'rtacha ball", value: totals.length ? fmtDec(totals.reduce((a, b) => a + b, 0) / totals.length, 2) : "Hisoblanmagan", tone: "violet", split: totals.length && dist.length ? dist : undefined },
    ],
  };
}

/* ───────── 3. Talabalar turar joyi va tashriflar ───────── */

async function housingVisits(where: SQL, period: OfficialPeriod): Promise<OfficialResult> {
  const q = period.quarter;
  if (!q) return { rows: [], stats: [], notes: [], period, unavailable: "KPI choraklari yaratilmagan — hisobot davri aniqlanmaydi." };
  const res = await db.execute(sql`with st as materialized (select students.id, students.faculty_id, students.accommodation_code from students where ${where}),
    vv as (select v.student_id, count(*) filter (where v.review_status = 'approved')::int as a,
        count(*) filter (where v.review_status = 'approved' and v.kind <> 'online')::int as off,
        count(*) filter (where v.review_status = 'pending')::int as p
      from visits v where v.deleted_at is null and v.student_id in (select id from st)
        and v.visited_at >= (${q.startsOn}::date)::timestamp at time zone 'Asia/Tashkent'
        and v.visited_at < ((${q.endsOn}::date + 1))::timestamp at time zone 'Asia/Tashkent'
      group by 1),
    tl as (select distinct student_id from tutor_students where valid_to is null)
    select coalesce(dep.name->>'uz', 'Fakultet ko''rsatilmagan') as faculty, coalesce(c.name->>'uz', 'Ko''rsatilmagan') as acc,
      count(*)::int as students, count(tl.student_id)::int as linked, count(*) filter (where vv.a > 0)::int as visited,
      coalesce(sum(vv.a), 0)::int as visits, coalesce(sum(vv.off), 0)::int as offline, coalesce(sum(vv.p), 0)::int as pending
    from st left join departments dep on dep.id = st.faculty_id
      left join classifiers c on c.classifier = 'h_accommodation' and c.code = st.accommodation_code
      left join vv on vv.student_id = st.id left join tl on tl.student_id = st.id
    group by 1, 2 order by 1, 3 desc`);
  const rows: Row[] = rowsOf(res).map((r) => {
    const students = num(r.students) ?? 0;
    const visited = num(r.visited) ?? 0;
    return {
      faculty: str(r.faculty),
      accommodation: str(r.acc),
      students,
      linked: num(r.linked),
      visitedStudents: visited,
      coverage: students > 0 ? Math.round((visited / students) * 1000) / 10 : null,
      visits: num(r.visits),
      offline: num(r.offline),
      pending: num(r.pending),
    };
  });
  const sum = (k: string) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const byAcc = new Map<string, number>();
  for (const r of rows) byAcc.set(String(r.accommodation), (byAcc.get(String(r.accommodation)) ?? 0) + (Number(r.students) || 0));
  const st = sum("students");
  return {
    rows,
    period,
    notes: ["Tashriflar — chorak ichida, o'chirilmagan; \"qabul qilingan\" — tasdiqlangan (D-120). Turar joy turi — HEMIS (joriy holat)."],
    stats: [
      { label: "Faol talabalar", value: fmtInt(st), tone: "primary", split: [...byAcc].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([label, n]) => ({ label, value: fmtInt(n) })) },
      { label: "Tashrif qilingan talabalar", value: fmtInt(sum("visitedStudents")), split: [{ label: "Qamrov", value: st ? `${fmtDec((sum("visitedStudents") / st) * 100)}%` : "—" }], tone: "success" },
      { label: "Qabul qilingan tashriflar", value: fmtInt(sum("visits")), split: [{ label: "Shundan joyida", value: fmtInt(sum("offline")) }], tone: "info" },
      { label: "Tasdiq kutayotgan", value: fmtInt(sum("pending")), tone: "warning" },
    ],
  };
}

/* ───────── 4. Tyutorsiz talabalar (D-117 ta'rifi) ───────── */

function unassignedSql(where: SQL, limit: number | null): SQL {
  return sql`with tgc as (select tg.group_id, count(distinct tg.tutor_id)::int as n from tutor_groups tg where tg.valid_to is null group by 1)
    select students.full_name, students.student_id_number, dep.name->>'uz' as faculty, g.specialty_name as specialty, g.name as grp,
      (select c.name->>'uz' from classifiers c where c.classifier = 'h_course' and c.code = students.level_code) as course,
      (select c.name->>'uz' from classifiers c where c.classifier = 'h_education_form' and c.code = students.education_form_code) as eform,
      (select c.name->>'uz' from classifiers c where c.classifier = 'h_payment_form' and c.code = students.payment_form_code) as payment,
      (select c.name->>'uz' from classifiers c where c.classifier = 'h_accommodation' and c.code = students.accommodation_code) as acc,
      case when students.group_id is null then 'no_group' when tgc.n is null then 'group_no_tutor' when tgc.n > 1 then 'group_conflict' else 'not_spread' end as reason
    from students left join groups g on g.id = students.group_id left join departments dep on dep.id = students.faculty_id
      left join tgc on tgc.group_id = students.group_id
    where ${where} and not exists (select 1 from tutor_students ts where ts.student_id = students.id and ts.valid_to is null)
    order by dep.name->>'uz' nulls last, g.name nulls last, students.full_name
    ${limit === null ? sql`` : sql`limit ${limit}`}`;
}

const isReason = (v: unknown): v is UnassignedReason => typeof v === "string" && (UNASSIGNED_REASONS as readonly string[]).includes(v);

export async function unassignedRows(where: SQL, limit: number | null): Promise<Row[]> {
  return rowsOf(await db.execute(unassignedSql(where, limit))).map((r) => ({
    fullName: str(r.full_name),
    studentIdNumber: str(r.student_id_number),
    faculty: str(r.faculty),
    specialty: str(r.specialty),
    group: str(r.grp) ?? "Guruhsiz",
    course: str(r.course),
    educationForm: str(r.eform),
    payment: str(r.payment),
    accommodation: str(r.acc),
    reason: isReason(r.reason) ? REASON_LABEL[r.reason] : str(r.reason),
  }));
}

async function unassigned(where: SQL, period: OfficialPeriod, limit: number): Promise<OfficialResult & { total: number }> {
  const [rows, agg] = await Promise.all([
    unassignedRows(where, limit),
    db.execute(sql`with tgc as (select tg.group_id, count(distinct tg.tutor_id)::int as n from tutor_groups tg where tg.valid_to is null group by 1)
      select case when students.group_id is null then 'no_group' when tgc.n is null then 'group_no_tutor' when tgc.n > 1 then 'group_conflict' else 'not_spread' end as reason, count(*)::int as n
      from students left join tgc on tgc.group_id = students.group_id
      where ${where} and not exists (select 1 from tutor_students ts where ts.student_id = students.id and ts.valid_to is null) group by 1`),
  ]);
  const by = new Map(rowsOf(agg).map((r) => [String(r.reason), num(r.n) ?? 0]));
  const total = [...by.values()].reduce((a, b) => a + b, 0);
  return {
    rows,
    total,
    period,
    notes: ["Tyutorsiz — faol talaba, faol tyutor biriktirishi yo'q (D-117). Sabab guruh bo'yicha aniqlanadi."],
    stats: [
      { label: "Tyutorsiz talabalar", value: fmtInt(total), tone: "danger" },
      ...UNASSIGNED_REASONS.map((k): Stat => ({ label: REASON_LABEL[k], value: fmtInt(by.get(k) ?? 0), tone: k === "group_no_tutor" ? "warning" : "neutral" })),
    ],
  };
}

/** Rasmiy hisobot: oldindan ko'rish / eksport qatorlari. `studentWhere` — servisdagi talaba sharti (scope + filtrlar). */
export async function officialReport(actor: Actor, type: ReportType, p: OfficialParams, studentWhere: SQL, limit: number | null): Promise<OfficialResult & { total: number }> {
  const period = await officialPeriod(type, p);
  if (type === "unassigned") return unassigned(studentWhere, period, limit ?? 1_000_000);
  const r = type === "tutor_quarterly" ? await tutorQuarterly(actor, p, period) : type === "kpi_annual" ? await kpiAnnual(actor, p, period) : await housingVisits(studentWhere, period);
  return { ...r, total: r.rows.length, rows: limit === null ? r.rows : r.rows.slice(0, limit) };
}
