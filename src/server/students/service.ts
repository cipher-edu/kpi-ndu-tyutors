/**
 * B3 · Talabalar servisi (§9.2): ro'yxat (drill-down), karta, kontakt (audit), qo'shimcha profil.
 * Faqat lokal baza — HEMIS chaqirilmaydi (BRIEF qoida 2). PII: telefon/manzil faqat `contact` endpointida (read_sensitive + audit).
 */
import "server-only";
import { and, asc, eq, ilike, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { departments, groups } from "../../db/schema/org";
import { employees, tutors } from "../../db/schema/people";
import { HOUSING_KINDS, studentProfileExt, students, tutorStudents } from "../../db/schema/students";
import { studentRiskScores } from "../../db/schema/monitoring";
import { ConflictError, NotFoundError, ValidationError } from "../http/errors";
import { escapeLike, offsetOf, parseSort, type ListQuery, type ListQueryOptions } from "../http/query";
import { academicYearStart, assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { effectiveGpaSql } from "../monitoring/academic";
import { requirePermission } from "../rbac";
import { open } from "../security/secret-box";
import { studentScopeWhere } from "./scope";

export const STUDENT_LIST_OPTIONS: ListQueryOptions = {
  sortable: ["fullName", "gpa", "riskScore", "lastVisitAt", "groupName"],
  filterable: ["facultyId", "groupId", "tutorId", "living", "risk", "notVisited", "status", "gender"],
  defaultSort: "fullName",
  allowCsv: true,
};

const activeTutorId = sql<string | null>`(select ts.tutor_id from tutor_students ts where ts.student_id = ${students.id} and ts.valid_to is null limit 1)`;
const lastVisitAt = sql<string | null>`(select max(v.visited_at) from visits v where v.student_id = ${students.id} and v.deleted_at is null)`;

function uuidList(values: string[] | undefined, field: string): string[] | undefined {
  if (!values) return undefined;
  const bad = values.find((v) => !/^[0-9a-f-]{36}$/i.test(v));
  if (bad) throw new ValidationError("So'rov parametri noto'g'ri", { [`filter.${field}`]: "Identifikator noto'g'ri" });
  return values;
}

function filtersOf(q: ListQuery, now: Date): SQL[] {
  const f = q.filter;
  const w: SQL[] = [];
  const fac = uuidList(f.facultyId, "facultyId");
  if (fac) w.push(inArray(students.facultyId, fac));
  const grp = uuidList(f.groupId, "groupId");
  if (grp) w.push(inArray(students.groupId, grp));
  const tut = uuidList(f.tutorId, "tutorId");
  if (tut) {
    w.push(sql`exists (select 1 from tutor_students ts where ts.student_id = ${students.id} and ts.valid_to is null and ts.tutor_id in (${sql.join(tut.map((t) => sql`${t}`), sql`, `)}))`);
  }
  if (f.living) w.push(inArray(students.livingStatusCode, f.living));
  if (f.status) w.push(inArray(students.studentStatusCode, f.status));
  if (f.gender) w.push(inArray(students.genderCode, f.gender));
  if (f.risk) {
    const levels = f.risk.filter((r) => ["high", "medium", "stable", "critical"].includes(r));
    const parts: SQL[] = [];
    const plain = levels.filter((l) => l !== "critical");
    if (plain.length) parts.push(sql`r.level in (${sql.join(plain.map((l) => sql`${l}`), sql`, `)})`);
    if (levels.includes("critical")) parts.push(sql`r.critical`);
    w.push(parts.length ? sql`exists (select 1 from student_risk_scores r where r.student_id = ${students.id} and (${sql.join(parts, sql` or `)}))` : sql`false`);
  }
  if (f.notVisited?.includes("true")) {
    // O'quv yili boshidan (1-sentabr, Toshkent) tashrif bo'lmagan talabalar
    w.push(sql`not exists (select 1 from visits v where v.student_id = ${students.id} and v.deleted_at is null and v.visited_at >= ${academicYearStart(now).toISOString()}::timestamptz)`);
  }
  if (q.q) w.push(ilike(students.fullName, `%${escapeLike(q.q)}%`));
  return w;
}

/** I-QW03: yagona GPA (student-gpa-list > student-list.avg_gpa; `<= 0` → null). */
const EFFECTIVE_GPA = effectiveGpaSql(sql`"students"."id"`, sql`"students"."gpa"`);

const SORT_EXPR: Record<string, SQL | typeof students.fullName> = {
  fullName: students.fullName,
  gpa: EFFECTIVE_GPA,
  riskScore: sql`coalesce(${studentRiskScores.score}, -1)`,
  lastVisitAt: sql`${lastVisitAt}`,
  groupName: groups.name as unknown as SQL,
};

export type StudentListItem = {
  id: string;
  hemisId: number;
  fullName: string;
  studentIdNumber: string | null;
  imageUrl: string | null;
  genderCode: string | null;
  groupId: string | null;
  groupName: string | null;
  facultyId: string | null;
  facultyName: string | null;
  levelCode: string | null;
  livingStatusCode: string | null;
  studentStatusCode: string | null;
  paymentFormCode: string | null;
  gpa: number | null;
  tutorId: string | null;
  risk: { score: number; level: string; critical: boolean } | null;
  lastVisitAt: string | null;
  hemisActive: boolean;
};

const listCols = {
  id: students.id,
  hemisId: students.hemisId,
  fullName: students.fullName,
  studentIdNumber: students.studentIdNumber,
  imageUrl: students.imageUrl,
  genderCode: students.genderCode,
  groupId: students.groupId,
  groupName: groups.name,
  facultyId: students.facultyId,
  facultyName: sql<string | null>`${departments.name}->>'uz'`,
  levelCode: students.levelCode,
  livingStatusCode: students.livingStatusCode,
  studentStatusCode: students.studentStatusCode,
  paymentFormCode: students.paymentFormCode,
  gpa: sql<number | null>`${EFFECTIVE_GPA}`,
  tutorId: activeTutorId,
  riskScore: studentRiskScores.score,
  riskLevel: studentRiskScores.level,
  riskCritical: studentRiskScores.critical,
  lastVisitAt,
  hemisActive: students.hemisActive,
};

type ListRow = { [K in keyof typeof listCols]: unknown };

function toItem(r: ListRow): StudentListItem {
  const iso = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string).toISOString());
  return {
    id: r.id as string,
    hemisId: r.hemisId as number,
    fullName: r.fullName as string,
    studentIdNumber: (r.studentIdNumber as string | null) ?? null,
    imageUrl: (r.imageUrl as string | null) ?? null,
    genderCode: (r.genderCode as string | null) ?? null,
    groupId: (r.groupId as string | null) ?? null,
    groupName: (r.groupName as string | null) ?? null,
    facultyId: (r.facultyId as string | null) ?? null,
    facultyName: (r.facultyName as string | null) ?? null,
    levelCode: (r.levelCode as string | null) ?? null,
    livingStatusCode: (r.livingStatusCode as string | null) ?? null,
    studentStatusCode: (r.studentStatusCode as string | null) ?? null,
    paymentFormCode: (r.paymentFormCode as string | null) ?? null,
    gpa: r.gpa === null || r.gpa === undefined ? null : Number(r.gpa),
    tutorId: (r.tutorId as string | null) ?? null,
    risk: r.riskScore === null || r.riskScore === undefined ? null : { score: Number(r.riskScore), level: String(r.riskLevel), critical: r.riskCritical === true },
    lastVisitAt: iso(r.lastVisitAt),
    hemisActive: r.hemisActive === true,
  };
}

