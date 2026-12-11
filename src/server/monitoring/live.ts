/**
 * B3 · Monitoring 9 tab — JONLI hisob (lokal baza, HEMIS chaqirilmaydi). `monitoring_snapshots` hali yo'q bo'lsa
 * (`metrics:build` ishlamagan) `getMonitoringTab` shu modulni ishlatadi. Metrika kalitlari = B1 `metric_defs` seed (barqaror).
 *
 * Qoida (D-62d, SOURCE-MAP §4.4/§7): manba yo'q katak — `value: null` + `reason`:
 *  - talabaga bog'liq metrikalar, tyutorda faol biriktirilgan talaba yo'q → `no_tutor_links`;
 *  - butun ustun manbasiz (Tutor API vazifalari, davomat, intizomiy chora…) → ustun `reason`.
 * Bir xil formulalar KPI bilan umumiy bo'lishi kerak (DQ-09) — `visits.coverage_pct` = o'quv yili boshidan tashrif etilgan / biriktirilgan.
 */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../../db/client";
import { academicYearStart } from "../http/service";
import { classifierAll, housingMap, isContractPayment, socialMap, GENDER, SOCIAL_KEYS } from "./labels";
import { academicYears, effectiveGpaSql, LOW_GPA } from "./academic";
import { expelledStatusCodes } from "./overview-real";
import { tableHasRows, tutorApiCoverage, tutorApiReason, type ReasonCode } from "./reasons";

export type LiveCell = { value: number | null; numerator: number | null; denominator: number | null; reason?: ReasonCode };
export type LiveResult = {
  byTutor: Map<string, Record<string, LiveCell>>;
  /** Butun ustun manbasiz bo'lsa — sabab. */
  columnReasons: Record<string, ReasonCode>;
  asOf: string | null;
  /** Hisob qaysi o'quv yili bo'yicha (akademik tab — oxirgi yopilgan yil, I-QW02). */
  educationYear?: string;
};

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const cell = (value: number | null, numerator: number | null = null, denominator: number | null = null): LiveCell => ({ value, numerator, denominator });
const none = (reason: ReasonCode): LiveCell => ({ value: null, numerator: null, denominator: null, reason });
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const inList = (ids: readonly string[]) => sql.join(ids.map((x) => sql`${x}`), sql`, `);
const codesIn = (codes: readonly string[]) => (codes.length ? sql`(${sql.join(codes.map((c) => sql`${c}`), sql`, `)})` : sql`(null)`);

/** Toshkent oyi boshi (UTC Date). */
function monthStart(now: Date): Date {
  const t = new Date(now.getTime() + 5 * 3600_000);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1) - 5 * 3600_000);
}
/** Semestr boshi: 1-sentabr yoki 1-fevral (Toshkent). */
function semesterStart(now: Date): Date {
  const t = new Date(now.getTime() + 5 * 3600_000);
  const m = t.getUTCMonth();
  const y = t.getUTCFullYear();
  if (m >= 8) return new Date(Date.UTC(y, 8, 1) - 5 * 3600_000);
  if (m >= 1) return new Date(Date.UTC(y, 1, 1) - 5 * 3600_000);
  return new Date(Date.UTC(y - 1, 8, 1) - 5 * 3600_000);
}

/** Tyutor → faol biriktirilgan (HEMIS'da faol) talabalar soni. */
async function assignedCounts(ids: readonly string[]): Promise<Map<string, number>> {
  const r = await db.execute(sql`
    select ts.tutor_id, count(*)::int as n
      from tutor_students ts join students s on s.id = ts.student_id and s.hemis_active
     where ts.valid_to is null and ts.tutor_id in (${inList(ids)})
     group by 1`);
  return new Map(rowsOf(r).map((x) => [String(x.tutor_id), num(x.n)]));
}

type Ctx = { ids: string[]; assigned: Map<string, number>; now: Date };

