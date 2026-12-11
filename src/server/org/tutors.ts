/**
 * B3 · Tyutorlar servisi (§9.2): ro'yxat, karta, guruhlar, me'yor/qatnashuv tahriri, qo'lda guruh biriktirish.
 * Scope: `tutors.read` — fakultet (`tutors.faculty_id`) yoki o'zi (`tutors.id = ctx.tutorId`). Tashqarisi → 404.
 * Ro'yxat qo'shimchalari (SOURCE-MAP §4.5, D-62d) — hammasi lokal real so'rov: risk taqsimoti (`student_risk_scores`),
 * tashrif qamrovi (o'quv yili boshidan, DQ-09), oxirgi ERP kirishi (`users.last_login_at`), HEMIS tyutor tokeni bormi
 * (`hemis_tutor_tokens` — faqat mavjudlik). Manbasiz qiymat `null` + `reasons` (biriktirish yo'q, risk hisoblanmagan, KPI yo'q).
 */
import "server-only";
import { and, asc, eq, ilike, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { departments, groups } from "../../db/schema/org";
import { employees, tutors } from "../../db/schema/people";
import { tutorGroups } from "../../db/schema/students";
import { ConflictError, NotFoundError, ValidationError } from "../http/errors";
import { escapeLike, offsetOf, parseSort, type ListQuery, type ListQueryOptions } from "../http/query";
import { academicYearStart, assertUuid, audit, tashkentDate, type Actor, type RequestMeta } from "../http/service";
import { zDate, zId } from "../http/validation";
import type { ReasonCode } from "../monitoring/reasons";
import { requirePermission, scopeWhere, type Permission } from "../rbac";

export const TUTOR_LIST_OPTIONS: ListQueryOptions = {
  sortable: ["fullName", "facultyName", "studentCount", "groupCount", "riskHigh", "coverage", "lastLoginAt"],
  filterable: ["facultyId", "active", "kpiParticipant", "load", "token", "linked"],
  defaultSort: "fullName",
  allowCsv: true,
};

const studentCount = sql<number>`(select count(*)::int from tutor_students ts where ts.tutor_id = ${tutors.id} and ts.valid_to is null)`;
const groupCount = sql<number>`(select count(*)::int from tutor_groups tg where tg.tutor_id = ${tutors.id} and tg.valid_to is null)`;
const facultyName = sql<string | null>`${departments.name}->>'uz'`;
const riskOf = (level: string) =>
  sql<number>`(select count(*)::int from tutor_students ts join student_risk_scores r on r.student_id = ts.student_id where ts.tutor_id = ${tutors.id} and ts.valid_to is null and r.level = ${level})`;
const riskAny = sql<number>`(select count(*)::int from tutor_students ts join student_risk_scores r on r.student_id = ts.student_id where ts.tutor_id = ${tutors.id} and ts.valid_to is null)`;
const visitedSince = (since: Date) =>
  sql<number>`(select count(*)::int from tutor_students ts where ts.tutor_id = ${tutors.id} and ts.valid_to is null
    and exists (select 1 from visits v where v.student_id = ts.student_id and v.deleted_at is null and v.visited_at >= ${since.toISOString()}::timestamptz))`;
// I-QX07: dev `login-as` hisoblari (`dev:` prefiksi, D-75) real kirish emas — "ERP'ga kirgan"/oxirgi kirish hisobiga kirmaydi.
const lastLoginAt = sql<string | null>`(select u.last_login_at from users u where u.id = ${tutors.userId} and u.login not like 'dev:%')`;
const erpUser = sql<boolean>`exists (select 1 from users u where u.id = ${tutors.userId} and u.login not like 'dev:%')`;
const hasHemisToken = sql<boolean>`exists (select 1 from hemis_tutor_tokens h where h.user_id = ${tutors.userId})`;

export function tutorScopeWhere(actor: Actor, perm: Permission): SQL | undefined {
  return scopeWhere(actor, perm, { facultyId: tutors.facultyId, tutorId: tutors.id });
}

const cols = {
  id: tutors.id,
  employeeId: tutors.employeeId,
  userId: tutors.userId,
  hemisTutorId: tutors.hemisTutorId,
  fullName: employees.fullName,
  imageUrl: employees.imageUrl,
  staffPositionName: employees.staffPositionName,
  hiredAt: employees.hiredAt,
  facultyId: tutors.facultyId,
  facultyName,
  normMin: tutors.normMin,
  normMax: tutors.normMax,
  kpiParticipant: tutors.kpiParticipant,
  active: tutors.active,
  studentCount,
  groupCount,
  riskHigh: riskOf("high"),
  riskMedium: riskOf("medium"),
  riskStable: riskOf("stable"),
  riskAny,
  lastLoginAt,
  hasHemisToken,
  erpUser,
  updatedAt: tutors.updatedAt,
};

export type TutorDto = {
  id: string;
  employeeId: string;
  userId: string | null;
  hemisTutorId: number | null;
  fullName: string;
  imageUrl: string | null;
  staffPositionName: string | null;
  hiredAt: string | null;
  facultyId: string | null;
  facultyName: string | null;
  normMin: number;
  normMax: number;
  kpiParticipant: boolean;
  active: boolean;
  studentCount: number;
  groupCount: number;
  /** `under` (< normMin), `ok`, `over` (> normMax) — anomaliya `tutor_overload` bilan bir xil qoida. */
  load: "under" | "ok" | "over";
  /** Biriktirilgan talabalar risk taqsimoti; risk hisoblanmagan → null (`reasons.risk`). */
  risk: { high: number; medium: number; stable: number } | null;
  /** O'quv yili boshidan kamida bir marta tashrif etilgan biriktirilgan talabalar. */
  visitedCount: number;
  /** Qamrov % (DQ-09); talaba biriktirilmagan → null (`reasons.coverage`). */
  coverage: number | null;
  /** KPI moduli (jadvallari) hali yo'q → null (`reasons.kpi`). Shakl F2 `TutorKpiBrief` bilan bir xil. */
  kpi: { total: number; category: string; status: "provisional" | "final" } | null;
  lastLoginAt: string | null;
  hasHemisToken: boolean;
  /** Tyutor o'z (real) hisobi bilan ERP'ga kirgan; dev `login-as` hisobi hisoblanmaydi (I-QX07). */
  erpUser: boolean;
  /** Manbasiz maydonlar sababi (SOURCE-MAP §7). */
  reasons?: Partial<Record<"students" | "risk" | "coverage" | "kpi" | "lastLoginAt", ReasonCode>>;
  updatedAt: string;
};

type Row = { [K in keyof typeof cols]: unknown } & { visitedCount?: unknown };

function toDto(r: Row): TutorDto {
  const n = Number(r.studentCount ?? 0);
  const visited = Number(r.visitedCount ?? 0);
  const min = Number(r.normMin);
  const max = Number(r.normMax);
  return {
    id: r.id as string,
    employeeId: r.employeeId as string,
    userId: (r.userId as string | null) ?? null,
    hemisTutorId: (r.hemisTutorId as number | null) ?? null,
    fullName: r.fullName as string,
    imageUrl: (r.imageUrl as string | null) ?? null,
    staffPositionName: (r.staffPositionName as string | null) ?? null,
    hiredAt: (r.hiredAt as string | null) ?? null,
    facultyId: (r.facultyId as string | null) ?? null,
    facultyName: (r.facultyName as string | null) ?? null,
    normMin: min,
    normMax: max,
    kpiParticipant: r.kpiParticipant === true,
    active: r.active === true,
    studentCount: n,
    groupCount: Number(r.groupCount ?? 0),
    load: n < min ? "under" : n > max ? "over" : "ok",
    risk: Number(r.riskAny ?? 0) > 0 ? { high: Number(r.riskHigh ?? 0), medium: Number(r.riskMedium ?? 0), stable: Number(r.riskStable ?? 0) } : null,
    visitedCount: visited,
    coverage: n > 0 ? Math.round((visited / n) * 1000) / 10 : null,
    kpi: null,
    lastLoginAt: r.lastLoginAt == null ? null : new Date(r.lastLoginAt as string).toISOString(),
    hasHemisToken: r.hasHemisToken === true,
    erpUser: r.erpUser === true,
    reasons: {
      ...(n === 0 ? { students: "no_tutor_links" as const, coverage: "no_tutor_links" as const } : {}),
      ...(Number(r.riskAny ?? 0) > 0 ? {} : { risk: (n === 0 ? "no_tutor_links" : "not_computed") as ReasonCode }),
      kpi: "module_not_configured" as const,
      ...(r.erpUser === true ? {} : { lastLoginAt: "no_erp_account" as const }),
    },
    updatedAt: (r.updatedAt as Date).toISOString(),
  };
}

function base(now = new Date()) {
  return db
    .select({ ...cols, visitedCount: visitedSince(academicYearStart(now)) })
    .from(tutors)
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .leftJoin(departments, eq(departments.id, tutors.facultyId));
}

const SORT: Record<string, SQL> = {
  fullName: sql`${employees.fullName}`,
  facultyName: sql`${facultyName}`,
  studentCount: sql`${studentCount}`,
  groupCount: sql`${groupCount}`,
  riskHigh: sql`${riskOf("high")}`,
  coverage: sql`(case when ${studentCount} > 0 then ${visitedSince(academicYearStart())}::numeric / ${studentCount} end)`,
  lastLoginAt: sql`${lastLoginAt}`,
};

const bool = (v: string[] | undefined, field: string): boolean | undefined => {
  if (!v?.length) return undefined;
  if (v.length !== 1 || !["true", "false"].includes(v[0])) throw new ValidationError("So'rov parametri noto'g'ri", { [`filter.${field}`]: "true | false" });
  return v[0] === "true";
};

export async function listTutors(actor: Actor, q: ListQuery, perm: Permission = "tutors.read"): Promise<{ items: TutorDto[]; total: number }> {
  requirePermission(actor, perm);
  const w: (SQL | undefined)[] = [tutorScopeWhere(actor, perm)];
  if (q.filter.facultyId) {
    if (q.filter.facultyId.some((x) => !zId.safeParse(x).success)) throw new ValidationError("So'rov parametri noto'g'ri", { "filter.facultyId": "Identifikator noto'g'ri" });
    w.push(inArray(tutors.facultyId, q.filter.facultyId));
  }
  const active = bool(q.filter.active, "active");
  if (active !== undefined) w.push(eq(tutors.active, active));
  const kpi = bool(q.filter.kpiParticipant, "kpiParticipant");
  if (kpi !== undefined) w.push(eq(tutors.kpiParticipant, kpi));
  if (q.filter.load) {
    const parts: SQL[] = [];
    if (q.filter.load.includes("under")) parts.push(sql`${studentCount} < ${tutors.normMin}`);
    if (q.filter.load.includes("over")) parts.push(sql`${studentCount} > ${tutors.normMax}`);
    if (q.filter.load.includes("ok")) parts.push(sql`${studentCount} between ${tutors.normMin} and ${tutors.normMax}`);
    w.push(parts.length ? sql`(${sql.join(parts, sql` or `)})` : sql`false`);
  }
  const token = bool(q.filter.token, "token");
  if (token !== undefined) w.push(token ? hasHemisToken : sql`not ${hasHemisToken}`);
  const linked = bool(q.filter.linked, "linked");
  if (linked !== undefined) w.push(linked ? sql`${studentCount} > 0` : sql`${studentCount} = 0`);
  if (q.q) w.push(ilike(employees.fullName, `%${escapeLike(q.q)}%`));
  const where = and(...w);
  const sort = q.sort.length ? q.sort : parseSort(TUTOR_LIST_OPTIONS.defaultSort, TUTOR_LIST_OPTIONS.sortable);
  const [rows, [{ total }]] = await Promise.all([
    base()
      .where(where)
      .orderBy(...sort.map((s) => (s.dir === "desc" ? sql`${SORT[s.field]} desc nulls last` : sql`${SORT[s.field]} asc nulls last`)), asc(tutors.id))
      .limit(q.size)
      .offset(offsetOf(q)),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(tutors)
      .innerJoin(employees, eq(employees.id, tutors.employeeId))
      .where(where),
  ]);
  return { items: rows.map((r) => toDto(r as Row)), total: Number(total) };
}

export type TutorsSummary = {
  tutors: number;
  faculties: number;
  /** Kamida bitta faol biriktirilgan talabasi bor tyutorlar. */
  linkedTutors: number;
  students: number;
  avgLoad: number | null;
  overloaded: number;
  underloaded: number;
  withHemisToken: number;
  /** Yuqori xavfli talabalar ulushi ≥ 15% bo'lgan guruhlar; risk hisoblanmagan → null. */
  redGroups: number | null;
  reasons: Partial<Record<"avgLoad" | "redGroups", ReasonCode>>;
};

/** `/tutors` kartalari — scope (+ fakultet filtri) bo'yicha real agregat. */
export async function tutorsSummary(actor: Actor, filter: { facultyId?: string } = {}, perm: Permission = "tutors.read"): Promise<TutorsSummary> {
  requirePermission(actor, perm);
  if (filter.facultyId && !zId.safeParse(filter.facultyId).success) throw new ValidationError("So'rov parametri noto'g'ri", { facultyId: "Identifikator noto'g'ri" });
  const where = and(tutorScopeWhere(actor, perm), eq(tutors.active, true), filter.facultyId ? eq(tutors.facultyId, filter.facultyId) : undefined);
  const [agg] = await db
    .select({
      tutors: sql<number>`count(*)::int`,
      faculties: sql<number>`count(distinct ${tutors.facultyId})::int`,
      linked: sql<number>`(count(*) filter (where ${studentCount} > 0))::int`,
      students: sql<number>`coalesce(sum(${studentCount}), 0)::int`,
      avgLoad: sql<number | null>`round((avg(${studentCount}) filter (where ${studentCount} > 0))::numeric, 1)`,
      over: sql<number>`(count(*) filter (where ${studentCount} > ${tutors.normMax}))::int`,
      under: sql<number>`(count(*) filter (where ${studentCount} > 0 and ${studentCount} < ${tutors.normMin}))::int`,
      token: sql<number>`(count(*) filter (where ${hasHemisToken}))::int`,
    })
    .from(tutors)
    .where(where);
  const ids = db.select({ id: tutors.id }).from(tutors).where(where);
  const red = await db.execute(sql`
    select (select exists (select 1 from student_risk_scores)) as computed,
           (select count(*)::int from (
              select s.group_id
                from tutor_students ts join students s on s.id = ts.student_id and s.hemis_active
                left join student_risk_scores r on r.student_id = s.id
               where ts.valid_to is null and s.group_id is not null and ts.tutor_id in (${ids})
               group by s.group_id
              having (count(*) filter (where r.level = 'high'))::numeric / count(*) >= 0.15) g) as red`);
  const rr = (Array.isArray(red) ? red : ((red as { rows?: Record<string, unknown>[] }).rows ?? []))[0] as Record<string, unknown> | undefined;
  const linked = Number(agg?.linked ?? 0);
  const computed = rr?.computed === true;
  return {
    tutors: Number(agg?.tutors ?? 0),
    faculties: Number(agg?.faculties ?? 0),
    linkedTutors: linked,
    students: Number(agg?.students ?? 0),
    avgLoad: linked ? Number(agg?.avgLoad) : null,
    overloaded: Number(agg?.over ?? 0),
    underloaded: Number(agg?.under ?? 0),
    withHemisToken: Number(agg?.token ?? 0),
    redGroups: computed ? Number(rr?.red ?? 0) : null,
    reasons: { ...(linked ? {} : { avgLoad: "no_tutor_links" as const }), ...(computed ? {} : { redGroups: "not_computed" as const }) },
  };
}

/** Scope ichidagi tyutor yoki 404. */
export async function getTutor(actor: Actor, id: string, perm: Permission = "tutors.read"): Promise<TutorDto> {
  requirePermission(actor, perm);
  const tid = assertUuid(id);
  const [row] = await base()
    .where(and(eq(tutors.id, tid), tutorScopeWhere(actor, perm)))
    .limit(1);
  if (!row) throw new NotFoundError();
  return toDto(row as Row);
}

const STRICT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * S-W4-02 / I-W401: yengil scope tekshiruvi (`getTutor` bilan bir xil shart, og'ir ustunlarsiz) — `/tutors/[id]/layout.tsx`
 * uni oqimdan OLDIN chaqiradi, shunda begona/mavjud bo'lmagan tyutor sahifasi HTTP 404 bilan qaytadi.
 */
export async function tutorVisible(actor: Actor, id: string, perm: Permission = "tutors.read"): Promise<boolean> {
  requirePermission(actor, perm);
  if (!STRICT_UUID.test(id)) return false;
  const [row] = await db
    .select({ id: tutors.id })
    .from(tutors)
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .where(and(eq(tutors.id, id), tutorScopeWhere(actor, perm)))
    .limit(1);
  return !!row;
}

export async function listTutorGroups(actor: Actor, tutorId: string) {
  const t = await getTutor(actor, tutorId);
  const rows = await db
    .select({
      id: tutorGroups.id,
      groupId: groups.id,
      name: groups.name,
      specialtyName: groups.specialtyName,
      levelCode: groups.levelCode,
      educationYear: tutorGroups.educationYear,
      source: tutorGroups.source,
      validFrom: tutorGroups.validFrom,
      studentCount: sql<number>`(select count(*)::int from students s where s.group_id = ${groups.id} and s.hemis_active)`,
    })
    .from(tutorGroups)
    .innerJoin(groups, eq(groups.id, tutorGroups.groupId))
    .where(and(eq(tutorGroups.tutorId, t.id), isNull(tutorGroups.validTo)))
    .orderBy(asc(groups.name));
  return rows.map((r) => ({ ...r, studentCount: Number(r.studentCount) }));
}

export const PatchTutorInput = z
  .object({
    /** Optimistik qulf: oxirgi o'qilgan `updatedAt` (tutors jadvalida `version` yo'q — B1 ga so'rov). */
    updatedAt: z.string().datetime({ offset: true }),
    normMin: z.number().int().min(0).max(1000).optional(),
    normMax: z.number().int().min(0).max(1000).optional(),
    kpiParticipant: z.boolean().optional(),
    active: z.boolean().optional(),
  })
  .strict();
export type PatchTutorInput = z.infer<typeof PatchTutorInput>;

export async function patchTutor(actor: Actor, id: string, input: PatchTutorInput, meta: RequestMeta = {}): Promise<TutorDto> {
  requirePermission(actor, "tutors.manage");
  const cur = await getTutor(actor, id, "tutors.manage");
  if (new Date(input.updatedAt).getTime() !== new Date(cur.updatedAt).getTime()) {
    throw new ConflictError(undefined, { currentUpdatedAt: cur.updatedAt });
  }
  const normMin = input.normMin ?? cur.normMin;
  const normMax = input.normMax ?? cur.normMax;
  if (normMin > normMax) throw new ValidationError(undefined, { normMin: "Me'yor minimumi maksimumdan katta bo'lmasin" });
  const set = { normMin, normMax, kpiParticipant: input.kpiParticipant ?? cur.kpiParticipant, active: input.active ?? cur.active, updatedAt: new Date() };
  const upd = await db
    .update(tutors)
    .set(set)
    .where(and(eq(tutors.id, cur.id), sql`date_trunc('milliseconds', ${tutors.updatedAt}) = ${cur.updatedAt}::timestamptz`))
    .returning({ id: tutors.id });
  if (!upd.length) throw new ConflictError();
  const pick = (t: TutorDto) => ({ normMin: t.normMin, normMax: t.normMax, kpiParticipant: t.kpiParticipant, active: t.active });
  const next = await getTutor(actor, cur.id, "tutors.manage");
  await audit(actor, { action: "tutor.update", entity: "tutor", entityId: cur.id, facultyId: cur.facultyId, before: pick(cur), after: pick(next) }, meta);
  return next;
}

export const AssignGroupInput = z
  .object({
    groupId: zId,
    /** `2026-2027`. */
    educationYear: z.string().regex(/^\d{4}-\d{4}$/, "Format: 2026-2027"),
    validFrom: zDate.optional(),
  })
  .strict();
export type AssignGroupInput = z.infer<typeof AssignGroupInput>;

/** Qo'lda guruh biriktirish (`source=manual`). Talaba biriktirishlari (`tutor_students`) — B1 sync qoidasi bo'yicha. */
export async function assignTutorGroup(actor: Actor, tutorId: string, input: AssignGroupInput, meta: RequestMeta = {}) {
  requirePermission(actor, "tutors.manage");
  const t = await getTutor(actor, tutorId, "tutors.manage");
  const [g] = await db.select({ id: groups.id }).from(groups).where(eq(groups.id, input.groupId)).limit(1);
  if (!g) throw new ValidationError(undefined, { groupId: "Guruh topilmadi" });
  const [dup] = await db
    .select({ id: tutorGroups.id })
    .from(tutorGroups)
    .where(and(eq(tutorGroups.tutorId, t.id), eq(tutorGroups.groupId, g.id), eq(tutorGroups.educationYear, input.educationYear), isNull(tutorGroups.validTo)))
    .limit(1);
  if (dup) throw new ConflictError("Guruh bu tyutorga allaqachon biriktirilgan");
  const [row] = await db
    .insert(tutorGroups)
    .values({ tutorId: t.id, groupId: g.id, educationYear: input.educationYear, source: "manual", validFrom: input.validFrom ?? tashkentDate() })
    .returning();
  await audit(actor, { action: "tutor.group.assign", entity: "tutor", entityId: t.id, facultyId: t.facultyId, after: { groupId: g.id, educationYear: input.educationYear } }, meta);
  return { id: row.id, groupId: row.groupId, educationYear: row.educationYear, source: row.source, validFrom: row.validFrom };
}