function baseFrom() {
  return db
    .select(listCols)
    .from(students)
    .leftJoin(groups, eq(groups.id, students.groupId))
    .leftJoin(departments, eq(departments.id, students.facultyId))
    .leftJoin(studentRiskScores, eq(studentRiskScores.studentId, students.id));
}

export async function listStudents(actor: Actor, q: ListQuery, now = new Date()): Promise<{ items: StudentListItem[]; total: number }> {
  requirePermission(actor, "students.read");
  const where = and(studentScopeWhere(actor, "students.read"), ...filtersOf(q, now));
  const sort = q.sort.length ? q.sort : parseSort(STUDENT_LIST_OPTIONS.defaultSort, STUDENT_LIST_OPTIONS.sortable);
  const order = [...sort.map((s) => (s.dir === "desc" ? sql`${SORT_EXPR[s.field]} desc nulls last` : sql`${SORT_EXPR[s.field]} asc nulls last`)), asc(students.id)];
  const [rows, [{ total }]] = await Promise.all([
    baseFrom().where(where).orderBy(...order).limit(q.size).offset(offsetOf(q)),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(students)
      .leftJoin(studentRiskScores, eq(studentRiskScores.studentId, students.id))
      .where(where),
  ]);
  return { items: rows.map((r) => toItem(r as ListRow)), total: Number(total) };
}