/** Talabaga bog'liq metrikalar: biriktirilgan talaba yo'q tyutorga `no_tutor_links`. */
function perTutor(c: Ctx, keys: readonly string[], rows: Map<string, Record<string, unknown>>, build: (r: Record<string, unknown>, assigned: number) => Record<string, LiveCell>) {
  const out = new Map<string, Record<string, LiveCell>>();
  for (const id of c.ids) {
    const a = c.assigned.get(id) ?? 0;
    out.set(id, a === 0 ? Object.fromEntries(keys.map((k) => [k, none("no_tutor_links")])) : build(rows.get(id) ?? {}, a));
  }
  return out;
}

const byTutorId = (rows: Record<string, unknown>[]) => new Map(rows.map((r) => [String(r.tutor_id), r]));
const STUDENTS_OF = (ids: readonly string[]) =>
  sql`tutor_students ts join students s on s.id = ts.student_id and s.hemis_active where ts.valid_to is null and ts.tutor_id in (${inList(ids)})`;

async function studentsTab(c: Ctx, keys: readonly string[]): Promise<LiveResult> {
  const [housing, payNames] = await Promise.all([housingMap(), classifierAll("h_payment_form")]);
  const codesOf = (k: string) => [...housing].filter(([, v]) => v === k).map(([code]) => code);
  const contractCodes = [...payNames].filter(([code, name]) => isContractPayment(code, name)).map(([code]) => code);
  const res = await db.execute(sql`
    select ts.tutor_id, count(*)::int as total,
           (count(*) filter (where s.gender_code = ${GENDER.male}))::int as male,
           (count(*) filter (where s.gender_code = ${GENDER.female}))::int as female,
           (count(*) filter (where s.accommodation_code in ${codesIn(codesOf("own_home"))}))::int as at_home,
           (count(*) filter (where s.accommodation_code in ${codesIn(codesOf("dorm"))}))::int as dorm,
           (count(*) filter (where s.accommodation_code in ${codesIn(codesOf("rent"))}))::int as rent,
           (count(*) filter (where s.payment_form_code in ${codesIn(contractCodes)}))::int as contract,
           (count(*) filter (where s.payment_form_code is not null and s.payment_form_code not in ${codesIn(contractCodes)}))::int as grant
      from ${STUDENTS_OF(c.ids)} group by 1`);
  const rows = byTutorId(rowsOf(res));
  const housingReason: ReasonCode | null = housing.size ? null : "mapping_missing";
  return {
    byTutor: perTutor(c, keys, rows, (r) => ({
      "students.total": cell(num(r.total)),
      "students.male": cell(num(r.male)),
      "students.female": cell(num(r.female)),
      "students.at_home": housingReason ? none(housingReason) : cell(num(r.at_home)),
      "students.dorm": housingReason ? none(housingReason) : cell(num(r.dorm)),
      "students.rent": housingReason ? none(housingReason) : cell(num(r.rent)),
      "students.grant": cell(num(r.grant)),
      "students.contract": cell(num(r.contract)),
    })),
    columnReasons: housingReason ? { "students.at_home": housingReason, "students.dorm": housingReason, "students.rent": housingReason } : {},
    asOf: null,
  };
}

/** ERP'ga kirishlar — `audit_log(action='auth.login')` (sessiyalar o'chiriladi, audit qoladi) × `tutors.user_id`. */
async function loginsTab(c: Ctx): Promise<LiveResult> {
  const month = monthStart(c.now).toISOString();
  const sem = semesterStart(c.now).toISOString();
  const res = await db.execute(sql`
    select t.id as tutor_id, u.id as user_id, u.last_login_at,
           (select count(*)::int from audit_log a where a.actor_user_id = t.user_id and a.action = 'auth.login' and a.at >= ${month}::timestamptz) as month,
           (select count(*)::int from audit_log a where a.actor_user_id = t.user_id and a.action = 'auth.login' and a.at >= ${sem}::timestamptz) as semester,
           (select max(a.at) from audit_log a where a.actor_user_id = t.user_id and a.action = 'auth.login') as last_audit
      -- I-QX07: dev login-as hisoblari (dev: prefiksi) real kirish emas
      from tutors t left join users u on u.id = t.user_id and u.login not like 'dev:%'
     where t.id in (${inList(c.ids)})`);
  const byTutor = new Map<string, Record<string, LiveCell>>();
  for (const r of rowsOf(res)) {
    const id = String(r.tutor_id);
    if (!r.user_id) {
      byTutor.set(id, { "logins.last_days_ago": none("no_erp_account"), "logins.month": none("no_erp_account"), "logins.semester": none("no_erp_account") });
      continue;
    }
    const lastRaw = [r.last_login_at, r.last_audit].filter((x) => x != null).map((x) => new Date(String(x instanceof Date ? x.toISOString() : x)).getTime());
    const last = lastRaw.length ? Math.max(...lastRaw) : null;
    byTutor.set(id, {
      "logins.last_days_ago": last === null ? none("no_erp_account") : cell(Math.max(0, Math.floor((c.now.getTime() - last) / 86_400_000))),
      "logins.month": cell(num(r.month)),
      "logins.semester": cell(num(r.semester)),
    });
  }
  return { byTutor, columnReasons: {}, asOf: c.now.toISOString() };
}

