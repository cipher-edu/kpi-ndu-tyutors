/**
 * B3 · Dashboard tablari (ARCH §9.2, D-44): `/dashboard/{rating,risk,social,tutor-kpi}` — FAQAT lokal baza, HEMIS chaqirilmaydi.
 * Manba yo'q bloklar → `{ value: null, reason }` (reasons.ts, SOURCE-MAP §7). Scope: `dashboard.read` (fakultet → faqat o'zi).
 *
 *  - rating: `students.gpa` (D-65d: 5 ballik, `<= 0` → baholanmagan; `student_academic` bo'lsa u ustun — student-gpa-list > avg_gpa),
 *    toifalar `app_settings.rating.gpa_bands` (standart: a'lo ≥ 4.5, yaxshi ≥ 3.5, qoniqarli ≥ 3.0, past < 3.0).
 *  - risk: `student_risk_scores` (risk:score). Bo'sh → `not_computed`.
 *  - social: ijtimoiy himoya toifalari (`social_category_code` + h_social_category, real); ijtimoiy faollik (T4) → Tutor API sababi.
 *  - tutor-kpi: faol KPI modeli yo'q → `module_not_configured`; ishtirokchilar — ochiq davr `kpi_participants`, davr yo'q → faol tyutorlar (I-QX02).
 */
import "server-only";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { appSettings } from "../../db/schema/settings";
import { students } from "../../db/schema/students";
import { parseInput, zId } from "../http/validation";
import type { Actor } from "../http/service";
import { tutorScopeWhere } from "../org";
import { requirePermission, resolveScope } from "../rbac";
import { labelsOf, socialMap, SOCIAL_KEYS, type SocialKey } from "./labels";
import { studentFilter } from "./overview-real";
import { effectiveGpaSql } from "./academic";
import { have, lastSuccessAt, missing, tableHasRows, tutorApiCoverage, tutorApiReason, type ReasonCode, type SourceInfo, type Sourced } from "./reasons";

const PERM = "dashboard.read" as const;

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}
const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

/** Umumiy filtrlar: fakultet (dekan — qulflangan scope baribir qo'llanadi), kurs (h_course kodi). */
const BaseQuery = z.object({
  faculty: zId.optional(),
  course: z.string().trim().regex(/^\d{1,3}$/, "Kurs kodi noto'g'ri").optional(),
});
const Paging = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  size: z.coerce.number().int().min(1).max(200).default(50),
  q: z.string().trim().max(100).optional(),
});

function input(sp: URLSearchParams | Record<string, string | undefined>): Record<string, string | undefined> {
  return sp instanceof URLSearchParams ? Object.fromEntries(sp) : sp;
}

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

// ───────────────────────── Rating ─────────────────────────

export const RatingQuery = BaseQuery.merge(Paging).extend({
  band: z.enum(["excellent", "good", "satisfactory", "low", "ungraded"]).optional(),
  sort: z.enum(["-gpa", "gpa", "fullName"]).default("-gpa"),
});

export type GpaBands = { excellent: number; good: number; satisfactory: number };
export const DEFAULT_GPA_BANDS: GpaBands = { excellent: 4.5, good: 3.5, satisfactory: 3.0 };

export async function gpaBands(): Promise<GpaBands> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "rating.gpa_bands")).limit(1);
  const v = (row?.value ?? {}) as Partial<Record<keyof GpaBands, unknown>>;
  const pick = (k: keyof GpaBands) => (typeof v[k] === "number" && (v[k] as number) > 0 && (v[k] as number) <= 5 ? (v[k] as number) : DEFAULT_GPA_BANDS[k]);
  const b = { excellent: pick("excellent"), good: pick("good"), satisfactory: pick("satisfactory") };
  return b.excellent > b.good && b.good > b.satisfactory ? b : DEFAULT_GPA_BANDS;
}

/**
 * GPA ifodasi — YAGONA manba (I-QW03, `academic.ts` `effectiveGpaSql`): GPA'li eng so'nggi student-gpa-list yili,
 * bo'lmasa `students.gpa`; `<= 0` → NULL. Lateral — har talaba uchun bir marta hisoblanadi. `sa` — join aliasi.
 */
