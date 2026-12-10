/**
 * Tyutorning biriktirilgan talabalari kesimida tashrif holati (`/visits` drawer va tyutor rejimi).
 * Filtr `status`: `visited` — oynada shu tyutor kamida bir marta tashrif etgan; `not_visited` — etmagan; `all` — hammasi.
 * Tashrif etilganlar uchun oynadagi OXIRGI tashrif tafsiloti (vaqt, turi, natija/izoh, joylashuv, tyutor);
 * etilmaganlar uchun — umuman oxirgi tashrif (har qanday tyutor) va undan beri o'tgan kunlar.
 * Qamrov ta'rifi `visitsByTutor` bilan bir xil: faol biriktirish (`valid_to is null`) + shu tyutorning oynadagi tashrifi.
 */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../../db/client";
import { getTutor } from "../org";
import { requirePermission } from "../rbac";
import type { Actor } from "../http/service";

export const STUDENT_VISIT_STATUSES = ["all", "visited", "not_visited"] as const;
export type StudentVisitStatus = (typeof STUDENT_VISIT_STATUSES)[number];

export type StudentVisitInfo = {
  visitedAt: string;
  kind: string;
  tutorName: string;
  result: string | null;
  note: string | null;
  hasGeo: boolean;
  source: string;
};

export type TutorStudentVisitRow = {
  studentId: string;
  fullName: string;
  groupName: string | null;
  /** Oynada shu tyutor tomonidan tashrif etilganmi. */
  visited: boolean;
  /** Oynadagi tashriflar soni (shu tyutor). */
  windowVisits: number;
  /** Tashrif etilgan: oynadagi oxirgi tashrif; etilmagan: umuman oxirgi tashrif (bo'lmasa null). */
  lastVisit: StudentVisitInfo | null;
  /** Oxirgi tashrifdan beri to'liq kunlar (tashrif yo'q → null). */
  daysSinceLast: number | null;
};

export type TutorStudentVisits = {
  tutorId: string;
  tutorName: string;
  counts: { all: number; visited: number; notVisited: number };
  rows: TutorStudentVisitRow[];
};

type Raw = {
  student_id: string;
  full_name: string;
  group_name: string | null;
  window_visits: number;
  w_at: string | Date | null;
  w_kind: string | null;
  w_tutor: string | null;
  w_result: string | null;
  w_note: string | null;
  w_geo: boolean | null;
  w_source: string | null;
  a_at: string | Date | null;
  a_kind: string | null;
  a_tutor: string | null;
  a_result: string | null;
  a_note: string | null;
  a_geo: boolean | null;
  a_source: string | null;
};

const iso = (v: string | Date) => (v instanceof Date ? v : new Date(v)).toISOString();

function info(at: string | Date | null, kind: string | null, tutor: string | null, result: string | null, note: string | null, geo: boolean | null, source: string | null): StudentVisitInfo | null {
  if (!at) return null;
  return { visitedAt: iso(at), kind: kind ?? "other", tutorName: tutor ?? "—", result, note, hasGeo: geo === true, source: source ?? "erp" };
}

/** Tyutorning faol biriktirilgan talabalari va ularning tashrif holati (oyna bo'yicha). Scope — `getTutor` (aks holda 404). */
export async function tutorStudentVisits(actor: Actor, tutorId: string, window: { from: Date; to: Date }, status: StudentVisitStatus = "all", now = new Date()): Promise<TutorStudentVisits> {
  requirePermission(actor, "visits.read");
  const t = await getTutor(actor, tutorId, "visits.read");
  const res = await db.execute(sql`
    select s.id as student_id, s.full_name, g.name as group_name,
      coalesce(wc.n, 0)::int as window_visits,
      w.visited_at as w_at, w.kind as w_kind, w.tutor_name as w_tutor, w.result as w_result, w.note as w_note, w.has_geo as w_geo, w.source as w_source,
      a.visited_at as a_at, a.kind as a_kind, a.tutor_name as a_tutor, a.result as a_result, a.note as a_note, a.has_geo as a_geo, a.source as a_source
    from tutor_students ts
    join students s on s.id = ts.student_id
    left join groups g on g.id = s.group_id
    left join lateral (
      select count(*)::int as n from visits v
      where v.student_id = s.id and v.tutor_id = ${t.id} and v.deleted_at is null and v.visited_at between ${window.from} and ${window.to}
    ) wc on true
    left join lateral (
      select v.visited_at, v.kind, e.full_name as tutor_name, v.result, v.note, (v.geo_lat is not null and v.geo_lng is not null) as has_geo, v.source
      from visits v join tutors tt on tt.id = v.tutor_id join employees e on e.id = tt.employee_id
      where v.student_id = s.id and v.tutor_id = ${t.id} and v.deleted_at is null and v.visited_at between ${window.from} and ${window.to}
      order by v.visited_at desc, v.id desc limit 1
    ) w on true
    left join lateral (
      select v.visited_at, v.kind, e.full_name as tutor_name, v.result, v.note, (v.geo_lat is not null and v.geo_lng is not null) as has_geo, v.source
      from visits v join tutors tt on tt.id = v.tutor_id join employees e on e.id = tt.employee_id
      where v.student_id = s.id and v.deleted_at is null and v.visited_at <= ${window.to}
      order by v.visited_at desc, v.id desc limit 1
    ) a on true
    where ts.tutor_id = ${t.id} and ts.valid_to is null
    order by s.full_name asc, s.id asc
  `);
  const raw = (Array.isArray(res) ? res : ((res as { rows?: unknown }).rows ?? [])) as Raw[];
  const all: TutorStudentVisitRow[] = raw.map((r) => {
    const visited = Number(r.window_visits) > 0;
    const last = visited ? info(r.w_at, r.w_kind, r.w_tutor, r.w_result, r.w_note, r.w_geo, r.w_source) : info(r.a_at, r.a_kind, r.a_tutor, r.a_result, r.a_note, r.a_geo, r.a_source);
    const daysSinceLast = last ? Math.max(0, Math.floor((now.getTime() - new Date(last.visitedAt).getTime()) / 86_400_000)) : null;
    return { studentId: r.student_id, fullName: r.full_name, groupName: r.group_name, visited, windowVisits: Number(r.window_visits), lastVisit: last, daysSinceLast };
  });
  const visitedN = all.filter((r) => r.visited).length;
  const rows = status === "visited" ? all.filter((r) => r.visited) : status === "not_visited" ? all.filter((r) => !r.visited) : all;
  if (status === "visited") rows.sort((a, b) => (b.lastVisit?.visitedAt ?? "").localeCompare(a.lastVisit?.visitedAt ?? ""));
  // Etilmaganlar: avval hech qachon tashrif etilmaganlar, keyin eng uzoq vaqt o'tganlar.
  const gap = (r: TutorStudentVisitRow) => (r.daysSinceLast == null ? Number.MAX_SAFE_INTEGER : r.daysSinceLast);
  if (status === "not_visited") rows.sort((a, b) => gap(b) - gap(a) || a.fullName.localeCompare(b.fullName, "uz"));
  return { tutorId: t.id, tutorName: t.fullName, counts: { all: all.length, visited: visitedN, notVisited: all.length - visitedN }, rows };
}