/**
 * O'zlashtirish (I-QW02, I-QW03): GPA — yagona manba `effectiveGpaSql` (student-gpa-list > avg_gpa, D-65d);
 * qarz/o'zlashtirganlar — OXIRGI YOPILGAN o'quv yili (`academicYears().closedYear`). Joriy ochiq yil siyrak —
 * undan hisoblash soxta nol beradi. Tyutor talabalarining birortasida yopilgan yil qatori bo'lmasa (masalan faqat
 * 1-kurs, 1-semestr yopilmagan) — `semester_not_closed`, `withA - debt` bo'sh ma'lumot ustida hisoblanmaydi.
 */
async function academicTab(c: Ctx, keys: readonly string[]): Promise<LiveResult> {
  const hasAcademic = await tableHasRows("student_academic");
  const { closedYear } = hasAcademic ? await academicYears() : { closedYear: null };
  const g = effectiveGpaSql(sql`s.id`, sql`s.gpa`);
  const res = await db.execute(sql`
    select x.tutor_id, count(*)::int as n,
           count(x.g)::int as graded,
           sum(x.g) as gpa_sum,
           (count(*) filter (where x.g < ${LOW_GPA}))::int as gpa_low
           ${
             closedYear
               ? sql`, (count(*) filter (where exists (select 1 from student_academic a where a.student_id = x.id
                        and a.education_year = ${closedYear} and a.debt_subjects > 0)))::int as debt,
                      (count(*) filter (where exists (select 1 from student_academic a where a.student_id = x.id
                        and a.education_year = ${closedYear} and (coalesce(a.subjects, 0) > 0 or a.gpa is not null))))::int as with_academic`
               : sql``
           }
      from (select ts.tutor_id, s.id, ${g} as g from ${STUDENTS_OF(c.ids)}) x
     group by 1`);
  const rows = byTutorId(rowsOf(res));
  const debtReason: ReasonCode | null = !hasAcademic ? "not_synced" : !closedYear ? "semester_not_closed" : null;
  return {
    byTutor: perTutor(c, keys, rows, (r) => {
      const graded = num(r.graded);
      const debt = num(r.debt);
      const withA = num(r.with_academic);
      const rowReason: ReasonCode | null = debtReason ?? (withA === 0 ? "semester_not_closed" : null);
      return {
        // Talabalar bor, lekin birortasida GPA yo'q (1-kurs, birinchi semestr yopilmagan) — soxta 0 emas, sabab
        "academic.gpa_avg": graded ? cell(Math.round((num(r.gpa_sum) / graded) * 100) / 100, num(r.gpa_sum), graded) : none(hasAcademic ? "semester_not_closed" : "not_synced"),
        "academic.gpa_low": graded ? cell(num(r.gpa_low)) : none(hasAcademic ? "semester_not_closed" : "not_synced"),
        "academic.debt": rowReason ? none(rowReason) : cell(debt),
        "academic.passed": rowReason ? none(rowReason) : cell(withA - debt),
        "academic.passed_pct": rowReason ? none(rowReason) : cell(pct(withA - debt, withA), withA - debt, withA),
      };
    }),
    columnReasons: debtReason ? { "academic.debt": debtReason, "academic.passed": debtReason, "academic.passed_pct": debtReason } : {},
    asOf: null,
    ...(closedYear ? { educationYear: closedYear } : {}),
  };
}

