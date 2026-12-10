import "server-only";
import type { RbacContext } from "@/server/auth";
import { parseListQuery } from "@/server/http/query";
import { facultyOptions, getMonitoringTab, MONITORING_TABS, monitoringColumns, monitoringListOptions, type MonitoringTab } from "@/server/monitoring";
import { resolveScope } from "@/server/rbac";
import { lastSync, PAGE_SOURCES } from "@/components/dashboard/freshness.server";
import { load, type Loaded } from "@/components/dashboard/load.server";
import { one, type SearchParams } from "@/components/tutors/list";

/*
 * `/monitoring/[tab]` loader'i (dashboard-monitoring §4) — B3 `getMonitoringTab` (snapshot yoki jonli hisob, FAQAT lokal baza).
 * Manbasiz katak/ustun → `reason` (UI: "—" + "Sinxronlanmagan: <sabab>"). URL: `?faculty=&q=&sort=&page=&size=`.
 */

export { MONITORING_TABS, type MonitoringTab };

export const MONITORING_TAB_LABEL: Record<MonitoringTab, string> = {
  students: "Talabalar",
  logins: "Tizimga kirish",
  tasks: "System Task",
  academic: "O'zlashtirish",
  attendance: "Davomat",
  status: "Talaba holati",
  social: "Ijtimoiy himoya",
  contract: "Kontrakt to'lovi",
  visits: "Home Visit",
};

export type MonitoringResult = Awaited<ReturnType<typeof getMonitoringTab>> & {
  faculties: { id: string; name: string }[];
  lockedFacultyId: string | null;
  page: number;
  size: number;
  sort: string | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function fetchMonitoring(ctx: RbacContext, tab: MonitoringTab, sp: SearchParams): Promise<Loaded<MonitoringResult>> {
  return load(async () => {
    const s = resolveScope(ctx, "monitoring.read");
    const locked = s.kind === "limited" && s.facultyIds.length === 1 && !s.self ? s.facultyIds[0]! : null;
    const columns = await monitoringColumns(tab);
    const opts = monitoringListOptions(columns);
    const params = new URLSearchParams();
    const faculty = locked ?? one(sp, "faculty");
    if (faculty && UUID_RE.test(faculty)) params.set("filter[facultyId]", faculty);
    const q = one(sp, "q");
    if (q) params.set("q", q.slice(0, 100));
    const page = Number.parseInt(one(sp, "page") ?? "1", 10);
    if (page >= 1 && page <= 10_000) params.set("page", String(page));
    const size = Number.parseInt(one(sp, "size") ?? "50", 10);
    params.set("size", String([50, 100, 200].includes(size) ? size : 50));
    // Saralash faqat ruxsat etilgan ustun bo'yicha (noto'g'ri URL → standart, 400 emas)
    const sort = one(sp, "sort");
    if (sort && opts.sortable.includes(sort.replace(/^-/, ""))) params.set("sort", sort);
    const lq = parseListQuery(params, opts);
    const [r, faculties] = await Promise.all([getMonitoringTab(ctx, tab, lq, columns), facultyOptions(ctx, "monitoring.read").catch(() => [])]);
    return { ...r, faculties, lockedFacultyId: locked, page: lq.page, size: lq.size, sort: params.get("sort") };
  }, lastSync(PAGE_SOURCES.monitoring));
}