async function gpaSource(): Promise<{ join: SQL; expr: SQL; source: "student_gpa" | "student_list" }> {
  const hasAcademic = await tableHasRows("student_academic");
  return {
    join: sql`left join lateral (select ${effectiveGpaSql(sql`"students"."id"`, sql`"students"."gpa"`)} as g) sa on true`,
    expr: sql`sa.g`,
    source: hasAcademic ? "student_gpa" : "student_list",
  };
}

export async function getDashboardRating(actor: Actor, sp: URLSearchParams | Record<string, string | undefined> = {}) {
  requirePermission(actor, PERM);
  const q = parseInput(RatingQuery, input(sp));
  const where = and(studentFilter(actor, PERM, { facultyId: q.faculty, course: q.course }), eq(students.hemisActive, true)) ?? sql`true`;
  const [bands, g, synced] = await Promise.all([gpaBands(), gpaSource(), lastSuccessAt(["students", "student_gpa"])]);
  const gpa = sql`(${g.expr})`;
  const bandExpr = sql`case when ${gpa} is null then 'ungraded' when ${gpa} >= ${bands.excellent} then 'excellent' when ${gpa} >= ${bands.good} then 'good' when ${gpa} >= ${bands.satisfactory} then 'satisfactory' else 'low' end`;
  const from = sql`from students left join groups on groups.id = ${students.groupId} left join departments on departments.id = ${students.facultyId} ${g.join}`;

  const [cardsRes, histRes, facRes] = await Promise.all([
    db.execute(sql`
      select count(*)::int as total,
             count(${gpa})::int as graded,
             round(avg(${gpa})::numeric, 2) as avg,
             (count(*) filter (where ${bandExpr} = 'excellent'))::int as excellent,
             (count(*) filter (where ${bandExpr} = 'good'))::int as good,
             (count(*) filter (where ${bandExpr} = 'satisfactory'))::int as satisfactory,
             (count(*) filter (where ${bandExpr} = 'low'))::int as low,
             (count(*) filter (where ${bandExpr} = 'ungraded'))::int as ungraded
        ${from} where ${where}`),
    // 0,1 qadamli histogramma (2,0–5,0; chetdagilar 2,0 / 5,0 ga qisiladi)
    db.execute(sql`
      select least(greatest(floor(${gpa} * 10) / 10, 2.0), 5.0)::numeric(3,1)::text as bin, count(*)::int as c
        ${from} where ${where} and ${gpa} is not null group by 1 order by 1`),
    db.execute(sql`
      select ${students.facultyId} as id, departments.name->>'uz' as name, round(avg(${gpa})::numeric, 2) as avg, count(${gpa})::int as graded
        ${from} where ${where} group by 1, 2 having count(${gpa}) > 0 order by 3 desc`),
  ]);
  const c = rowsOf(cardsRes)[0] ?? {};
  const graded = n(c.graded);

  // O'rin (rank) — butun scope bo'yicha (filtr/qidiruvdan oldin), "5=" uchun teng GPA'larga bir xil o'rin.
  const xw: SQL[] = [sql`true`];
  if (q.band) xw.push(sql`x.band = ${q.band}`);
  if (q.q) xw.push(sql`x.full_name ilike ${like(q.q)}`);
  const order = q.sort === "fullName" ? sql`x.full_name asc, x.id` : q.sort === "gpa" ? sql`x.gpa asc nulls last, x.full_name, x.id` : sql`x.gpa desc nulls last, x.full_name, x.id`;
  const ranked = sql`(select ${students.id} as id, ${students.fullName} as full_name, groups.name as group_name, departments.name->>'uz' as faculty_name,
             ${students.levelCode} as level_code, ${gpa} as gpa, ${bandExpr} as band,
             case when ${gpa} is null then null else rank() over (order by ${gpa} desc nulls last) end as rank
        ${from} where ${where}) x`;
  const [itemsRes, totalRes] = await Promise.all([
    db.execute(sql`select * from ${ranked} where ${sql.join(xw, sql` and `)} order by ${order} limit ${q.size} offset ${(q.page - 1) * q.size}`),
    db.execute(sql`select count(*)::int as c from ${ranked} where ${sql.join(xw, sql` and `)}`),
  ]);
  const items = rowsOf(itemsRes);
  const courseNames = await labelsOf("h_course", items.map((r) => r.level_code as string | null));
  const scopeGlobal = resolveScope(actor, PERM).kind === "all";

  return {
    asOf: synced.student_gpa ?? synced.students ?? null,
    source: g.source,
    bands,
    cards: {
      total: n(c.total),
      graded,
      avgGpa: c.avg == null ? null : Number(c.avg),
      excellent: { count: n(c.excellent), pct: pct(n(c.excellent), graded) },
      good: { count: n(c.good), pct: pct(n(c.good), graded) },
      satisfactory: { count: n(c.satisfactory), pct: pct(n(c.satisfactory), graded) },
      low: { count: n(c.low), pct: pct(n(c.low), graded) },
      ungraded: n(c.ungraded),
    },
    histogram: rowsOf(histRes).map((r) => ({ from: Number(r.bin), count: n(r.c) })),
    facultyAvg: rowsOf(facRes).map((r) => ({ facultyId: (r.id as string | null) ?? null, name: (r.name as string | null) ?? "Fakultet ko'rsatilmagan", avg: Number(r.avg), graded: n(r.graded) })),
    universityAvg: scopeGlobal && c.avg != null ? Number(c.avg) : null,
    items: items.map((r) => ({
      id: String(r.id),
      fullName: String(r.full_name),
      groupName: (r.group_name as string | null) ?? null,
      facultyName: (r.faculty_name as string | null) ?? null,
      course: r.level_code ? (courseNames.get(String(r.level_code)) ?? String(r.level_code)) : null,
      gpa: r.gpa == null ? null : Number(r.gpa),
      band: String(r.band) as "excellent" | "good" | "satisfactory" | "low" | "ungraded",
      rank: r.rank == null ? null : Number(r.rank),
    })),
    page: q.page,
    size: q.size,
    total: n(rowsOf(totalRes)[0]?.c),
    reasons: {
      ...(graded ? {} : { gpa: "not_synced" as ReasonCode }),
      languageCert: "not_synced" as ReasonCode,
    },
  };
}

