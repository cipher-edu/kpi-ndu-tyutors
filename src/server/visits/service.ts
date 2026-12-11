/**
 * B3 · Tashriflar (§9.2): ro'yxat (`all` / `by-tutor`), tashrif etilmaganlar, yaratish (faqat tyutor, o'z talabasiga),
 * tahrir/o'chirish (faqat muallif, 24 soat ichida, `editable`, `source=erp`, `version` bilan).
 * Asosiy manba — ERP; HEMIS'ga push — Sprint 3 (`visits:push`, flag `visits.push_to_hemis`). So'rov ichida HEMIS chaqirilmaydi.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, inArray, isNull, lte, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { classifiers, departments, groups } from "../../db/schema/org";
import { appSettings } from "../../db/schema/settings";
import { employees, tutors } from "../../db/schema/people";
import { students } from "../../db/schema/students";
import { VISIT_KINDS, VISIT_REVIEW_STATUSES, visitNormCategories, visits, type VisitLivingCheck, type VisitNormMatch, type VisitReviewStatus } from "../../db/schema/visits";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../http/errors";
import { assertVersion } from "../http/lock";
import { offsetOf, parseSort, type ListQuery, type ListQueryOptions } from "../http/query";
import { academicYearStart, assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { zDate, zDateTime, zId } from "../http/validation";
import { getTutor, tutorScopeWhere } from "../org";
import { hasPermission, resolveScope, requirePermission } from "../rbac";
import { checkVisitGeo } from "./geo";
import { checkOfflineRecordedAt } from "./offline";
import { open as openSealed } from "../security/secret-box";
import { autoReviewVisits, lockedPeriodOf } from "./review";
import { visitDeleteBlock } from "../trash/rules";

import { VISIT_EDIT_WINDOW_MS } from "./constants";
export { VISIT_EDIT_WINDOW_MS };
const MAX_BACKDATE_MS = 30 * 24 * 3600_000;
const FUTURE_SKEW_MS = 5 * 60_000;

export const VISIT_LIST_OPTIONS: ListQueryOptions = {
  sortable: ["visitedAt", "studentName", "tutorName"],
  filterable: ["tutorId", "studentId", "kind", "source", "facultyId", "reviewStatus", "categoryId", "householdId"],
  defaultSort: "-visitedAt",
  allowCsv: true,
};

export const VISITS_BY_TUTOR_OPTIONS: ListQueryOptions = {
  sortable: ["fullName", "students", "visits", "visitedStudents", "notVisited", "coveragePct"],
  filterable: ["facultyId"],
  defaultSort: "fullName",
  allowCsv: true,
};

/** Davr oynasi: `from`/`to` (YYYY-MM-DD, Toshkent); standart — o'quv yili boshidan hozirgacha. */
export function parseWindow(sp: URLSearchParams, now = new Date()): { from: Date; to: Date } {
  const f = sp.get("from");
  const t = sp.get("to");
  const chk = (v: string, k: string) => {
    if (!zDate.safeParse(v).success) throw new ValidationError("So'rov parametri noto'g'ri", { [k]: "Sana formati: YYYY-MM-DD" });
  };
  if (f) chk(f, "from");
  if (t) chk(t, "to");
  const from = f ? new Date(`${f}T00:00:00+05:00`) : academicYearStart(now);
  const to = t ? new Date(`${t}T23:59:59.999+05:00`) : now;
  if (from > to) throw new ValidationError("So'rov parametri noto'g'ri", { from: "Boshlanish tugashdan keyin" });
  return { from, to };
}

/** Tashrif scope'i: fakultet → talaba fakulteti; self → o'z tashriflari. */
export function visitScopeWhere(actor: Actor): SQL | undefined {
  const s = resolveScope(actor, "visits.read");
  if (s.kind === "all") return undefined;
  if (s.kind === "none") return sql`false`;
  const parts: SQL[] = [];
  if (s.facultyIds.length) parts.push(inArray(students.facultyId, s.facultyIds));
  if (s.self && actor.tutorId) parts.push(eq(visits.tutorId, actor.tutorId));
  if (!parts.length) return sql`false`;
  return parts.length === 1 ? parts[0] : sql`(${sql.join(parts, sql` or `)})`;
}

const cols = {
  id: visits.id,
  tutorId: visits.tutorId,
  tutorName: employees.fullName,
  studentId: visits.studentId,
  studentName: students.fullName,
  facultyId: students.facultyId,
  visitedAt: visits.visitedAt,
  kind: visits.kind,
  geoLat: visits.geoLat,
  geoLng: visits.geoLng,
  geoAccuracyM: visits.geoAccuracyM,
  geoTakenAt: visits.geoTakenAt,
  geoFlags: visits.geoFlags,
  photoRequired: visits.photoRequired,
  note: visits.note,
  result: visits.result,
  source: visits.source,
  hemisPushStatus: visits.hemisPushStatus,
  editable: visits.editable,
  version: visits.version,
  createdAt: visits.createdAt,
  livingCheck: visits.livingCheck,
  reviewStatus: visits.reviewStatus,
  reviewNote: visits.reviewNote,
  reviewedAt: visits.reviewedAt,
  reviewedBy: visits.reviewedBy,
  reviewerName: sql<string | null>`(select u.name from users u where u.id = ${visits.reviewedBy})`,
  autoApproved: visits.autoApproved,
  reviewFlags: visits.reviewFlags,
  householdId: visits.householdId,
  offlineRecordedAt: visits.offlineRecordedAt,
  householdSize: sql<number>`(case when ${visits.householdId} is null then 1 else (select count(*)::int from visits h where h.household_id = ${visits.householdId} and h.deleted_at is null) end)`,
  // D-125: ERP yashash nuqtasi (tyutor GPS'i) HEMIS koordinatasidan ustun.
  studentGeoLat: sql<number | null>`coalesce((select sl.geo_lat from student_living sl where sl.student_id = ${students.id}), ${students.geoLat})`,
  studentGeoLng: sql<number | null>`coalesce((select sl.geo_lng from student_living sl where sl.student_id = ${students.id}), ${students.geoLng})`,
  photoCount: sql<number>`(select count(*)::int from visit_files vf join files f on f.id = vf.file_id and f.deleted_at is null where vf.visit_id = ${visits.id} and vf.kind = 'photo')`,
  actCount: sql<number>`(select count(*)::int from visit_files vf join files f on f.id = vf.file_id and f.deleted_at is null where vf.visit_id = ${visits.id} and vf.kind = 'act')`,
};