async function statusTab(c: Ctx, keys: readonly string[]): Promise<LiveResult> {
  const has = await tableHasRows("student_status_events");
  if (!has) {
    const cr = Object.fromEntries(keys.map((k) => [k, (k === "status.disciplinary" ? "hemis_field_absent" : "not_synced") as ReasonCode]));
    return { byTutor: new Map(c.ids.map((id) => [id, Object.fromEntries(keys.map((k) => [k, none(cr[k]!)]))])), columnReasons: cr, asOf: null };
  }
  const [names, expelled] = await Promise.all([classifierAll("h_student_status"), expelledStatusCodes()]);
  const codes = (re: RegExp) => [...names].filter(([, n]) => re.test(n)).map(([code]) => code);
  const groups: Record<string, string[]> = {
    "status.expelled": expelled, // dashboard bilan bir xil (overview-real)
    "status.academic_leave": codes(/ta.?til|академ.*отпуск/i),
    "status.dropped": codes(/qoldiril|kursdan qol|takror|повтор/i),
    "status.mobility": codes(/mobil/i),
  };
  // I-QW06: `tutor_students` faqat faol talabalarni saqlaydi — chetlatilgan/ta'tildagi talaba u yerda yo'q (soxta 0).
  // Hodisa tyutorga HEMIS hodisasidagi GURUH orqali bog'lanadi (`e.group_hemis_id` → `tutor_groups`, hodisa vaqtida amalda),
  // zaxira — talaba bo'yicha biriktirish tarixi (`tutor_students`, yopilganlari ham). Joriy (eng so'nggi) o'quv yili.
  const res = await db.execute(sql`
    with ev as (
      select e.student_hemis_id, e.status_code, coalesce(e.occurred_at::date, current_date) as d, e.group_hemis_id, e.student_id
        from student_status_events e
       where e.education_year = (select max(education_year) from student_status_events)),
    link as (
      select tg.tutor_id, ev.student_hemis_id, ev.status_code
        from ev join groups g on g.hemis_id = ev.group_hemis_id
        join tutor_groups tg on tg.group_id = g.id and (tg.valid_to is null or tg.valid_to >= ev.d)
       where tg.tutor_id in (${inList(c.ids)})
      union
      select ts.tutor_id, ev.student_hemis_id, ev.status_code
        from ev join tutor_students ts on ts.student_id = ev.student_id
       where ts.tutor_id in (${inList(c.ids)}))
    select tutor_id,
           ${sql.join(
             Object.entries(groups).map(([k, cs]) => sql`(count(distinct student_hemis_id) filter (where status_code in ${codesIn(cs)}))::int as ${sql.identifier(k.replace(".", "_"))}`),
             sql`, `,
           )}
      from link
     group by 1`);
  const rows = byTutorId(rowsOf(res));
  return {
    byTutor: perTutor(c, keys, rows, (r) => ({
      "status.disciplinary": none("hemis_field_absent"),
      ...Object.fromEntries(Object.entries(groups).map(([k, cs]) => [k, cs.length ? cell(num(r[k.replace(".", "_")])) : none("mapping_missing")])),
    })),
    columnReasons: { "status.disciplinary": "hemis_field_absent" },
    asOf: null,
  };
}