// ───────────────────────── Risk ─────────────────────────

export const RiskQuery = BaseQuery.merge(Paging).extend({
  level: z.enum(["high", "medium", "stable", "critical"]).optional(),
});

export async function getDashboardRisk(actor: Actor, sp: URLSearchParams | Record<string, string | undefined> = {}) {
  requirePermission(actor, PERM);
  const q = parseInput(RiskQuery, input(sp));
  const where = and(studentFilter(actor, PERM, { facultyId: q.faculty, course: q.course }), eq(students.hemisActive, true)) ?? sql`true`;
  const [cardsRes, [computed]] = await Promise.all([
    db.execute(sql`
      select count(r.student_id)::int as n,
             (count(*) filter (where r.level = 'high'))::int as high,
             (count(*) filter (where r.level = 'medium'))::int as medium,
             (count(*) filter (where r.level = 'stable'))::int as stable,
             (count(*) filter (where r.critical))::int as critical,
             max(r.computed_at) as computed_at
        from students join student_risk_scores r on r.student_id = ${students.id} where ${where}`),
    db.execute(sql`select exists (select 1 from student_risk_scores) as ok`).then(rowsOf),
  ]);
  const c = rowsOf(cardsRes)[0] ?? {};
  if (!computed?.ok) {
    return {
      asOf: null,
      cards: missing<{ high: number; medium: number; stable: number; critical: number }>("not_computed"),
      items: [],
      page: q.page,
      size: q.size,
      total: 0,
      reasons: { risk: "not_computed" as ReasonCode },
    };
  }
  const lw: SQL[] = [where];
  if (q.level === "critical") lw.push(sql`r.critical`);
  else if (q.level) lw.push(sql`r.level = ${q.level}`);
  if (q.q) lw.push(sql`${students.fullName} ilike ${like(q.q)}`);
  const from = sql`from students join student_risk_scores r on r.student_id = ${students.id}
    left join groups on groups.id = ${students.groupId} left join departments on departments.id = ${students.facultyId}
    left join tutor_students ts on ts.student_id = ${students.id} and ts.valid_to is null
    left join tutors t on t.id = ts.tutor_id left join employees e on e.id = t.employee_id`;
  const [items, total] = await Promise.all([
    db
      .execute(sql`
      select ${students.id} as id, ${students.fullName} as full_name, groups.name as group_name, departments.name->>'uz' as faculty_name,
             ${students.levelCode} as level_code, e.full_name as tutor_name, r.score, r.level, r.critical, r.reasons
        ${from} where ${sql.join(lw, sql` and `)} order by r.score desc, ${students.fullName}, ${students.id}
        limit ${q.size} offset ${(q.page - 1) * q.size}`)
      .then(rowsOf),
    db.execute(sql`select count(*)::int as c ${from} where ${sql.join(lw, sql` and `)}`).then(rowsOf),
  ]);
  return {
    asOf: c.computed_at ? new Date(String(c.computed_at)).toISOString() : null,
    cards: have({ high: n(c.high), medium: n(c.medium), stable: n(c.stable), critical: n(c.critical) }),
    items: items.map((r) => ({
      id: String(r.id),
      fullName: String(r.full_name),
      groupName: (r.group_name as string | null) ?? null,
      facultyName: (r.faculty_name as string | null) ?? null,
      levelCode: (r.level_code as string | null) ?? null,
      tutorName: (r.tutor_name as string | null) ?? null,
      score: n(r.score),
      level: String(r.level),
      critical: r.critical === true,
      reasons: Array.isArray(r.reasons) ? (r.reasons as string[]) : [],
    })),
    page: q.page,
    size: q.size,
    total: n(total[0]?.c),
    reasons: {} as Record<string, ReasonCode>,
  };
}