export type VisitDto = {
  id: string;
  tutorId: string;
  tutorName: string;
  studentId: string;
  studentName: string;
  facultyId: string | null;
  visitedAt: string;
  kind: string;
  /** `takenAt` — GPS fix vaqti (D-118; eski yozuvlarda null). */
  geo: { lat: number; lng: number; accuracyM: number | null; takenAt: string | null } | null;
  /** D-118: soxta GPS ehtimoli signallari ("shubhali", rad emas) — `geo.ts`. */
  geoFlags: string[];
  /**
   * D-118 `visits.photo_required`: `pending` — foto kutilmoqda (24 soat ichida), `missing` — 24 soat o'tdi, foto yo'q,
   * `ok` — foto bor; talab qilinmagan → null.
   */
  photoStatus: "ok" | "pending" | "missing" | null;
  note: string | null;
  result: string | null;
  source: string;
  hemisPushStatus: string | null;
  /** Hozir tahrirlash mumkinmi (muallif uchun): editable + erp + 24 soat. */
  canEdit: boolean;
  /** D-128: o'chirish (savatga) mumkinmi — `canEdit` + qaror qilinmagan (tasdiqlangan/rad etilgan tashrif o'chirilmaydi). */
  canDelete: boolean;
  version: number;
  createdAt: string;
  /** D-94: yashash joyi tekshiruvi (kodlar; nomlar — `getVisit`). */
  livingCheck: VisitLivingCheck | null;
  photoCount: number;
  actCount: number;
  /**
   * Tashrif nuqtasidan talabaning HEMIS manzil nuqtasigacha (2 xonaga yaxlitlangan, D-63) masofa, km (1 xona); biror nuqta yo'q → null.
   * `far` — `app_settings.visits.far_km` (standart 3) dan uzoq.
   */
  distanceKm: number | null;
  far: boolean;
  /** D-120: tasdiqlash. `flags` — avto-qabul qilinmaslik sabablari; `auto` — shartlar bo'yicha qabul qilingan. */
  review: { status: VisitReviewStatus; note: string | null; at: string | null; byName: string | null; auto: boolean; flags: string[]; human: boolean };
  /** D-120: xonadon tashrifi (bir joyga, bir nechta talaba) — umumiy id va qatorlar soni (yolg'iz → 1). */
  householdId: string | null;
  householdSize: number;
  /** D-126: internetsiz yozilgan (qurilmada saqlangan moment) — avto-qabul qilinmaydi. Onlayn → null. */
  offlineRecordedAt: string | null;
};

type Row = { [K in keyof typeof cols]: unknown };

/** D-94: "uzoq" chegarasi (`app_settings.visits.far_km`, standart 3 km). */
export const VISIT_FAR_KM_DEFAULT = 3;
let farCache: { v: number; at: number } | null = null;
export async function visitFarKm(): Promise<number> {
  if (farCache && Date.now() - farCache.at < 60_000) return farCache.v;
  let v = VISIT_FAR_KM_DEFAULT;
  try {
    const [r] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "visits.far_km")).limit(1);
    const raw = typeof r?.value === "number" ? r.value : Number((r?.value as { km?: unknown } | undefined)?.km);
    if (Number.isFinite(raw) && raw > 0 && raw <= 100) v = raw;
  } catch {
    /* jadval yo'q — standart */
  }
  farCache = { v, at: Date.now() };
  return v;
}

/** D-118: `app_settings.visits.photo_required` (yo'q → standart **true**; `false` yoki `{enabled:false}` → o'chiq). 60 s kesh. */
let photoReqCache: { v: boolean; at: number } | null = null;
export async function visitPhotoRequired(): Promise<boolean> {
  if (photoReqCache && Date.now() - photoReqCache.at < 60_000) return photoReqCache.v;
  let v = true;
  try {
    const [r] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "visits.photo_required")).limit(1);
    const raw = r?.value as { enabled?: unknown } | boolean | undefined;
    if (raw === false || (typeof raw === "object" && raw !== null && raw.enabled === false)) v = false;
  } catch {
    /* jadval yo'q — standart */
  }
  photoReqCache = { v, at: Date.now() };
  return v;
}
export function clearVisitSettingsCache(): void {
  photoReqCache = null;
  farCache = null;
}

/** Ro'yxat/API javobi: talaba manzil nuqtasi (faqat tafsilot xaritasi uchun) chiqarilmaydi. */
function pub<T extends { studentGeo?: unknown }>(d: T): Omit<T, "studentGeo"> {
  const { studentGeo: _sg, ...rest } = d;
  void _sg;
  return rest;
}