/** Bitta talaba (scope ichida) yoki 404. */
async function loadInScope(actor: Actor, id: string, perm: "students.read" | "students.read_sensitive" | "students.profile_ext.edit") {
  const sid = assertUuid(id);
  const [row] = await baseFrom()
    .where(and(eq(students.id, sid), studentScopeWhere(actor, perm)))
    .limit(1);
  if (!row) throw new NotFoundError();
  return toItem(row as ListRow);
}

export async function getStudent(actor: Actor, id: string) {
  requirePermission(actor, "students.read");
  const base = await loadInScope(actor, id, "students.read");
  const [ext] = await db.select().from(studentProfileExt).where(eq(studentProfileExt.studentId, base.id)).limit(1);
  const [risk] = await db.select().from(studentRiskScores).where(eq(studentRiskScores.studentId, base.id)).limit(1);
  const [tutor] = base.tutorId
    ? await db
        .select({ id: tutors.id, fullName: employees.fullName })
        .from(tutors)
        .innerJoin(employees, eq(employees.id, tutors.employeeId))
        .where(eq(tutors.id, base.tutorId))
        .limit(1)
    : [];
  const [{ visits }] = await db
    .select({ visits: sql<number>`count(*)::int` })
    .from(sql`visits v`)
    .where(sql`v.student_id = ${base.id} and v.deleted_at is null`);
  const [detail] = await db
    .select({
      birthYear: students.birthYear,
      semesterCode: students.semesterCode,
      educationFormCode: students.educationFormCode,
      educationTypeCode: students.educationTypeCode,
      accommodationCode: students.accommodationCode,
      socialCategoryCode: students.socialCategoryCode,
      provinceCode: students.provinceCode,
      districtCode: students.districtCode,
      currentDistrictCode: students.currentDistrictCode,
      roommateCount: students.roommateCount,
      syncedAt: students.syncedAt,
    })
    .from(students)
    .where(eq(students.id, base.id));
  return {
    ...base,
    ...detail,
    syncedAt: detail.syncedAt ? detail.syncedAt.toISOString() : null,
    tutor: tutor ?? null,
    visitsCount: Number(visits),
    risk: risk ? { score: risk.score, level: risk.level, critical: risk.critical, reasons: risk.reasons, computedAt: risk.computedAt.toISOString() } : null,
    profileExt: ext ? profileExtDto(ext) : null,
  };
}

/** `GET /students/:id/contact` — faqat `students.read_sensitive`, har ko'rish audit qilinadi (§6 PII). */
export async function getStudentContact(actor: Actor, id: string, meta: RequestMeta = {}) {
  requirePermission(actor, "students.read_sensitive");
  const base = await loadInScope(actor, id, "students.read_sensitive");
  const [row] = await db
    .select({ phone: students.phoneEnc, parentPhone: students.parentPhoneEnc, address: students.currentAddressEnc, lat: students.geoLat, lng: students.geoLng })
    .from(students)
    .where(eq(students.id, base.id));
  const dec = (v: string | null, field: string): string | null => {
    if (!v) return null;
    try {
      return open(v, field); // aad = maydon nomi (§12)
    } catch {
      return null; // kalit mos emas / buzilgan — qiymat yoki xato matni chiqmaydi
    }
  };
  await audit(actor, { action: "student.contact.view", entity: "student", entityId: base.id, facultyId: base.facultyId }, meta);
  return {
    phone: dec(row.phone, "students.phone_enc"),
    parentPhone: dec(row.parentPhone, "students.parent_phone_enc"),
    address: dec(row.address, "students.current_address_enc"),
    geo: row.lat !== null && row.lng !== null ? { lat: Number(row.lat), lng: Number(row.lng) } : null,
  };
}