// ───────────────────────── Social ─────────────────────────

export async function getDashboardSocial(actor: Actor, sp: URLSearchParams | Record<string, string | undefined> = {}) {
  requirePermission(actor, PERM);
  const q = parseInput(BaseQuery, input(sp));
  const where = and(studentFilter(actor, PERM, { facultyId: q.faculty, course: q.course }), eq(students.hemisActive, true));
  const [map, byCode, tutorApi, [apps], synced] = await Promise.all([
    socialMap(),
    db
      .select({ code: students.socialCategoryCode, count: sql<number>`count(*)::int` })
      .from(students)
      .where(where)
      .groupBy(students.socialCategoryCode),
    tutorApiCoverage(and(tutorScopeWhere(actor, PERM), q.faculty ? sql`tutors.faculty_id = ${q.faculty}` : undefined)),
    db.execute(sql`select count(*)::int as c from social_applications`).then(rowsOf),
    lastSuccessAt(["students"]),
  ]);
  const protection = Object.fromEntries(SOCIAL_KEYS.map((k) => [k, 0])) as Record<SocialKey, number>;
  let total = 0;
  for (const r of byCode) {
    total += Number(r.count);
    const k = r.code ? map.get(r.code) : undefined;
    if (k) protection[k] += Number(r.count);
  }
  const names = await labelsOf("h_social_category", byCode.map((r) => r.code));
  const apiReason = tutorApiReason(tutorApi);
  const activityReason: ReasonCode | null = n(apps?.c) === 0 ? (apiReason ?? "not_synced") : null;
  return {
    asOf: synced.students ?? null,
    students: total,
    /** Ijtimoiy himoya (HEMIS socialCategory) — real; kalit mapping `app_settings.social_map` yoki klassifikator nomi. */
    protection: map.size ? have(protection) : missing<Record<SocialKey, number>>("mapping_missing"),
    /** I-QW07: HEMIS klassifikatorida mos kodi yo'q toifalar — soni 0 emas, "HEMIS bu maydonni bermaydi". */
    absent: SOCIAL_KEYS.filter((k) => map.size > 0 && ![...map.values()].includes(k)),
    categories: byCode
      .map((r) => ({ key: r.code ?? "none", label: r.code ? (names.get(r.code) ?? `Kod ${r.code}`) : "Ko'rsatilmagan", value: Number(r.count) }))
      .sort((a, b) => b.value - a.value),
    /** Ijtimoiy faollik (11 yo'nalish, arizalar) — faqat Tutor API (T4). */
    activity: activityReason ? missing<{ applications: number }>(activityReason) : have({ applications: n(apps?.c) }),
    coverage: { tutorApi: tutorApi.connected, totalTutors: tutorApi.totalTutors },
    reasons: activityReason ? { activity: activityReason } : ({} as Record<string, ReasonCode>),
  };
}