/** Haversine, km. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function toDto(r: Row, actor: Actor, now = new Date(), farKm = VISIT_FAR_KM_DEFAULT): VisitDto & { studentGeo: { lat: number; lng: number } | null } {
  const created = r.createdAt as Date;
  const vg = r.geoLat !== null && r.geoLng !== null ? { lat: Number(r.geoLat), lng: Number(r.geoLng) } : null;
  const sg = r.studentGeoLat != null && r.studentGeoLng != null ? { lat: Number(r.studentGeoLat), lng: Number(r.studentGeoLng) } : null;
  const dist = vg && sg ? Math.round(distanceKm(vg, sg) * 10) / 10 : null;
  return {
    id: r.id as string,
    tutorId: r.tutorId as string,
    tutorName: r.tutorName as string,
    studentId: r.studentId as string,
    studentName: r.studentName as string,
    facultyId: (r.facultyId as string | null) ?? null,
    visitedAt: (r.visitedAt as Date).toISOString(),
    kind: r.kind as string,
    geo:
      r.geoLat !== null && r.geoLng !== null
        ? { lat: Number(r.geoLat), lng: Number(r.geoLng), accuracyM: (r.geoAccuracyM as number | null) ?? null, takenAt: r.geoTakenAt ? (r.geoTakenAt as Date).toISOString() : null }
        : null,
    geoFlags: Array.isArray(r.geoFlags) ? (r.geoFlags as string[]) : [],
    photoStatus: r.photoRequired !== true ? null : Number(r.photoCount ?? 0) > 0 ? "ok" : now.getTime() - created.getTime() <= VISIT_EDIT_WINDOW_MS ? "pending" : "missing",
    note: (r.note as string | null) ?? null,
    result: (r.result as string | null) ?? null,
    source: r.source as string,
    hemisPushStatus: (r.hemisPushStatus as string | null) ?? null,
    canEdit: r.editable === true && r.source === "erp" && actor.tutorId === r.tutorId && now.getTime() - created.getTime() <= VISIT_EDIT_WINDOW_MS,
    canDelete:
      r.editable === true && r.source === "erp" && actor.tutorId === r.tutorId && now.getTime() - created.getTime() <= VISIT_EDIT_WINDOW_MS && !visitDeleteBlock(r.reviewStatus as string),
    version: r.version as number,
    createdAt: created.toISOString(),
    livingCheck: (r.livingCheck as VisitLivingCheck | null) ?? null,
    photoCount: Number(r.photoCount ?? 0),
    actCount: Number(r.actCount ?? 0),
    distanceKm: dist,
    far: dist !== null && dist > farKm,
    review: {
      status: (r.reviewStatus as VisitReviewStatus) ?? "pending",
      note: (r.reviewNote as string | null) ?? null,
      at: r.reviewedAt ? (r.reviewedAt as Date).toISOString() : null,
      byName: (r.reviewerName as string | null) ?? null,
      auto: r.autoApproved === true,
      flags: Array.isArray(r.reviewFlags) ? (r.reviewFlags as string[]) : [],
      human: !!r.reviewedBy,
    },
    householdId: (r.householdId as string | null) ?? null,
    householdSize: Number(r.householdSize ?? 1),
    offlineRecordedAt: r.offlineRecordedAt ? (r.offlineRecordedAt as Date).toISOString() : null,
    studentGeo: sg,
  };
}

function base() {
  return db
    .select(cols)
    .from(visits)
    .innerJoin(students, eq(students.id, visits.studentId))
    .innerJoin(tutors, eq(tutors.id, visits.tutorId))
    .innerJoin(employees, eq(employees.id, tutors.employeeId));
}

const SORT: Record<string, SQL> = { visitedAt: sql`${visits.visitedAt}`, studentName: sql`${students.fullName}`, tutorName: sql`${employees.fullName}` };

const ids = (v: string[] | undefined, k: string) => {
  if (v?.some((x) => !zId.safeParse(x).success)) throw new ValidationError("So'rov parametri noto'g'ri", { [`filter.${k}`]: "Identifikator noto'g'ri" });
  return v;
};

export async function listVisits(actor: Actor, q: ListQuery, window: { from: Date; to: Date }) {
  requirePermission(actor, "visits.read");
  const w: (SQL | undefined)[] = [isNull(visits.deletedAt), visitScopeWhere(actor), gte(visits.visitedAt, window.from), lte(visits.visitedAt, window.to)];
  const t = ids(q.filter.tutorId, "tutorId");
  if (t) w.push(inArray(visits.tutorId, t));
  const s = ids(q.filter.studentId, "studentId");
  if (s) w.push(inArray(visits.studentId, s));
  const f = ids(q.filter.facultyId, "facultyId");
  if (f) w.push(inArray(students.facultyId, f));
  if (q.filter.kind) w.push(inArray(visits.kind, q.filter.kind));
  if (q.filter.source) w.push(inArray(visits.source, q.filter.source));
  if (q.filter.reviewStatus) {
    const st = q.filter.reviewStatus.filter((x): x is VisitReviewStatus => (VISIT_REVIEW_STATUSES as readonly string[]).includes(x));
    w.push(st.length ? inArray(visits.reviewStatus, st) : sql`false`);
  }
  const hh = ids(q.filter.householdId, "householdId");
  if (hh) w.push(inArray(visits.householdId, hh));
  const cat = ids(q.filter.categoryId, "categoryId");
  if (cat) w.push(await categoryWhere(cat));
  // D-124: talaba F.I.O. bo'yicha qidiruv (tyutor sahifasi → Tashriflari).
  if (q.q) w.push(sql`${students.fullName} ilike ${`%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}`);
  const where = and(...w);
  const sort = q.sort.length ? q.sort : parseSort(VISIT_LIST_OPTIONS.defaultSort, VISIT_LIST_OPTIONS.sortable);
  const [rows, [{ total }]] = await Promise.all([
    base()
      .where(where)
      .orderBy(...sort.map((x) => (x.dir === "desc" ? sql`${SORT[x.field]} desc` : sql`${SORT[x.field]} asc`)), asc(visits.id))
      .limit(q.size)
      .offset(offsetOf(q)),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(visits)
      .innerJoin(students, eq(students.id, visits.studentId))
      .where(where),
  ]);
  const now = new Date();
  const farKm = await visitFarKm();
  return { items: rows.map((r) => pub(toDto(r as Row, actor, now, farKm))), total: Number(total) };
}

/** D-120: talaba kategoriyasi sharti (HEMIS turar joy turi / hudud — ERP belgisi ustun). `fallback` — boshqa hech biriga tushmagan. */
async function categoryWhere(catIds: string[]): Promise<SQL> {
  const all = await db.select({ id: visitNormCategories.id, match: visitNormCategories.match }).from(visitNormCategories).where(and(isNull(visitNormCategories.deletedAt), eq(visitNormCategories.active, true)));
  const living = sql`coalesce((select z.living_status_code from student_zones z where z.student_id = ${students.id}), ${students.livingStatusCode})`;
  const cond = (m: VisitNormMatch): SQL => {
    const parts: SQL[] = [];
    // D-125: ERP yashash turi (`student_living`) HEMIS'dan ustun.
    if (m.accommodation?.length) parts.push(sql`coalesce((select sl.accommodation_code from student_living sl where sl.student_id = ${students.id}), ${students.accommodationCode}) in (${sql.join(m.accommodation.map((c) => sql`${c}`), sql`, `)})`);
    if (m.livingStatus?.length) parts.push(sql`${living} in (${sql.join(m.livingStatus.map((c) => sql`${c}`), sql`, `)})`);
    return parts.length ? sql`(${sql.join(parts, sql` or `)})` : sql`false`;
  };
  const direct = all.filter((c) => !c.match?.fallback);
  const anyDirect = direct.length ? sql`(${sql.join(direct.map((c) => cond(c.match)), sql` or `)})` : sql`false`;
  const parts = all.filter((c) => catIds.includes(c.id)).map((c) => (c.match?.fallback ? sql`not ${anyDirect}` : cond(c.match)));
  return parts.length ? sql`(${sql.join(parts, sql` or `)})` : sql`false`;
}

