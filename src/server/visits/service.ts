/**
 * B3 · Tashriflar (§9.2): ro'yxat (`all` / `by-tutor`), tashrif etilmaganlar, yaratish (faqat tyutor, o'z talabasiga),
 * tahrir/o'chirish (faqat muallif, 24 soat ichida, `editable`, `source=erp`, `version` bilan).
 * Asosiy manba — ERP; HEMIS'ga push — Sprint 3 (`visits:push`, flag `visits.push_to_hemis`). So'rov ichida HEMIS chaqirilmaydi.
 */
import "server-only";
import { and, asc, eq, gte, inArray, isNull, lte, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { departments, groups } from "../../db/schema/org";
import { employees, tutors } from "../../db/schema/people";
import { students } from "../../db/schema/students";
import { VISIT_KINDS, visits } from "../../db/schema/visits";
import { ForbiddenError, NotFoundError, ValidationError } from "../http/errors";
import { assertVersion } from "../http/lock";
import { offsetOf, parseSort, type ListQuery, type ListQueryOptions } from "../http/query";
import { academicYearStart, assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { zDate, zDateTime, zId } from "../http/validation";
import { getTutor, tutorScopeWhere } from "../org";
import { resolveScope, requirePermission } from "../rbac";

export const VISIT_EDIT_WINDOW_MS = 24 * 3600_000;
const MAX_BACKDATE_MS = 30 * 24 * 3600_000;
const FUTURE_SKEW_MS = 5 * 60_000;

export const VISIT_LIST_OPTIONS: ListQueryOptions = {
  sortable: ["visitedAt", "studentName", "tutorName"],
  filterable: ["tutorId", "studentId", "kind", "source", "facultyId"],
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
function visitScopeWhere(actor: Actor): SQL | undefined {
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
  note: visits.note,
  result: visits.result,
  source: visits.source,
  hemisPushStatus: visits.hemisPushStatus,
  editable: visits.editable,
  version: visits.version,
  createdAt: visits.createdAt,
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
  geo: { lat: number; lng: number; accuracyM: number | null } | null;
  note: string | null;
  result: string | null;
  source: string;
  hemisPushStatus: string | null;
  /** Hozir tahrirlash mumkinmi (muallif uchun): editable + erp + 24 soat. */
  canEdit: boolean;
  version: number;
  createdAt: string;
};

type Row = { [K in keyof typeof cols]: unknown };

function toDto(r: Row, actor: Actor, now = new Date()): VisitDto {
  const created = r.createdAt as Date;
  return {
    id: r.id as string,
    tutorId: r.tutorId as string,
    tutorName: r.tutorName as string,
    studentId: r.studentId as string,
    studentName: r.studentName as string,
    facultyId: (r.facultyId as string | null) ?? null,
    visitedAt: (r.visitedAt as Date).toISOString(),
    kind: r.kind as string,
    geo: r.geoLat !== null && r.geoLng !== null ? { lat: Number(r.geoLat), lng: Number(r.geoLng), accuracyM: (r.geoAccuracyM as number | null) ?? null } : null,
    note: (r.note as string | null) ?? null,
    result: (r.result as string | null) ?? null,
    source: r.source as string,
    hemisPushStatus: (r.hemisPushStatus as string | null) ?? null,
    canEdit: r.editable === true && r.source === "erp" && actor.tutorId === r.tutorId && now.getTime() - created.getTime() <= VISIT_EDIT_WINDOW_MS,
    version: r.version as number,
    createdAt: created.toISOString(),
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
  return { items: rows.map((r) => toDto(r as Row, actor, now)), total: Number(total) };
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
export const CreateVisitInput = z
  .object({
    studentId: zId,
    visitedAt: zDateTime,
    kind: z.enum(VISIT_KINDS),
    geo: z
      .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracyM: z.number().int().min(0).max(100_000).nullable().optional() })
      .nullable()
      .optional(),
    note: text,
    result: text,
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

export async function createVisit(actor: Actor, input: CreateVisitInput, meta: RequestMeta = {}, now = new Date()): Promise<VisitDto> {
  requirePermission(actor, "visits.create");
  if (!actor.tutorId) throw new ForbiddenError("Tashrif faqat tyutor profili bilan kiritiladi");
  const visitedAt = checkVisitedAt(input.visitedAt, now);
  const [assigned] = await db
    .select({ id: students.id })
    .from(students)
    .where(and(eq(students.id, input.studentId), sql`exists (select 1 from tutor_students ts where ts.student_id = ${students.id} and ts.tutor_id = ${actor.tutorId} and ts.valid_to is null)`))
    .limit(1);
  if (!assigned) throw new NotFoundError("Talaba topilmadi yoki sizga biriktirilmagan");
  const [row] = await db
    .insert(visits)
    .values({
      tutorId: actor.tutorId,
      studentId: input.studentId,
      visitedAt,
      kind: input.kind,
      geoLat: input.geo?.lat ?? null,
      geoLng: input.geo?.lng ?? null,
      geoAccuracyM: input.geo?.accuracyM ?? null,
      note: input.note ?? null,
      result: input.result ?? null,
      source: "erp",
    })
    .returning({ id: visits.id });
  const dto = toDto(await loadVisit(actor, row.id), actor, now);
  await audit(actor, { action: "visit.create", entity: "visit", entityId: row.id, facultyId: dto.facultyId, after: { studentId: dto.studentId, visitedAt: dto.visitedAt, kind: dto.kind } }, meta);
  return dto;
}

function assertEditable(actor: Actor, r: Row, now: Date): void {
  requirePermission(actor, "visits.create");
  if (r.tutorId !== actor.tutorId) throw new NotFoundError();
  if (r.source !== "erp" || r.editable !== true) throw new ForbiddenError("Bu tashrifni tahrirlab bo'lmaydi");
  if (now.getTime() - (r.createdAt as Date).getTime() > VISIT_EDIT_WINDOW_MS) throw new ForbiddenError("Tashrif 24 soatdan keyin tahrirlanmaydi");
}

export const PatchVisitInput = z
  .object({
    version: z.number().int().min(0),
    visitedAt: zDateTime.optional(),
    kind: z.enum(VISIT_KINDS).optional(),
    note: text,
    result: text,
  })
  .strict();
export type PatchVisitInput = z.infer<typeof PatchVisitInput>;

export async function patchVisit(actor: Actor, id: string, input: PatchVisitInput, meta: RequestMeta = {}, now = new Date()): Promise<VisitDto> {
  const cur = await loadVisit(actor, id);
  assertEditable(actor, cur, now);
  assertVersion(input.version, { version: cur.version as number });
  const before = toDto(cur, actor, now);
  const upd = await db
    .update(visits)
    .set({
      visitedAt: input.visitedAt ? checkVisitedAt(input.visitedAt, now) : undefined,
      kind: input.kind,
      note: input.note === undefined ? undefined : input.note,
      result: input.result === undefined ? undefined : input.result,
      version: sql`${visits.version} + 1`,
      updatedAt: now,
    })
    .where(and(eq(visits.id, before.id), eq(visits.version, before.version)))
    .returning({ id: visits.id });
  if (!upd.length) assertVersion(input.version, { version: before.version + 1 });
  const after = toDto(await loadVisit(actor, before.id), actor, now);
  const pick = (v: VisitDto) => ({ visitedAt: v.visitedAt, kind: v.kind, note: v.note, result: v.result });
  await audit(actor, { action: "visit.update", entity: "visit", entityId: before.id, facultyId: before.facultyId, before: pick(before), after: pick(after) }, meta);
  return after;
}

/** Yumshoq o'chirish (`deleted_at`), shartlar tahrir bilan bir xil. */
export async function deleteVisit(actor: Actor, id: string, version: number | undefined, meta: RequestMeta = {}, now = new Date()): Promise<void> {
  const cur = await loadVisit(actor, id);
  assertEditable(actor, cur, now);
  assertVersion(version, { version: cur.version as number });
  const del = await db
    .update(visits)
    .set({ deletedAt: now, version: sql`${visits.version} + 1`, updatedAt: now })
    .where(and(eq(visits.id, cur.id as string), eq(visits.version, cur.version as number), isNull(visits.deletedAt)))
    .returning({ id: visits.id });
  if (!del.length) assertVersion(version, { version: (cur.version as number) + 1 });
  await audit(actor, { action: "visit.delete", entity: "visit", entityId: cur.id as string, facultyId: (cur.facultyId as string | null) ?? null }, meta);
}