// ───────────────────────── Tutor KPI ─────────────────────────

export async function getDashboardTutorKpi(actor: Actor, sp: URLSearchParams | Record<string, string | undefined> = {}) {
  requirePermission(actor, PERM);
  requirePermission(actor, "kpi.read");
  const q = parseInput(BaseQuery.extend({ periodId: zId.optional() }), input(sp));
  const tw = and(tutorScopeWhere(actor, "kpi.read"), sql`tutors.active`, q.faculty ? sql`tutors.faculty_id = ${q.faculty}` : undefined) ?? sql`true`;
  const [r] = await db.execute(sql`select count(*)::int as tutors from tutors where ${tw}`).then(rowsOf);
  const tutorsN = n(r?.tutors);
  // I-QX02: yagona manba — ochiq davr bo'lsa `kpi_participants` (davr ro'yxati), aks holda faol tyutorlar (yorliqda aniq).
  const [model] = await db.execute(sql`select id from kpi_models where is_active and deleted_at is null limit 1`).then(rowsOf);
  const [period] = await db
    .execute(
      sql`select id, name from kpi_periods
           where deleted_at is null and ${q.periodId ? sql`id = ${q.periodId}` : sql`status in ('open', 'review')`}
           order by (current_date between starts_on and ends_on) desc, (kind = 'quarter') desc, starts_on desc
           limit 1`,
    )
    .then(rowsOf);
  let participants = tutorsN;
  let computed = 0;
  if (period) {
    const [p] = await db
      .execute(
        sql`select (select count(*)::int from kpi_participants kp join tutors on tutors.id = kp.tutor_id where kp.period_id = ${period.id} and kp.included and ${tw}) as participants,
                   (select count(*)::int from kpi_results kr join tutors on tutors.id = kr.tutor_id where kr.period_id = ${period.id} and ${tw}) as computed`,
      )
      .then(rowsOf);
    participants = n(p?.participants);
    computed = n(p?.computed);
  }
  const reason: ReasonCode | null = !model ? "module_not_configured" : computed === 0 ? "not_computed" : null;
  return {
    asOf: null,
    tutors: tutorsN,
    participants,
    /** `period` — ishtirokchilar shu davr ro'yxatidan; `active_tutors` — ochiq davr yo'q, faol tyutorlar soni. */
    participantsSource: (period ? "period" : "active_tutors") as "period" | "active_tutors",
    period: period ? { id: String(period.id), name: String(period.name) } : null,
    results: reason ? missing<{ computed: number }>(reason) : have({ computed }),
    reasons: reason ? { results: reason } : ({} as Record<string, ReasonCode>),
  };
}

/** Dashboard API `meta.sources` uchun: talabalar sinxroni holati. */
export async function studentsSource(): Promise<SourceInfo> {
  const s = await lastSuccessAt(["students"]);
  return { key: "students", label: "HEMIS student-list", asOf: s.students ?? null, reason: s.students ? null : "not_synced" };
}

// Tiplar (F2 uchun)
export type DashboardRatingDto = Awaited<ReturnType<typeof getDashboardRating>>;
export type DashboardRiskDto = Awaited<ReturnType<typeof getDashboardRisk>>;
export type DashboardSocialDto = Awaited<ReturnType<typeof getDashboardSocial>>;
export type DashboardTutorKpiDto = Awaited<ReturnType<typeof getDashboardTutorKpi>>;
export type { Sourced };
