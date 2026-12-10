/**
 * B3 · Tyutor kabineti `GET /api/v1/me` (SOURCE-MAP §4.9, ARCH §9.2: `/me` = o'z `tutorId` bo'yicha `/tutors/:id*`, scope `self`).
 * Bitta javobda kabinet kartalari — hammasi lokal real ma'lumot; manbasiz bloklar `{ value: null, reason }`:
 *  - talabalar/guruhlar — `tutor_students`/`tutor_groups` (biriktirish yo'q → `no_tutor_links`);
 *  - tashrif qamrovi (o'quv yili boshidan, DQ-09), oxirgi tashrif — ERP `visits`;
 *  - GPA (D-65d), risk (risk:score), KPI (modul yo'q), vazifalar (Tutor API T3).
 * Tyutor bo'lmagan foydalanuvchi → 404 (kabinet yo'q).
 */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../../db/client";
import { NotFoundError } from "../http/errors";
import { academicYearStart, type Actor } from "../http/service";
import { effectiveGpaSql, LOW_GPA } from "../monitoring/academic";
import type { ReasonCode } from "../monitoring/reasons";
import { requirePermission } from "../rbac";
import { getTutor, listTutorGroups } from "./tutors";

type Sourced<T> = { value: T; reason: null } | { value: null; reason: ReasonCode };
const have = <T>(value: T): Sourced<T> => ({ value, reason: null });
const missing = <T>(reason: ReasonCode): Sourced<T> => ({ value: null, reason });

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}
const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

export async function getMySummary(actor: Actor, now = new Date()) {
  requirePermission(actor, "tutors.read");
  if (!actor.tutorId) throw new NotFoundError("Tyutor kabineti topilmadi");
  const tutor = await getTutor(actor, actor.tutorId);
  const since = academicYearStart(now).toISOString();
  const [groups, agg, token] = await Promise.all([
    listTutorGroups(actor, tutor.id),
    db
      .execute(
        sql`select count(*)::int as students,
                 count(sg.g)::int as graded,
                 round(avg(sg.g)::numeric, 2) as avg_gpa,
                 (count(*) filter (where sg.g < ${LOW_GPA}))::int as low_gpa,
                 (count(*) filter (where exists (select 1 from visits v where v.student_id = s.id and v.deleted_at is null and v.visited_at >= ${since}::timestamptz)))::int as visited,
                 (select count(*)::int from visits v where v.tutor_id = ${tutor.id} and v.deleted_at is null and v.visited_at >= ${since}::timestamptz) as visits,
                 (select max(v.visited_at) from visits v where v.tutor_id = ${tutor.id} and v.deleted_at is null) as last_visit,
                 (select count(*)::int from student_risk_scores r join tutor_students t2 on t2.student_id = r.student_id and t2.valid_to is null where t2.tutor_id = ${tutor.id}) as risk_n,
                 (select count(*)::int from student_risk_scores r join tutor_students t2 on t2.student_id = r.student_id and t2.valid_to is null where t2.tutor_id = ${tutor.id} and r.level = 'high') as risk_high,
                 (select count(*)::int from student_risk_scores r join tutor_students t2 on t2.student_id = r.student_id and t2.valid_to is null where t2.tutor_id = ${tutor.id} and r.level = 'medium') as risk_medium,
                 (select count(*)::int from student_risk_scores r join tutor_students t2 on t2.student_id = r.student_id and t2.valid_to is null where t2.tutor_id = ${tutor.id} and r.critical) as risk_critical
            from tutor_students ts join students s on s.id = ts.student_id and s.hemis_active
            left join lateral (select ${effectiveGpaSql(sql`s.id`, sql`s.gpa`)} as g) sg on true
           where ts.tutor_id = ${tutor.id} and ts.valid_to is null`,
      )
      .then((r) => rowsOf(r)[0] ?? {}),
    actor.userId
      ? db.execute(sql`select expires_at from hemis_tutor_tokens where user_id = ${actor.userId} limit 1`).then((r) => rowsOf(r)[0] ?? null)
      : Promise.resolve(null),
  ]);
  const students = n(agg.students);
  const visited = n(agg.visited);
  const linked = students > 0;
  const riskN = n(agg.risk_n);

  return {
    tutor,
    groups,
    students: linked ? have(students) : missing<number>("no_tutor_links"),
    groupCount: groups.length ? have(groups.length) : missing<number>("no_tutor_links"),
    visits: {
      since,
      total: n(agg.visits),
      lastAt: agg.last_visit ? new Date(String(agg.last_visit instanceof Date ? agg.last_visit.toISOString() : agg.last_visit)).toISOString() : null,
      coverage: linked
        ? have({ visited, assigned: students, notVisited: students - visited, pct: Math.round((visited / students) * 1000) / 10 })
        : missing<{ visited: number; assigned: number; notVisited: number; pct: number }>("no_tutor_links"),
    },
    gpa: linked && n(agg.graded) > 0 ? have({ avg: Number(agg.avg_gpa), low: n(agg.low_gpa), graded: n(agg.graded) }) : missing<{ avg: number; low: number; graded: number }>(linked ? "not_synced" : "no_tutor_links"),
    risk: riskN ? have({ high: n(agg.risk_high), medium: n(agg.risk_medium), critical: n(agg.risk_critical) }) : missing<{ high: number; medium: number; critical: number }>(linked ? "not_computed" : "no_tutor_links"),
    kpi: missing<{ total: number; category: string }>("module_not_configured"),
    /** HEMIS tyutor kabineti (Tutor API) — token bor/yo'q va muddati (token o'zi qaytmaydi). */
    hemis: { connected: !!token, expiresAt: token?.expires_at ? new Date(String(token.expires_at instanceof Date ? token.expires_at.toISOString() : token.expires_at)).toISOString() : null },
    tasks: missing<never[]>(token ? "not_synced" : "tutor_api_not_connected"),
  };
}

export type MySummaryDto = Awaited<ReturnType<typeof getMySummary>>;