export type VisitsByTutorRow = {
  tutorId: string;
  fullName: string;
  facultyId: string | null;
  facultyName: string | null;
  students: number;
  visits: number;
  visitedStudents: number;
  notVisited: number;
  /** 0–100, 1 xona; talaba yo'q → null. */
  coveragePct: number | null;
};

/** "Tyutorlar kesimida" (BRIEF Tashriflar): har tyutor bo'yicha qamrov — faol biriktirilgan talabalar va oynadagi tashriflar. */
export async function visitsByTutor(actor: Actor, q: ListQuery, window: { from: Date; to: Date }) {
  requirePermission(actor, "visits.read");
  const w: (SQL | undefined)[] = [tutorScopeWhere(actor, "visits.read"), eq(tutors.active, true)];
  const f = ids(q.filter.facultyId, "facultyId");
  if (f) w.push(inArray(tutors.facultyId, f));
  if (q.q) w.push(sql`${employees.fullName} ilike ${`%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}`);
  const rows = await db
    .select({
      tutorId: tutors.id,
      fullName: employees.fullName,
      facultyId: tutors.facultyId,
      facultyName: sql<string | null>`${departments.name}->>'uz'`,
      students: sql<number>`(select count(*)::int from tutor_students ts where ts.tutor_id = ${tutors.id} and ts.valid_to is null)`,
      visits: sql<number>`(select count(*)::int from visits v where v.tutor_id = ${tutors.id} and v.deleted_at is null and v.visited_at between ${window.from} and ${window.to})`,
      visitedStudents: sql<number>`(select count(distinct v.student_id)::int from visits v join tutor_students ts on ts.student_id = v.student_id and ts.tutor_id = v.tutor_id and ts.valid_to is null where v.tutor_id = ${tutors.id} and v.deleted_at is null and v.visited_at between ${window.from} and ${window.to})`,
    })
    .from(tutors)
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .leftJoin(departments, eq(departments.id, tutors.facultyId))
    .where(and(...w));
  const all: VisitsByTutorRow[] = rows.map((r) => {
    const st = Number(r.students);
    const vs = Number(r.visitedStudents);
    return {
      tutorId: r.tutorId,
      fullName: r.fullName,
      facultyId: r.facultyId,
      facultyName: r.facultyName,
      students: st,
      visits: Number(r.visits),
      visitedStudents: vs,
      notVisited: Math.max(0, st - vs),
      coveragePct: st > 0 ? Math.round((vs / st) * 1000) / 10 : null,
    };
  });
  const sort = q.sort.length ? q.sort : parseSort(VISITS_BY_TUTOR_OPTIONS.defaultSort, VISITS_BY_TUTOR_OPTIONS.sortable);
  all.sort((a, b) => {
    for (const s of sort) {
      const av = a[s.field as keyof VisitsByTutorRow];
      const bv = b[s.field as keyof VisitsByTutorRow];
      if (av === bv) continue;
      if (av === null) return 1;
      if (bv === null) return -1;
      const c = typeof av === "string" ? av.localeCompare(String(bv), "uz") : Number(av) - Number(bv);
      if (c !== 0) return s.dir === "desc" ? -c : c;
    }
    return a.tutorId.localeCompare(b.tutorId);
  });
  const start = offsetOf(q);
  return { items: all.slice(start, start + q.size), total: all.length };
}

/** Tyutorning oynada tashrif etilmagan faol talabalari. */
export async function notVisitedStudents(actor: Actor, tutorId: string, window: { from: Date; to: Date }) {
  requirePermission(actor, "visits.read");
  const t = await getTutor(actor, tutorId, "visits.read");
  const rows = await db
    .select({
      id: students.id,
      fullName: students.fullName,
      groupId: students.groupId,
      livingStatusCode: students.livingStatusCode,
      lastVisitAt: sql<string | null>`(select max(v.visited_at) from visits v where v.student_id = ${students.id} and v.deleted_at is null)`,
    })
    .from(students)
    .where(
      and(
        sql`exists (select 1 from tutor_students ts where ts.student_id = ${students.id} and ts.tutor_id = ${t.id} and ts.valid_to is null)`,
        sql`not exists (select 1 from visits v where v.student_id = ${students.id} and v.tutor_id = ${t.id} and v.deleted_at is null and v.visited_at between ${window.from} and ${window.to})`,
      ),
    )
    .orderBy(asc(students.fullName));
  return rows.map((r) => ({ ...r, lastVisitAt: r.lastVisitAt ? new Date(r.lastVisitAt).toISOString() : null }));
}

/** D-94: izoh/natija limiti UI = API = 1000. */
export const VISIT_TEXT_MAX = 1000;
const text = z.string().trim().max(VISIT_TEXT_MAX, `Ko'pi bilan ${VISIT_TEXT_MAX} belgi`).nullable().optional();

export type AssignableStudent = { id: string; fullName: string; groupName: string | null; lastVisitAt: string | null };

/** Tashrif kiritish formasi uchun: tyutorga faol biriktirilgan talabalar (nomi, guruhi, shu tyutorning oxirgi tashrifi). */
export async function assignableStudents(actor: Actor): Promise<AssignableStudent[]> {
  requirePermission(actor, "visits.create");
  if (!actor.tutorId) return [];
  const rows = await db
    .select({
      id: students.id,
      fullName: students.fullName,
      groupName: groups.name,
      lastVisitAt: sql<string | Date | null>`(select max(v.visited_at) from visits v where v.student_id = ${students.id} and v.tutor_id = ${actor.tutorId} and v.deleted_at is null)`,
    })
    .from(students)
    .leftJoin(groups, eq(groups.id, students.groupId))
    .where(sql`exists (select 1 from tutor_students ts where ts.student_id = ${students.id} and ts.tutor_id = ${actor.tutorId} and ts.valid_to is null)`)
    .orderBy(asc(students.fullName));
  return rows.map((r) => ({ id: r.id, fullName: r.fullName, groupName: r.groupName ?? null, lastVisitAt: r.lastVisitAt ? new Date(r.lastVisitAt).toISOString() : null }));
}
/** D-120: manzilni solishtirish uchun normallashtirish (kichik harf, tinish belgilarisiz, bitta bo'shliq). */
export function normalizeAddress(a: string | null | undefined): string | null {
  if (!a) return null;
  const t = a
    .toLocaleLowerCase("uz")
    .replace(/[‘’ʻʼ`']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return t.length >= 6 ? t : null;
}

/**
 * D-120: xonadon takliflari — tyutorning faol talabalari orasida bir xil manzil (HEMIS, shifrlangan — faqat serverda ochiladi,
 * klientga manzil YUBORILMAYDI) yoki koordinatasi ≤ 50 m bo'lganlar. Natija: talaba id → boshqa talabalar id.
 */
export async function householdSuggestions(actor: Actor): Promise<Record<string, string[]>> {
  requirePermission(actor, "visits.create");
  if (!actor.tutorId) return {};
  const rows = await db
    .select({ id: students.id, addr: students.currentAddressEnc, lat: students.geoLat, lng: students.geoLng })
    .from(students)
    .where(sql`exists (select 1 from tutor_students ts where ts.student_id = ${students.id} and ts.tutor_id = ${actor.tutorId} and ts.valid_to is null)`);
  const byAddr = new Map<string, string[]>();
  const pts: { id: string; lat: number; lng: number }[] = [];
  for (const r of rows) {
    let plain: string | null = null;
    try {
      plain = r.addr ? openSealed(r.addr, "students.current_address_enc") : null;
    } catch {
      plain = null;
    }
    const k = normalizeAddress(plain);
    if (k) byAddr.set(k, [...(byAddr.get(k) ?? []), r.id]);
    if (r.lat != null && r.lng != null) pts.push({ id: r.id, lat: Number(r.lat), lng: Number(r.lng) });
  }
  const out = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (a === b) return;
    (out.get(a) ?? out.set(a, new Set()).get(a)!).add(b);
  };
  for (const ids of byAddr.values()) if (ids.length > 1 && ids.length <= 30) for (const a of ids) for (const b of ids) link(a, b);
  if (pts.length <= 2000) {
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++)
        if (distanceKm(pts[i], pts[j]) <= 0.05) {
          link(pts[i].id, pts[j].id);
          link(pts[j].id, pts[i].id);
        }
  }
  return Object.fromEntries([...out.entries()].map(([k, v]) => [k, [...v].slice(0, 10)]));
}

const code = z.string().trim().min(1).max(64).nullable().optional();
/** D-94 `living_check` kiritmasi: `confirmed=false` bo'lsa kamida bitta farq. `before` server tomonida to'ldiriladi. */
export const LivingCheckInput = z
  .object({
    confirmed: z.boolean(),
    changes: z
      .object({
        livingStatus: code,
        accommodation: code,
        roommates: z.number().int().min(0).max(50).nullable().optional(),
        note: z.string().trim().max(300, "Ko'pi bilan 300 belgi").nullable().optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((v) => v.confirmed || Object.values(v.changes ?? {}).some((x) => x !== null && x !== undefined && x !== ""), {
    message: "O'zgargan bo'lsa, kamida bitta yangi qiymatni kiriting",
    path: ["changes"],
  });
export type LivingCheckInput = z.infer<typeof LivingCheckInput>;

/** D-120: xonadon tashrifi — asosiy talabadan tashqari ko'pi bilan shuncha talaba. */
export const HOUSEHOLD_MAX = 10;

export const CreateVisitInput = z
  .object({
    studentId: zId,
    visitedAt: zDateTime,
    kind: z.enum(VISIT_KINDS),
    /**
     * D-118: faqat GPS fix (`coords` + `position.timestamp`); `online` dan boshqa turda majburiy, server `checkVisitGeo`
     * (≤ 3 daq, aniqlik ≤ 100 m, O'zbekiston bbox) bilan tekshiradi.
     */
    geo: z
      .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracyM: z.number().min(0).max(100_000), takenAt: zDateTime })
      .strict()
      .nullable()
      .optional(),
    note: text,
    result: text,
    /** D-94 idempotentlik: UNIQUE(tutor_id, client_request_id); takror → mavjud yozuv (200). */
    clientRequestId: z.string().uuid().optional(),
    livingCheck: LivingCheckInput.nullable().optional(),
    /**
     * D-120: "Shu xonadondagi boshqa talabalar" — har biriga alohida `visits` qatori (umumiy `household_id`; GPS, vaqt, tur,
     * natija/izoh va fayllar bitta), yashash tekshiruvi har talabaga alohida. Ko'pi bilan 10.
     */
    household: z
      .array(z.object({ studentId: zId, livingCheck: LivingCheckInput.nullable().optional() }).strict())
      .max(HOUSEHOLD_MAX, `Xonadonda ko'pi bilan ${HOUSEHOLD_MAX} ta qo'shimcha talaba`)
      .optional(),
    /**
     * D-126: internetsiz navbatdan yuborilgan yozuv — `recordedAt` qurilmada forma saqlangan moment. Yuborish ≤ 72 soat;
     * GPS fix (≤ 3 daq) shu vaqtga nisbatan; tashrif avto-qabul qilinmaydi (`offline_sync`).
     */
    offline: z.object({ recordedAt: zDateTime }).strict().nullable().optional(),
  })
  .strict();
export type CreateVisitInput = z.infer<typeof CreateVisitInput>;

function checkVisitedAt(iso: string, now: Date): Date {
  const d = new Date(iso);
  if (d.getTime() > now.getTime() + FUTURE_SKEW_MS) throw new ValidationError(undefined, { visitedAt: "Kelajakdagi sana bo'lishi mumkin emas" });
  if (now.getTime() - d.getTime() > MAX_BACKDATE_MS) throw new ValidationError(undefined, { visitedAt: "30 kundan eski tashrifni kiritib bo'lmaydi" });
  return d;
}

async function loadVisit(actor: Actor, id: string) {
  const vid = assertUuid(id);
  const [row] = await base()
    .where(and(eq(visits.id, vid), isNull(visits.deletedAt), visitScopeWhere(actor)))
    .limit(1);
  if (!row) throw new NotFoundError();
  return row as Row;
}

/** Yashash tekshiruvi uchun HEMIS klassifikatorlari (`h_student_living_status`, `h_accommodation`). */
export const LIVING_CLASSIFIERS = { livingStatus: "h_student_living_status", accommodation: "h_accommodation" } as const;
export type LivingOptions = { livingStatus: { code: string; name: string }[]; accommodation: { code: string; name: string }[] };

export async function livingOptions(): Promise<LivingOptions> {
  const rows = await db
    .select({ classifier: classifiers.classifier, code: classifiers.code, name: sql<string>`coalesce(${classifiers.name}->>'uz', ${classifiers.code})` })
    .from(classifiers)
    .where(inArray(classifiers.classifier, Object.values(LIVING_CLASSIFIERS)))
    .orderBy(asc(classifiers.code));
  const pick = (c: string) => rows.filter((r) => r.classifier === c).map((r) => ({ code: r.code, name: r.name }));
  return { livingStatus: pick(LIVING_CLASSIFIERS.livingStatus), accommodation: pick(LIVING_CLASSIFIERS.accommodation) };
}

/** Kiritmani tekshiradi (kodlar klassifikatorda bo'lishi shart) va `before` (HEMIS qiymatlari) bilan to'ldiradi. */
async function buildLivingCheck(input: LivingCheckInput | null | undefined, studentId: string, keepBefore?: VisitLivingCheck["before"]): Promise<VisitLivingCheck | null> {
  if (!input) return null;
  const changes = input.confirmed ? undefined : input.changes;
  if (changes) {
    const opts = await livingOptions();
    if (changes.livingStatus && !opts.livingStatus.some((o) => o.code === changes.livingStatus)) throw new ValidationError(undefined, { livingCheck: "Yashash holati noto'g'ri" });
    if (changes.accommodation && !opts.accommodation.some((o) => o.code === changes.accommodation)) throw new ValidationError(undefined, { livingCheck: "Turar joy turi noto'g'ri" });
  }
  let before = keepBefore;
  if (!before) {
    const [st] = await db
      .select({ livingStatus: students.livingStatusCode, accommodation: students.accommodationCode, roommates: students.roommateCount })
      .from(students)
      .where(eq(students.id, studentId))
      .limit(1);
    before = { livingStatus: st?.livingStatus ?? null, accommodation: st?.accommodation ?? null, roommates: st?.roommates ?? null };
  }
  const clean = changes
    ? Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== null && v !== undefined && v !== ""))
    : undefined;
  return { confirmed: input.confirmed, before, ...(clean ? { changes: clean } : {}) };
}

/** Tashrif tafsiloti (scope ichida) + yashash tekshiruvi nomlari. */
export type VisitDetail = VisitDto & {
  living: { label: string; before: string | null; after: string | null }[];
  /** D-118 xarita: talabaning HEMIS manzil nuqtasi (D-63, 2 xona ≈ 1 km) — faqat `students.read_sensitive` bo'lsa. */
  studentGeo: { lat: number; lng: number } | null;
};

export async function getVisit(actor: Actor, id: string, now = new Date()): Promise<VisitDetail> {
  requirePermission(actor, "visits.read");
  const { studentGeo, ...dto } = toDto(await loadVisit(actor, id), actor, now, await visitFarKm());
  const living: VisitDetail["living"] = [];
  const lc = dto.livingCheck;
  if (lc) {
    const opts = await livingOptions();
    const nm = (list: { code: string; name: string }[], c: string | null | undefined) => (c ? (list.find((o) => o.code === c)?.name ?? c) : null);
    const rowsDef: [string, (v: VisitLivingCheck["changes"] | VisitLivingCheck["before"]) => string | null][] = [
      ["Yashash holati", (v) => nm(opts.livingStatus, v?.livingStatus)],
      ["Turar joy turi", (v) => nm(opts.accommodation, v?.accommodation)],
      ["Xonadoshlar soni", (v) => (v?.roommates == null ? null : String(v.roommates))],
    ];
    for (const [label, f] of rowsDef) {
      const after = lc.confirmed ? null : f(lc.changes);
      living.push({ label, before: f(lc.before), after });
    }
  }
  return { ...dto, living, studentGeo: hasPermission(actor, "students.read_sensitive") ? studentGeo : null };
}

/** `createVisit` + takror belgisi (API: yangi → 201, takror → 200). Xonadon tashrifida asosiy (birinchi) talaba qatori qaytadi. */
export async function createVisitIdempotent(actor: Actor, input: CreateVisitInput, meta: RequestMeta = {}, now = new Date()): Promise<{ visit: VisitDto; replayed: boolean; householdVisitIds: string[] }> {
  requirePermission(actor, "visits.create");
  if (!actor.tutorId) throw new ForbiddenError("Tashrif faqat tyutor profili bilan kiritiladi");
  const tutorId = actor.tutorId;
  const replay = async () => {
    if (!input.clientRequestId) return null;
    const [ex] = await db
      .select({ id: visits.id, deletedAt: visits.deletedAt, householdId: visits.householdId })
      .from(visits)
      .where(and(eq(visits.tutorId, tutorId), eq(visits.clientRequestId, input.clientRequestId)))
      .limit(1);
    if (!ex) return null;
    if (ex.deletedAt) throw new ConflictError("Bu so'rov bilan kiritilgan tashrif o'chirilgan. Formani qayta oching.");
    const hh = ex.householdId ? (await db.select({ id: visits.id }).from(visits).where(and(eq(visits.householdId, ex.householdId), isNull(visits.deletedAt)))).map((x) => x.id) : [ex.id];
    return { visit: pub(toDto(await loadVisit(actor, ex.id), actor, now, await visitFarKm())), ids: hh };
  };
  const prev = await replay();
  if (prev) return { visit: prev.visit, replayed: true, householdVisitIds: prev.ids };
  const offlineAt = input.offline ? checkOfflineRecordedAt(input.offline.recordedAt, now) : null;
  const visitedAt = checkVisitedAt(input.visitedAt, now);
  // D-126: internetsiz yozuvda GPS fix eskiligi qurilmada saqlangan momentga nisbatan tekshiriladi.
  const geo = checkVisitGeo(input.kind, input.geo, visitedAt, offlineAt ?? now);
  const others = input.household ?? [];
  const allIds = [input.studentId, ...others.map((h) => h.studentId)];
  if (new Set(allIds).size !== allIds.length) throw new ValidationError("Talaba ikki marta tanlangan", { household: "Bir talaba xonadon ro'yxatida bir marta bo'lishi kerak" });
  const assigned = await db
    .select({ id: students.id })
    .from(students)
    .where(and(inArray(students.id, allIds), sql`exists (select 1 from tutor_students ts where ts.student_id = ${students.id} and ts.tutor_id = ${tutorId} and ts.valid_to is null)`));
  const ok = new Set(assigned.map((a) => a.id));
  if (!ok.has(input.studentId)) throw new NotFoundError("Talaba topilmadi yoki sizga biriktirilmagan");
  if (others.some((h) => !ok.has(h.studentId))) throw new ValidationError("Xonadondagi talaba sizga biriktirilmagan", { household: "Faqat sizga biriktirilgan talabalarni qo'shish mumkin" });
  const livingChecks = [await buildLivingCheck(input.livingCheck, input.studentId)];
  for (const h of others) livingChecks.push(await buildLivingCheck(h.livingCheck, h.studentId));
  if (geo) {
    // `coords_repeat`: shu tyutorning boshqa tashrifida aynan shu nuqta (numeric(9,6)) — haqiqiy GPS'da deyarli uchramaydi.
    const [dup] = await db
      .select({ id: visits.id })
      .from(visits)
      .where(and(eq(visits.tutorId, tutorId), isNull(visits.deletedAt), sql`${visits.geoLat} = round(${geo.lat}::numeric, 6)`, sql`${visits.geoLng} = round(${geo.lng}::numeric, 6)`))
      .limit(1);
    if (dup) geo.flags.push("coords_repeat");
  }
  const photoRequired = await visitPhotoRequired();
  const householdId = others.length ? randomUUID() : null;
  const common = {
    tutorId,
    visitedAt,
    kind: input.kind,
    geoLat: geo?.lat ?? null,
    geoLng: geo?.lng ?? null,
    geoAccuracyM: geo?.accuracyM ?? null,
    geoTakenAt: geo?.takenAt ?? null,
    geoFlags: geo?.flags.length ? geo.flags : null,
    photoRequired,
    note: input.note ?? null,
    result: input.result ?? null,
    source: "erp",
    householdId,
    offlineRecordedAt: offlineAt,
  };
  const created = await db.transaction(async (tx) => {
    const rows = await tx
      .insert(visits)
      .values({ ...common, studentId: input.studentId, clientRequestId: input.clientRequestId ?? null, livingCheck: livingChecks[0] })
      .onConflictDoNothing({ target: [visits.tutorId, visits.clientRequestId] })
      .returning({ id: visits.id });
    if (!rows.length) return null;
    const ids = [rows[0].id];
    if (others.length) {
      const more = await tx
        .insert(visits)
        .values(others.map((h, i) => ({ ...common, studentId: h.studentId, clientRequestId: null, livingCheck: livingChecks[i + 1] })))
        .returning({ id: visits.id });
      ids.push(...more.map((m) => m.id));
    }
    return ids;
  });
  if (!created) {
    // Parallel so'rov birinchi bo'lib yozdi (UNIQUE) — o'sha yozuv qaytariladi.
    const won = await replay();
    if (won) return { visit: won.visit, replayed: true, householdVisitIds: won.ids };
    throw new ConflictError("Tashrifni saqlab bo'lmadi. Qayta urinib ko'ring.");
  }
  await autoReviewVisits(created, now);
  const farKm = await visitFarKm();
  let first: VisitDto | null = null;
  for (let i = 0; i < created.length; i++) {
    const dto = pub(toDto(await loadVisit(actor, created[i]), actor, now, farKm));
    if (i === 0) first = dto;
    const lc = livingChecks[i];
    await audit(
      actor,
      {
        action: "visit.create",
        entity: "visit",
        entityId: dto.id,
        facultyId: dto.facultyId,
        after: { studentId: dto.studentId, visitedAt: dto.visitedAt, kind: dto.kind, livingCheck: lc ? { confirmed: lc.confirmed } : null, geoAccuracyM: dto.geo?.accuracyM ?? null, geoFlags: dto.geoFlags, householdId, review: dto.review.status, offline: offlineAt ? offlineAt.toISOString() : null },
      },
      meta,
    );
  }
  return { visit: first!, replayed: false, householdVisitIds: created };
}

export async function createVisit(actor: Actor, input: CreateVisitInput, meta: RequestMeta = {}, now = new Date()): Promise<VisitDto> {
  return (await createVisitIdempotent(actor, input, meta, now)).visit;
}

/** Muallif + `source=erp` + `editable` + 24 soat (fayllar uchun oyna — `windowMs`). */
export function assertEditable(actor: Actor, r: { tutorId: unknown; source: unknown; editable: unknown; createdAt: unknown }, now: Date, windowMs = VISIT_EDIT_WINDOW_MS): void {
  requirePermission(actor, "visits.create");
  if (r.tutorId !== actor.tutorId) throw new NotFoundError();
  if (r.source !== "erp" || r.editable !== true) throw new ForbiddenError("Bu tashrifni tahrirlab bo'lmaydi");
  if (now.getTime() - (r.createdAt as Date).getTime() > windowMs) throw new ForbiddenError(VISIT_EDIT_EXPIRED);
}
export const VISIT_EDIT_EXPIRED = "Tashrifni faqat 24 soat ichida tahrirlash mumkin";

export const PatchVisitInput = z
  .object({
    version: z.number().int().min(0),
    visitedAt: zDateTime.optional(),
    kind: z.enum(VISIT_KINDS).optional(),
    note: text,
    result: text,
    livingCheck: LivingCheckInput.nullable().optional(),
  })
  .strict();
export type PatchVisitInput = z.infer<typeof PatchVisitInput>;

/** Tahrir/o'chirish uchun yuklash (`loadVisit` + scope); sahifa ham shu orqali tekshiradi. */
export { loadVisit as loadVisitRow };

export async function patchVisit(actor: Actor, id: string, input: PatchVisitInput, meta: RequestMeta = {}, now = new Date()): Promise<VisitDto> {
  const cur = await loadVisit(actor, id);
  assertEditable(actor, cur, now);
  assertVersion(input.version, { version: cur.version as number });
  const farKm = await visitFarKm();
  const before = pub(toDto(cur, actor, now, farKm));
  // D-118: joylashuvsiz (onlayn) tashrifni joyida bo'ladigan turga o'tkazib bo'lmaydi — geo tahrirlanmaydi.
  if (input.kind && input.kind !== "online" && !before.geo && before.source === "erp" && before.kind === "online") {
    throw new ValidationError(undefined, { kind: "Onlayn tashrif joylashuvsiz saqlangan — boshqa turga o'zgartirib bo'lmaydi. Yangi tashrif kiriting." });
  }
  const livingCheck = input.livingCheck === undefined ? undefined : await buildLivingCheck(input.livingCheck, before.studentId, before.livingCheck?.before);
  const upd = await db
    .update(visits)
    .set({
      visitedAt: input.visitedAt ? checkVisitedAt(input.visitedAt, now) : undefined,
      kind: input.kind,
      note: input.note === undefined ? undefined : input.note,
      result: input.result === undefined ? undefined : input.result,
      livingCheck,
      version: sql`${visits.version} + 1`,
      updatedAt: now,
    })
    .where(and(eq(visits.id, before.id), eq(visits.version, before.version)))
    .returning({ id: visits.id });
  if (!upd.length) assertVersion(input.version, { version: before.version + 1 });
  // D-120: tahrirdan keyin inson qarori bekor bo'ladi (qayta ko'rib chiqish), so'ng avto-qabul shartlari qayta baholanadi.
  if (cur.reviewedBy) {
    await db.update(visits).set({ reviewStatus: "pending", reviewedBy: null, reviewedAt: null, reviewNote: null, autoApproved: false, reviewFlags: ["edited"] }).where(eq(visits.id, before.id));
  } else await autoReviewVisits([before.id], now);
  const after = pub(toDto(await loadVisit(actor, before.id), actor, now, farKm));
  const pick = (v: VisitDto) => ({ visitedAt: v.visitedAt, kind: v.kind, note: v.note, result: v.result, livingCheck: v.livingCheck });
  await audit(actor, { action: "visit.update", entity: "visit", entityId: before.id, facultyId: before.facultyId, before: pick(before), after: pick(after) }, meta);
  return after;
}

/** D-94: o'chirish sababi majburiy (5–500 belgi). */
export const DeleteReason = z.string().trim().min(5, "Sababni yozing (kamida 5 belgi)").max(500, "Ko'pi bilan 500 belgi");

/**
 * Yumshoq o'chirish → savat (D-128: `deleted_at` + `deleted_by` + `deleted_reason`), shartlar tahrir bilan bir xil.
 * D-128: tasdiqlangan/rad etilgan tashrif o'chirilmaydi (409); yopilgan chorakdagi tashrif ham.
 */
export async function deleteVisit(actor: Actor, id: string, version: number | undefined, reason: string | null | undefined, meta: RequestMeta = {}, now = new Date()): Promise<void> {
  const cur = await loadVisit(actor, id);
  assertEditable(actor, cur, now);
  const locked = visitDeleteBlock(cur.reviewStatus as string);
  if (locked) throw new ConflictError(locked, { reason: "decided" });
  const closed = await lockedPeriodOf(cur.visitedAt as Date);
  if (closed) throw new ConflictError(`"${closed}" yakunlangan — tashrifni o'chirib bo'lmaydi`, { reason: "period_closed" });
  assertVersion(version, { version: cur.version as number });
  const r = DeleteReason.safeParse(reason ?? "");
  if (!r.success) throw new ValidationError(undefined, { reason: r.error.issues[0]?.message ?? "Sabab majburiy" });
  const del = await db
    .update(visits)
    .set({ deletedAt: now, deletedBy: actor.userId, deletedReason: r.data, version: sql`${visits.version} + 1`, updatedAt: now })
    .where(and(eq(visits.id, cur.id as string), eq(visits.version, cur.version as number), isNull(visits.deletedAt), eq(visits.reviewStatus, "pending")))
    .returning({ id: visits.id });
  if (!del.length) assertVersion(version, { version: (cur.version as number) + 1 });
  await audit(
    actor,
    { action: "visit.delete", entity: "visit", entityId: cur.id as string, facultyId: (cur.facultyId as string | null) ?? null, before: { studentId: cur.studentId, visitedAt: (cur.visitedAt as Date).toISOString(), kind: cur.kind }, after: { reason: r.data } },
    meta,
  );
}
