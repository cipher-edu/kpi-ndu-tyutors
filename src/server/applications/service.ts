/**
 * Arizalar monitoringi (P6, ARCH §9.2 `GET /applications?view=by-tutor|all`): FAQAT lokal `social_applications`
 * (HEMIS `/v1/tutor/social-activity/applications`, tyutor JWT orqali tungi yuklash). So'rov ichida HEMIS chaqirilmaydi.
 * Qamrov halolligi: ma'lumot faqat HEMIS tokeni bor tyutorlar bo'yicha bo'lishi mumkin — tokensiz tyutor kataklari `null` (soxta 0 emas).
 * Tasdiqlash/rad etish — HEMIS'da (v1, spec P6 §2); ERP faqat monitoring.
 */
import "server-only";
import { and, asc, eq, isNotNull, sql, type SQL } from "drizzle-orm";
import { db } from "../../db/client";
import { hemisTutorTokens } from "../../db/schema/auth";
import { departments, groups } from "../../db/schema/org";
import { employees, tutors } from "../../db/schema/people";
import { students } from "../../db/schema/students";
import { socialApplications } from "../../db/schema/visits";
import { NotFoundError, ValidationError } from "../http/errors";
import { assertUuid, type Actor } from "../http/service";
import { zId } from "../http/validation";
import { requirePermission, scopeWhere } from "../rbac";

export const APP_STATUSES = ["draft", "submitted", "in_review", "approved", "rejected", "other"] as const;
export type AppStatus = (typeof APP_STATUSES)[number];
export const PENDING_STATUSES: readonly AppStatus[] = ["submitted", "in_review"];
export const WAIT_DANGER_DAYS = 7;

/** HEMIS holat matni → ERP holati (HEMIS kodlari hujjatlanmagan: kalit so'zlar bo'yicha, noma'lum → `other`). */
export function normalizeStatus(raw: string | null | undefined): AppStatus {
  const s = (raw ?? "").trim().toLowerCase();
  if (!s) return "other";
  if (/(approv|accept|confirm|tasdiq|success|done|complete)/.test(s)) return "approved";
  if (/(reject|declin|cancel|rad|fail|denied)/.test(s)) return "rejected";
  if (/(draft|qoralama|created)/.test(s)) return "draft";
  if (/(review|process|check|baholan|evaluat|progress)/.test(s)) return "in_review";
  if (/(submit|sent|new|pending|wait|yuboril|kutil)/.test(s)) return "submitted";
  return "other";
}

/** SQL tomonida bir xil normallashtirish (filtrlar va sanoqlar uchun). */
const statusSql = sql<AppStatus>`(case
  when lower(${socialApplications.status}) ~ '(approv|accept|confirm|tasdiq|success|done|complete)' then 'approved'
  when lower(${socialApplications.status}) ~ '(reject|declin|cancel|rad|fail|denied)' then 'rejected'
  when lower(${socialApplications.status}) ~ '(draft|qoralama|created)' then 'draft'
  when lower(${socialApplications.status}) ~ '(review|process|check|baholan|evaluat|progress)' then 'in_review'
  when lower(${socialApplications.status}) ~ '(submit|sent|new|pending|wait|yuboril|kutil)' then 'submitted'
  else 'other' end)`;

const waitDaysSql = sql<number | null>`(case when ${socialApplications.submittedAt} is null then null
  else floor(extract(epoch from (coalesce(${socialApplications.evaluatedAt}, now()) - ${socialApplications.submittedAt})) / 86400)::int end)`;

// Diqqat: bitta jadvalli select'da drizzle ustunni jadvalsiz ("id") chiqaradi — ichki so'rovda noto'g'ri bog'lanadi. Shuning uchun aniq nom.
const T_ID = sql.raw(`"tutors"."id"`);
const hasTokenSql = sql<boolean>`exists (select 1 from hemis_tutor_tokens tk where tk.user_id = "tutors"."user_id")`;

export type AppFilters = { facultyId?: string; tutorId?: string; status?: AppStatus; direction?: string; q?: string; waitGt?: number };

const idOk = (v: string | undefined, k: string) => {
  if (v && !zId.safeParse(v).success) throw new ValidationError("So'rov parametri noto'g'ri", { [k]: "Identifikator noto'g'ri" });
  return v;
};

