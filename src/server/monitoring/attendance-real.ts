/**
 * Davomat hududlari (DQ-04) — REAL: HEMIS `attendance-stat?group_by=group` → `attendance_group_daily`.
 * `total_percent` = guruhning kunlik QATNASHISH foizi (tekshirildi: o'rtacha ~92%). Talaba darajasi = guruhining
 * oxirgi 30 kundagi dars soni bilan tortilgan qatnashish foizi. Hudud chegaralari: `ZONE_DEFAULTS.attendance` (≥85 yashil, ≥75 sariq).
 */
import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { students } from "../../db/schema/students";
import type { RbacContext } from "../rbac";
import { studentFilter, type OverviewFilters } from "./overview-real";

export const ATTENDANCE_WINDOW_DAYS = 30;
export const ATTENDANCE_ZONES = { good: 85, warn: 75 } as const;

export type AttendanceZones = {
  zones: { key: "good" | "warn" | "bad" | "none"; label: string; value: number }[];
  low: number;
  avgPct: number | null;
  days: number;
  lastDay: string | null;
} | null;

export async function attendanceZones(ctx: RbacContext, f: OverviewFilters): Promise<AttendanceZones> {
  const where = and(studentFilter(ctx, "dashboard.read", f), eq(students.hemisActive, true));
  const meta = (await db.execute(sql`select count(distinct day)::int as days, max(day)::text as last from attendance_group_daily where day >= make_date(extract(year from current_date - interval '8 months')::int, 9, 1)`)) as unknown as { rows?: Record<string, unknown>[] };
  const m = (meta.rows ?? (meta as unknown as Record<string, unknown>[]))[0] ?? {};
  if (!Number(m.days ?? 0)) return null;
  const r = (await db.execute(sql`
    with grp as (
      select d.group_hemis_id, sum(d.total_percent * greatest(coalesce(d.lessons, 1), 1)) / nullif(sum(greatest(coalesce(d.lessons, 1), 1)), 0) as pct
        from attendance_group_daily d
       where d.day >= make_date(extract(year from current_date - interval '8 months')::int, 9, 1) and d.total_percent is not null
       group by 1
    ), st as (
      select grp.pct from students left join groups g on g.id = students.group_id left join grp on grp.group_hemis_id = g.hemis_id
       where ${where ?? sql`true`}
    )
    select count(*) filter (where pct >= ${ATTENDANCE_ZONES.good})::int as good,
           count(*) filter (where pct >= ${ATTENDANCE_ZONES.warn} and pct < ${ATTENDANCE_ZONES.good})::int as warn,
           count(*) filter (where pct < ${ATTENDANCE_ZONES.warn})::int as bad,
           count(*) filter (where pct is null)::int as none,
           round(avg(pct)::numeric, 1) as avg
      from st`)) as unknown as { rows?: Record<string, unknown>[] };
  const x = (r.rows ?? (r as unknown as Record<string, unknown>[]))[0] ?? {};
  const n = (k: string) => Number(x[k] ?? 0);
  return {
    zones: [
      { key: "good", label: `Yashil (≥ ${ATTENDANCE_ZONES.good}%)`, value: n("good") },
      { key: "warn", label: `Sariq (${ATTENDANCE_ZONES.warn}–${ATTENDANCE_ZONES.good}%)`, value: n("warn") },
      { key: "bad", label: `Qizil (< ${ATTENDANCE_ZONES.warn}%)`, value: n("bad") },
      { key: "none", label: "Guruh davomati kelmagan", value: n("none") },
    ],
    low: n("bad"),
    avgPct: x.avg == null ? null : Number(x.avg),
    days: Number(m.days),
    lastDay: (m.last as string | null) ?? null,
  };
}