async function socialTab(c: Ctx, keys: readonly string[]): Promise<LiveResult> {
  const map = await socialMap();
  const res = await db.execute(sql`select ts.tutor_id, s.social_category_code as code, count(*)::int as n from ${STUDENTS_OF(c.ids)} group by 1, 2`);
  const acc = new Map<string, Record<string, number>>();
  for (const r of rowsOf(res)) {
    const k = r.code ? map.get(String(r.code)) : undefined;
    if (!k) continue;
    const m = acc.get(String(r.tutor_id)) ?? {};
    m[k] = (m[k] ?? 0) + num(r.n);
    acc.set(String(r.tutor_id), m);
  }
  // I-QW07: HEMIS `h_social_category` da mos kodi yo'q toifa (masalan "Harbiy xizmatchi farzandi") — 0 emas, "HEMIS bu maydonni bermaydi".
  const mapped = new Set(map.values());
  const reasonOf = (k: (typeof SOCIAL_KEYS)[number]): ReasonCode | null => (!map.size ? "mapping_missing" : mapped.has(k) ? null : "hemis_field_absent");
  const colReasons = Object.fromEntries(SOCIAL_KEYS.flatMap((k) => { const r = reasonOf(k); return r ? [[`social.${k}`, r]] : []; })) as Record<string, ReasonCode>;
  return {
    byTutor: perTutor(c, keys, new Map([...acc].map(([id, m]) => [id, m as Record<string, unknown>])), (r) =>
      Object.fromEntries(SOCIAL_KEYS.map((k) => { const rs = reasonOf(k); return [`social.${k}`, rs ? none(rs) : cell(num(r[k]))]; })),
    ),
    columnReasons: colReasons,
    asOf: null,
  };
}

async function contractTab(c: Ctx, keys: readonly string[]): Promise<LiveResult> {
  if (!(await tableHasRows("student_contracts"))) {
    return { byTutor: new Map(c.ids.map((id) => [id, Object.fromEntries(keys.map((k) => [k, none("not_synced")]))])), columnReasons: Object.fromEntries(keys.map((k) => [k, "not_synced" as ReasonCode])), asOf: null };
  }
  const res = await db.execute(sql`
    with per as (
      select s0.tutor_id, s0.id, sum(c.amount) as amount, sum(coalesce(c.paid, 0)) as paid
        from (select ts.tutor_id, s.id from ${STUDENTS_OF(c.ids)}) s0
        join student_contracts c on c.student_id = s0.id and c.education_year = (select max(education_year) from student_contracts)
       group by 1, 2)
    select tutor_id, count(*)::int as total,
           (count(*) filter (where amount > 0 and paid <= 0))::int as p0,
           (count(*) filter (where amount > 0 and paid > 0 and paid < amount * 0.25))::int as lt25,
           (count(*) filter (where amount > 0 and paid >= amount * 0.25 and paid < amount * 0.5))::int as p25,
           (count(*) filter (where amount > 0 and paid >= amount * 0.5 and paid < amount * 0.75))::int as p50,
           (count(*) filter (where amount > 0 and paid >= amount * 0.75 and paid < amount))::int as p75,
           (count(*) filter (where amount > 0 and paid >= amount))::int as p100,
           sum(amount) as amount, sum(paid) as paid
      from per group by 1`);
  const rows = byTutorId(rowsOf(res));
  return {
    byTutor: perTutor(c, keys, rows, (r) => ({
      "contract.total": cell(num(r.total)),
      "contract.unpaid": cell(num(r.p0)),
      "contract.paid_lt25": cell(num(r.lt25)),
      "contract.paid_25": cell(num(r.p25)),
      "contract.paid_50": cell(num(r.p50)),
      "contract.paid_75": cell(num(r.p75)),
      "contract.paid_100": cell(num(r.p100)),
      "contract.paid_pct": num(r.amount) > 0 ? cell(pct(num(r.paid), num(r.amount)), num(r.paid), num(r.amount)) : none("not_synced"),
    })),
    columnReasons: {},
    asOf: null,
  };
}