function appWhere(actor: Actor, f: AppFilters): SQL | undefined {
  const w: (SQL | undefined)[] = [scopeWhere(actor, "applications.read", { facultyId: tutors.facultyId, tutorId: socialApplications.tutorId })];
  if (idOk(f.facultyId, "faculty")) w.push(eq(tutors.facultyId, f.facultyId!));
  if (idOk(f.tutorId, "tutor")) w.push(eq(socialApplications.tutorId, f.tutorId!));
  if (f.status) w.push(sql`${statusSql} = ${f.status}`);
  if (f.direction) w.push(eq(socialApplications.directionCode, f.direction));
  if (f.q) w.push(sql`${students.fullName} ilike ${`%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}`);
  if (f.waitGt != null) w.push(sql`${statusSql} in ('submitted','in_review') and ${waitDaysSql} > ${f.waitGt}`);
  return and(...w);
}

function tutorWhere(actor: Actor, f: AppFilters): SQL | undefined {
  const w: (SQL | undefined)[] = [scopeWhere(actor, "applications.read", { facultyId: tutors.facultyId, tutorId: tutors.id }), eq(tutors.active, true)];
  if (idOk(f.facultyId, "faculty")) w.push(eq(tutors.facultyId, f.facultyId!));
  if (idOk(f.tutorId, "tutor")) w.push(eq(tutors.id, f.tutorId!));
  return and(...w);
}

export type AppSummary = {
  /** Scope'dagi faol tyutorlar va ulardan HEMIS tyutor tokeni borlari. */
  tutors: { total: number; withToken: number };
  /** Bazadagi arizalar (scope) — 0 bo'lsa sahifa "Sinxronlanmagan". */
  synced: number;
  lastSyncedAt: string | null;
  assignedStudents: number | null;
  studentsWithApps: number;
  submitted: number;
  evaluated: number;
  approved: number;
  rejected: number;
  pending: number;
  pendingOver7: number;
  evaluatedPct: number | null;
  byStatus: Record<AppStatus, number>;
  byDirection: { code: string; submitted: number; approved: number }[];
};

export async function applicationsSummary(actor: Actor, f: AppFilters = {}): Promise<AppSummary> {
  requirePermission(actor, "applications.read");
  const base = { ...f, status: undefined, waitGt: undefined, q: undefined };
  const where = appWhere(actor, base);
  const [[tc], statusRows, dirRows, [agg]] = await Promise.all([
    db
      .select({ total: sql<number>`count(*)::int`, withToken: sql<number>`count(*) filter (where ${hasTokenSql})::int`, assigned: sql<number>`coalesce(sum(case when ${hasTokenSql} then (select count(*) from tutor_students ts where ts.tutor_id = ${T_ID} and ts.valid_to is null) else 0 end), 0)::int` })
      .from(tutors)
      .where(tutorWhere(actor, base)),
    db
      .select({ status: statusSql, n: sql<number>`count(*)::int` })
      .from(socialApplications)
      .leftJoin(tutors, eq(tutors.id, socialApplications.tutorId))
      .leftJoin(students, eq(students.id, socialApplications.studentId))
      .where(where)
      .groupBy(statusSql),
    db
      .select({
        code: sql<string>`coalesce(${socialApplications.directionCode}, '—')`,
        submitted: sql<number>`count(*) filter (where ${statusSql} <> 'draft')::int`,
        approved: sql<number>`count(*) filter (where ${statusSql} = 'approved')::int`,
      })
      .from(socialApplications)
      .leftJoin(tutors, eq(tutors.id, socialApplications.tutorId))
      .leftJoin(students, eq(students.id, socialApplications.studentId))
      .where(where)
      .groupBy(sql`1`)
      .orderBy(sql`2 desc`, sql`1`),
    db
      .select({
        students: sql<number>`count(distinct ${socialApplications.studentId}) filter (where ${statusSql} <> 'draft')::int`,
        over7: sql<number>`count(*) filter (where ${statusSql} in ('submitted','in_review') and ${waitDaysSql} > ${WAIT_DANGER_DAYS})::int`,
        last: sql<string | null>`max(${socialApplications.syncedAt})`,
      })
      .from(socialApplications)
      .leftJoin(tutors, eq(tutors.id, socialApplications.tutorId))
      .leftJoin(students, eq(students.id, socialApplications.studentId))
      .where(where),
  ]);
  const byStatus = Object.fromEntries(APP_STATUSES.map((s) => [s, 0])) as Record<AppStatus, number>;
  for (const r of statusRows) byStatus[r.status] = Number(r.n);
  const synced = Object.values(byStatus).reduce((a, b) => a + b, 0);
  const submitted = synced - byStatus.draft;
  const evaluated = byStatus.approved + byStatus.rejected;
  return {
    tutors: { total: Number(tc?.total ?? 0), withToken: Number(tc?.withToken ?? 0) },
    synced,
    lastSyncedAt: agg?.last ? new Date(agg.last).toISOString() : null,
    assignedStudents: Number(tc?.withToken ?? 0) > 0 ? Number(tc?.assigned ?? 0) : null,
    studentsWithApps: Number(agg?.students ?? 0),
    submitted,
    evaluated,
    approved: byStatus.approved,
    rejected: byStatus.rejected,
    pending: byStatus.submitted + byStatus.in_review,
    pendingOver7: Number(agg?.over7 ?? 0),
    evaluatedPct: submitted > 0 ? Math.round((evaluated / submitted) * 1000) / 10 : null,
    byStatus,
    byDirection: dirRows.map((r) => ({ code: r.code, submitted: Number(r.submitted), approved: Number(r.approved) })),
  };
}

export type AppsByTutorRow = {
  tutorId: string;
  fullName: string;
  facultyName: string | null;
  hasToken: boolean;
  students: number;
  /** Token yo'q va ariza yo'q → null (ma'lumot manbasi yo'q, 0 emas). */
  submitted: number | null;
  evaluated: number | null;
  approved: number | null;
  rejected: number | null;
  pending: number | null;
  pendingOver7: number | null;
  evaluatedPct: number | null;
  medianWaitDays: number | null;
  lastSyncedAt: string | null;
};

export const APPS_BY_TUTOR_SORT = ["fullName", "students", "submitted", "evaluated", "approved", "rejected", "pending", "evaluatedPct", "medianWaitDays"] as const;

export async function applicationsByTutor(actor: Actor, f: AppFilters, sort: { field: (typeof APPS_BY_TUTOR_SORT)[number]; dir: "asc" | "desc" } = { field: "fullName", dir: "asc" }, onlyWithData = false): Promise<AppsByTutorRow[]> {
  requirePermission(actor, "applications.read");
  const sa = sql`social_applications sa`;
  const st = sql.raw(`(case
    when lower(sa.status) ~ '(approv|accept|confirm|tasdiq|success|done|complete)' then 'approved'
    when lower(sa.status) ~ '(reject|declin|cancel|rad|fail|denied)' then 'rejected'
    when lower(sa.status) ~ '(draft|qoralama|created)' then 'draft'
    when lower(sa.status) ~ '(review|process|check|baholan|evaluat|progress)' then 'in_review'
    when lower(sa.status) ~ '(submit|sent|new|pending|wait|yuboril|kutil)' then 'submitted'
    else 'other' end)`);
  const wait = sql.raw(`floor(extract(epoch from (coalesce(sa.evaluated_at, now()) - sa.submitted_at)) / 86400)`);
  const rows = await db
    .select({
      tutorId: tutors.id,
      fullName: employees.fullName,
      facultyName: sql<string | null>`${departments.name}->>'uz'`,
      hasToken: hasTokenSql,
      students: sql<number>`(select count(*)::int from tutor_students ts where ts.tutor_id = ${tutors.id} and ts.valid_to is null)`,
      total: sql<number>`(select count(*)::int from ${sa} where sa.tutor_id = ${tutors.id})`,
      submitted: sql<number>`(select count(*)::int from ${sa} where sa.tutor_id = ${tutors.id} and ${st} <> 'draft')`,
      approved: sql<number>`(select count(*)::int from ${sa} where sa.tutor_id = ${tutors.id} and ${st} = 'approved')`,
      rejected: sql<number>`(select count(*)::int from ${sa} where sa.tutor_id = ${tutors.id} and ${st} = 'rejected')`,
      pending: sql<number>`(select count(*)::int from ${sa} where sa.tutor_id = ${tutors.id} and ${st} in ('submitted','in_review'))`,
      over7: sql<number>`(select count(*)::int from ${sa} where sa.tutor_id = ${tutors.id} and ${st} in ('submitted','in_review') and sa.submitted_at is not null and ${wait} > ${WAIT_DANGER_DAYS})`,
      median: sql<number | null>`(select percentile_cont(0.5) within group (order by ${wait}) from ${sa} where sa.tutor_id = ${tutors.id} and sa.submitted_at is not null and ${st} <> 'draft')`,
      last: sql<string | null>`(select max(sa.synced_at) from ${sa} where sa.tutor_id = ${tutors.id})`,
    })
    .from(tutors)
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .leftJoin(departments, eq(departments.id, tutors.facultyId))
    .where(and(tutorWhere(actor, f), f.q ? sql`${employees.fullName} ilike ${`%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}` : undefined));
  const out: AppsByTutorRow[] = rows.map((r) => {
    const has = Boolean(r.hasToken) || Number(r.total) > 0;
    const sub = Number(r.submitted);
    const ev = Number(r.approved) + Number(r.rejected);
    return {
      tutorId: r.tutorId,
      fullName: r.fullName,
      facultyName: r.facultyName,
      hasToken: Boolean(r.hasToken),
      students: Number(r.students),
      submitted: has ? sub : null,
      evaluated: has ? ev : null,
      approved: has ? Number(r.approved) : null,
      rejected: has ? Number(r.rejected) : null,
      pending: has ? Number(r.pending) : null,
      pendingOver7: has ? Number(r.over7) : null,
      evaluatedPct: has && sub > 0 ? Math.round((ev / sub) * 1000) / 10 : null,
      medianWaitDays: r.median == null ? null : Math.round(Number(r.median) * 10) / 10,
      lastSyncedAt: r.last ? new Date(r.last).toISOString() : null,
    };
  });
  const list = onlyWithData ? out.filter((r) => r.submitted != null) : out;
  list.sort((a, b) => {
    const av = a[sort.field];
    const bv = b[sort.field];
    if (av !== bv) {
      if (av === null) return 1;
      if (bv === null) return -1;
      const c = typeof av === "string" ? av.localeCompare(String(bv), "uz") : Number(av) - Number(bv);
      if (c !== 0) return sort.dir === "desc" ? -c : c;
    }
    return a.fullName.localeCompare(b.fullName, "uz") || a.tutorId.localeCompare(b.tutorId);
  });
  return list;
}