type ExtRow = typeof studentProfileExt.$inferSelect;
function profileExtDto(e: ExtRow) {
  return {
    shift: e.shift,
    housing: e.housing,
    orphanStatus: e.orphanStatus,
    disabilityGroup: e.disabilityGroup,
    disabilityType: e.disabilityType,
    employment: e.employment,
    gifted: e.gifted,
    sportClub: e.sportClub,
    scienceClub: e.scienceClub,
    languageCert: e.languageCert,
    updatedAt: e.updatedAt.toISOString(),
  };
}

const short = z.string().trim().max(100).nullable().optional();
export const ProfileExtInput = z.object({
  /** Mavjud yozuvni tahrirlashda majburiy (optimistik qulf); yangi yozuvda `null`. */
  updatedAt: z.string().datetime({ offset: true }).nullable(),
  shift: z.number().int().min(1).max(3).nullable().optional(),
  housing: z.enum(HOUSING_KINDS).nullable().optional(),
  orphanStatus: z.enum(["orphan", "half_orphan", "full_orphan"]).nullable().optional(),
  disabilityGroup: z.enum(["1", "2", "3"]).nullable().optional(),
  disabilityType: short,
  employment: z.enum(["official", "unofficial"]).nullable().optional(),
  gifted: z.boolean().optional(),
  sportClub: z.boolean().optional(),
  scienceClub: z.boolean().optional(),
});
export type ProfileExtInput = z.infer<typeof ProfileExtInput>;

/** `PUT /students/:id/profile-ext` (Excel belgilari). `language_cert` — HEMIS sync maydoni, bu yerda o'zgarmaydi. */
export async function putStudentProfileExt(actor: Actor, id: string, input: ProfileExtInput, meta: RequestMeta = {}) {
  requirePermission(actor, "students.profile_ext.edit");
  const base = await loadInScope(actor, id, "students.profile_ext.edit");
  const { updatedAt, ...fields } = input;
  // Audit tranzaksiyadan KEYIN (PGlite bitta ulanish — tx ichida boshqa ulanish kutib qoladi)
  const { cur, row } = await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(studentProfileExt).where(eq(studentProfileExt.studentId, base.id)).for("update").limit(1);
    if (cur && (!updatedAt || new Date(updatedAt).getTime() !== cur.updatedAt.getTime())) {
      throw new ConflictError(undefined, { currentUpdatedAt: cur.updatedAt.toISOString() });
    }
    if (!cur && updatedAt) throw new ConflictError(undefined, { currentUpdatedAt: null });
    const values = {
      shift: fields.shift ?? null,
      housing: fields.housing ?? null,
      orphanStatus: fields.orphanStatus ?? null,
      disabilityGroup: fields.disabilityGroup ?? null,
      disabilityType: fields.disabilityType ?? null,
      employment: fields.employment ?? null,
      gifted: fields.gifted ?? false,
      sportClub: fields.sportClub ?? false,
      scienceClub: fields.scienceClub ?? false,
      updatedBy: actor.userId,
      updatedAt: new Date(),
    };
    const [row] = cur
      ? await tx.update(studentProfileExt).set(values).where(eq(studentProfileExt.studentId, base.id)).returning()
      : await tx.insert(studentProfileExt).values({ studentId: base.id, ...values }).returning();
    return { cur, row };
  });
  await audit(
    actor,
    { action: "student.profile_ext.update", entity: "student", entityId: base.id, facultyId: base.facultyId, before: cur ? profileExtDto(cur) : null, after: profileExtDto(row) },
    meta,
  );
  return profileExtDto(row);
}

/** Tyutorning faol biriktirilgan talabalari soni (boshqa domenlar uchun). */
export async function activeStudentIdsOfTutor(tutorId: string): Promise<string[]> {
  const rows = await db
    .select({ id: tutorStudents.studentId })
    .from(tutorStudents)
    .where(and(eq(tutorStudents.tutorId, tutorId), isNull(tutorStudents.validTo)));
  return rows.map((r) => r.id);
}

