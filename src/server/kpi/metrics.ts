/**
 * K1 · Avtomatik metrikalar — FAQAT lokal real bazadan (HEMIS sinxroni yozgan jadvallar; so'rov ichida HEMIS chaqirilmaydi).
 * Davr oralig'i `[starts_on, ends_on]` (Toshkent). Manba yo'q → `null` (dvigatel: "ma'lumot yo'q"), soxta 0 emas.
 *
 *  visits.coverage_pct  = davrda ≥1 oflayn tashrif qilingan noyob talabalar / biriktirilgan talabalar × 100 (ERP `visits`, `tutor_students`)
 *  attendance.pct       = tyutor guruhlarining davrdagi kunlik qatnashish foizi, dars soni bo'yicha tortilgan (`attendance_group_daily`)
 *  academic.pass_pct    = akademik qarzi yo'q talabalar / fan ma'lumoti bor talabalar × 100 (`student_academic`, davr o'quv yili)
 */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../../db/client";

/**
 * Lokal manbasi bor metrikalar (kalit → manba). Modeldagi `auto_metric` kaliti bu ro'yxatda bo'lmasa — "manba yo'q"
 * (tizimda hali hisoblanmaydi; soxta 0 emas). Taxalluslar (656 shabloni) — aynan bir xil ta'rif, bir xil hisob.
 */
export const METRIC_SOURCES: Record<string, { label: string; source: string }> = {
  "visits.coverage_pct": { label: "Uyga tashrif qamrovi", source: "ERP tashriflari (visits) / biriktirilgan talabalar" },
  "attendance.pct": { label: "Davomat", source: "HEMIS davomat sinxroni (attendance_group_daily)" },
  "attendance.avg_pct": { label: "Davomat", source: "HEMIS davomat sinxroni (attendance_group_daily)" },
  "academic.pass_pct": { label: "Qarzsiz talabalar", source: "HEMIS o'zlashtirish sinxroni (student_academic)" },
  "academic.no_debt_pct": { label: "Qarzsiz talabalar", source: "HEMIS o'zlashtirish sinxroni (student_academic)" },
};

export function metricHasSource(key: string | null | undefined): boolean {
  return !!key && Object.prototype.hasOwnProperty.call(METRIC_SOURCES, key);
}

export type MetricValues = {
  studentCount: number;
  metrics: Record<string, number | null>;
  details: Record<string, { num?: number; den?: number }>;
};

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] => ((r as { rows?: Row[] }).rows ?? []) as Row[];
const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const r2 = (v: number) => Math.round(v * 100) / 100;

/** O'quv yili kodi (HEMIS `education_year` — boshlanish yili): sentyabrdan boshlanadi. */
export function educationYearOf(ymd: string): string {
  const [y, m] = ymd.split("-").map(Number);
  return String(m >= 9 ? y : y - 1);
}

export async function buildMetrics(tutorIds: string[], startsOn: string, endsOn: string): Promise<Map<string, MetricValues>> {
  const out = new Map<string, MetricValues>();
  for (const id of tutorIds) out.set(id, { studentCount: 0, metrics: {}, details: {} });
  if (!tutorIds.length) return out;
  const ids = sql.join(
    tutorIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const year = educationYearOf(startsOn);

  const [students, visits, attendance, academic] = await Promise.all([
    db.execute(sql`
      select ts.tutor_id, count(distinct ts.student_id)::int n
        from tutor_students ts
       where ts.tutor_id in (${ids}) and ts.valid_from <= ${endsOn}::date and (ts.valid_to is null or ts.valid_to >= ${startsOn}::date)
       group by 1`),
    db.execute(sql`
      select ts.tutor_id, count(distinct v.student_id)::int n
        from tutor_students ts
        join visits v on v.student_id = ts.student_id and v.tutor_id = ts.tutor_id
       where ts.tutor_id in (${ids}) and ts.valid_from <= ${endsOn}::date and (ts.valid_to is null or ts.valid_to >= ${startsOn}::date)
         and v.kind <> 'online'
         and v.visited_at >= (${startsOn}::date)::timestamp - interval '5 hours'
         and v.visited_at < (${endsOn}::date + 1)::timestamp - interval '5 hours'
       group by 1`),
    db.execute(sql`
      select tg.tutor_id,
             sum(d.total_percent * greatest(coalesce(d.lessons, 1), 1)) / nullif(sum(greatest(coalesce(d.lessons, 1), 1)), 0) pct,
             count(*)::int days
        from tutor_groups tg
        join groups g on g.id = tg.group_id
        join attendance_group_daily d on d.group_hemis_id = g.hemis_id
       where tg.tutor_id in (${ids}) and tg.valid_from <= ${endsOn}::date and (tg.valid_to is null or tg.valid_to >= ${startsOn}::date)
         and d.day between ${startsOn}::date and ${endsOn}::date and d.total_percent is not null
       group by 1`),
    db.execute(sql`
      select ts.tutor_id,
             count(*) filter (where a.subjects > 0)::int den,
             count(*) filter (where a.subjects > 0 and coalesce(a.debt_subjects, 0) = 0)::int num
        from tutor_students ts
        join student_academic a on a.student_id = ts.student_id and a.education_year = ${year}
       where ts.tutor_id in (${ids}) and ts.valid_from <= ${endsOn}::date and (ts.valid_to is null or ts.valid_to >= ${startsOn}::date)
       group by 1`),
  ]);

  for (const r of rowsOf(students)) {
    const m = out.get(String(r.tutor_id));
    if (m) m.studentCount = n(r.n) ?? 0;
  }
  const visited = new Map(rowsOf(visits).map((r) => [String(r.tutor_id), n(r.n) ?? 0]));
  for (const [id, m] of out) {
    const den = m.studentCount;
    if (den > 0) {
      const num = visited.get(id) ?? 0;
      m.metrics["visits.coverage_pct"] = r2((num / den) * 100);
      m.details["visits.coverage_pct"] = { num, den };
    } else m.metrics["visits.coverage_pct"] = null;
    m.metrics["attendance.pct"] = m.metrics["attendance.avg_pct"] = null;
    m.metrics["academic.pass_pct"] = m.metrics["academic.no_debt_pct"] = null;
  }
  for (const r of rowsOf(attendance)) {
    const m = out.get(String(r.tutor_id));
    const pct = n(r.pct);
    if (m && pct !== null) m.metrics["attendance.pct"] = m.metrics["attendance.avg_pct"] = r2(pct);
  }
  for (const r of rowsOf(academic)) {
    const m = out.get(String(r.tutor_id));
    const den = n(r.den) ?? 0;
    if (m && den > 0) {
      const num = n(r.num) ?? 0;
      m.metrics["academic.pass_pct"] = m.metrics["academic.no_debt_pct"] = r2((num / den) * 100);
      m.details["academic.pass_pct"] = m.details["academic.no_debt_pct"] = { num, den };
    }
  }
  return out;
}