export type ApplicationDto = {
  id: string;
  hemisId: number;
  studentId: string | null;
  studentName: string | null;
  groupName: string | null;
  tutorId: string | null;
  tutorName: string | null;
  facultyName: string | null;
  directionCode: string | null;
  status: AppStatus;
  statusRaw: string;
  submittedAt: string | null;
  evaluatedAt: string | null;
  score: number | null;
  waitDays: number | null;
  syncedAt: string | null;
};

const appCols = {
  id: socialApplications.id,
  hemisId: socialApplications.hemisId,
  studentId: socialApplications.studentId,
  studentName: students.fullName,
  groupName: groups.name,
  tutorId: socialApplications.tutorId,
  tutorName: employees.fullName,
  facultyName: sql<string | null>`${departments.name}->>'uz'`,
  directionCode: socialApplications.directionCode,
  statusRaw: socialApplications.status,
  submittedAt: socialApplications.submittedAt,
  evaluatedAt: socialApplications.evaluatedAt,
  score: socialApplications.score,
  waitDays: waitDaysSql,
  syncedAt: socialApplications.syncedAt,
};

function appBase() {
  return db
    .select(appCols)
    .from(socialApplications)
    .leftJoin(students, eq(students.id, socialApplications.studentId))
    .leftJoin(groups, eq(groups.id, students.groupId))
    .leftJoin(tutors, eq(tutors.id, socialApplications.tutorId))
    .leftJoin(employees, eq(employees.id, tutors.employeeId))
    .leftJoin(departments, eq(departments.id, tutors.facultyId));
}