async function visitsTab(c: Ctx): Promise<LiveResult> {
  const month = monthStart(c.now).toISOString();
  const since = academicYearStart(c.now).toISOString();
  const res = await db.execute(sql`
    select t.id as tutor_id,
           (select count(*)::int from visits v where v.tutor_id = t.id and v.deleted_at is null and v.visited_at >= ${month}::timestamptz) as month,
           (select count(distinct ts.student_id)::int from tutor_students ts join students s on s.id = ts.student_id and s.hemis_active
             where ts.tutor_id = t.id and ts.valid_to is null
               and exists (select 1 from visits v where v.student_id = ts.student_id and v.deleted_at is null and v.visited_at >= ${since}::timestamptz)) as visited
      from tutors t where t.id in (${inList(c.ids)})`);
  const byTutor = new Map<string, Record<string, LiveCell>>();
  for (const r of rowsOf(res)) {
    const id = String(r.tutor_id);
    const a = c.assigned.get(id) ?? 0;
    const visited = num(r.visited);
    const month = num(r.month);
    byTutor.set(id, {
      // Oylik tashriflar soni — biriktirishdan qat'i nazar real (tyutor ERP'da yozgan)
      "visits.month": cell(month),
      "visits.per_student": a ? cell(Math.round((month / a) * 100) / 100, month, a) : none("no_tutor_links"),
      "visits.coverage_pct": a ? cell(pct(visited, a), visited, a) : none("no_tutor_links"),
      "visits.not_visited": a ? cell(a - visited) : none("no_tutor_links"),
    });
  }
  return { byTutor, columnReasons: {}, asOf: c.now.toISOString() };
}

function allReason(ids: readonly string[], keys: readonly string[], reason: ReasonCode): LiveResult {
  return { byTutor: new Map(ids.map((id) => [id, Object.fromEntries(keys.map((k) => [k, none(reason)]))])), columnReasons: Object.fromEntries(keys.map((k) => [k, reason])), asOf: null };
}

/** Tab metrikalarini jonli hisoblaydi. `ids` — scope ichidagi tyutorlar. */
export async function liveMonitoring(tab: string, ids: readonly string[], keys: readonly string[], now = new Date()): Promise<LiveResult> {
  if (!ids.length) return { byTutor: new Map(), columnReasons: {}, asOf: null };
  const c: Ctx = { ids: [...ids], assigned: await assignedCounts(ids), now };
  switch (tab) {
    case "students":
      return studentsTab(c, keys);
    case "logins":
      return loginsTab(c);
    case "academic":
      return academicTab(c, keys);
    case "status":
      return statusTab(c, keys);
    case "social":
      return socialTab(c, keys);
    case "contract":
      return contractTab(c, keys);
    case "visits":
      return visitsTab(c);
    case "tasks": {
      const r = tutorApiReason(await tutorApiCoverage());
      // tutor_tasks jadvali (T3) hali yo'q — token bo'lsa ham vazifalar sinxronlanmagan
      return allReason(ids, keys, r ?? "not_synced");
    }
    case "attendance": {
      const [a, d] = await Promise.all([tableHasRows("student_absence"), tableHasRows("attendance_group_daily")]);
      return allReason(ids, keys, a || d ? "not_computed" : "not_synced");
    }
    default:
      return allReason(ids, keys, "not_synced");
  }
}

/** Universitet/scope jami: sanoqlar yig'indisi; ulush/o'rtacha — Σsurat / Σmaxraj; `days` — jami yo'q. */
export function liveTotals(rows: Record<string, LiveCell>[], keys: readonly string[], units: Record<string, string | null>): Record<string, LiveCell> {
  const out: Record<string, LiveCell> = {};
  for (const k of keys) {
    const cells = rows.map((r) => r[k]).filter((x): x is LiveCell => !!x && x.value !== null);
    const unit = units[k];
    if (!cells.length || unit === "days") {
      out[k] = { value: null, numerator: null, denominator: null };
      continue;
    }
    if (unit === "pct" || unit === "gpa" || unit === "ratio") {
      const nu = cells.reduce((a, c) => a + (c.numerator ?? 0), 0);
      const de = cells.reduce((a, c) => a + (c.denominator ?? 0), 0);
      const v = de > 0 ? (unit === "pct" ? Math.round((nu / de) * 1000) / 10 : Math.round((nu / de) * 100) / 100) : null;
      out[k] = { value: v, numerator: nu, denominator: de };
    } else {
      out[k] = { value: cells.reduce((a, c) => a + (c.value ?? 0), 0), numerator: null, denominator: null };
    }
  }
  return out;
}