type AppRow = Awaited<ReturnType<ReturnType<typeof appBase>["where"]>>[number];
const isoOf = (v: Date | string | null) => (v == null ? null : new Date(v).toISOString());

function toAppDto(r: AppRow): ApplicationDto {
  return {
    id: r.id,
    hemisId: r.hemisId,
    studentId: r.studentId,
    studentName: r.studentName,
    groupName: r.groupName,
    tutorId: r.tutorId,
    tutorName: r.tutorName,
    facultyName: r.facultyName,
    directionCode: r.directionCode,
    status: normalizeStatus(r.statusRaw),
    statusRaw: r.statusRaw,
    submittedAt: isoOf(r.submittedAt),
    evaluatedAt: isoOf(r.evaluatedAt),
    score: r.score == null ? null : Number(r.score),
    waitDays: r.waitDays == null ? null : Number(r.waitDays),
    syncedAt: isoOf(r.syncedAt),
  };
}

export const APPS_SORT = ["submittedAt", "studentName", "waitDays", "score", "status"] as const;

export async function listApplications(actor: Actor, f: AppFilters, page: { page: number; size: number }, sort: { field: (typeof APPS_SORT)[number]; dir: "asc" | "desc" } = { field: "submittedAt", dir: "desc" }) {
  requirePermission(actor, "applications.read");
  const where = appWhere(actor, f);
  const col: Record<(typeof APPS_SORT)[number], SQL> = {
    submittedAt: sql`${socialApplications.submittedAt}`,
    studentName: sql`${students.fullName}`,
    waitDays: waitDaysSql,
    score: sql`${socialApplications.score}`,
    status: statusSql,
  };
  const o = sort.dir === "desc" ? sql`${col[sort.field]} desc nulls last` : sql`${col[sort.field]} asc nulls last`;
  const [rows, [{ total }]] = await Promise.all([
    appBase()
      .where(where)
      .orderBy(o, asc(socialApplications.id))
      .limit(page.size)
      .offset((page.page - 1) * page.size),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(socialApplications)
      .leftJoin(students, eq(students.id, socialApplications.studentId))
      .leftJoin(tutors, eq(tutors.id, socialApplications.tutorId))
      .where(where),
  ]);
  return { items: rows.map(toAppDto), total: Number(total) };
}

/** Bitta ariza (drawer `?app=<id>`). Scope tashqarisi → 404. */
export async function getApplication(actor: Actor, id: string): Promise<ApplicationDto> {
  requirePermission(actor, "applications.read");
  const aid = assertUuid(id);
  const [row] = await appBase()
    .where(and(eq(socialApplications.id, aid), scopeWhere(actor, "applications.read", { facultyId: tutors.facultyId, tutorId: socialApplications.tutorId })))
    .limit(1);
  if (!row) throw new NotFoundError();
  return toAppDto(row);
}

/** Tyutor rejimi: o'z HEMIS tokeni bormi (yo'q → "HEMIS login/parol bilan bir marta kiring"). */
export async function tutorHasToken(actor: Actor): Promise<boolean> {
  if (!actor.tutorId) return false;
  const [r] = await db
    .select({ ok: sql<boolean>`true` })
    .from(tutors)
    .innerJoin(hemisTutorTokens, eq(hemisTutorTokens.userId, tutors.userId))
    .where(and(eq(tutors.id, actor.tutorId), isNotNull(tutors.userId)))
    .limit(1);
  return Boolean(r?.ok);
}

/** Yo'nalish filtri variantlari (bazadagi mavjud kodlar). */
export async function directionOptions(actor: Actor): Promise<string[]> {
  requirePermission(actor, "applications.read");
  const rows = await db
    .selectDistinct({ code: socialApplications.directionCode })
    .from(socialApplications)
    .leftJoin(tutors, eq(tutors.id, socialApplications.tutorId))
    .where(and(isNotNull(socialApplications.directionCode), scopeWhere(actor, "applications.read", { facultyId: tutors.facultyId, tutorId: socialApplications.tutorId })))
    .orderBy(asc(socialApplications.directionCode));
  return rows.map((r) => r.code!).filter(Boolean);
}
