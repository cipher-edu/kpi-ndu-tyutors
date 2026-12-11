/**
 * B3 · Monitoring (§9.2): `GET /monitoring/:tab`, `GET /tutors/:id/monitoring`, `GET /settings/risk-rules`.
 * Manba FAQAT lokal baza — HEMIS chaqirilmaydi (BRIEF qoida 2): avval `monitoring_snapshots` (kunlik `metrics:build`),
 * snapshot hali yo'q bo'lsa — jonli hisob (`live.ts`, lokal jadvallardan). Manbasiz katak → `value:null` + `reason` (D-62d).
 * Ustunlar: `metric_defs.tab = :tab` (B1 seed; jadval bo'sh bo'lsa seed ro'yxati). Tyutorlar ≤ ~300 — saralash/sahifalash xotirada.
 */
import "server-only";
import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { metricDefs, monitoringSnapshots } from "../../db/schema/monitoring";
import { departments } from "../../db/schema/org";
import { employees, tutors } from "../../db/schema/people";
import { appSettings } from "../../db/schema/settings";
import { NotFoundError, ValidationError } from "../http/errors";
import { offsetOf, parseSort, type ListQuery, type ListQueryOptions } from "../http/query";
import type { Actor } from "../http/service";
import { getTutor, tutorScopeWhere } from "../org";
import { hasPermission, requirePermission } from "../rbac";
import { METRIC_DEFS } from "../../db/seed/metric-defs";
import { liveMonitoring, liveTotals } from "./live";
import { tutorLinkCoverage, tutorApiCoverage, type ReasonCode } from "./reasons";

export const MONITORING_TABS = ["students", "logins", "tasks", "academic", "attendance", "status", "social", "contract", "visits"] as const;
export type MonitoringTab = (typeof MONITORING_TABS)[number];

export function isMonitoringTab(v: string): v is MonitoringTab {
  return (MONITORING_TABS as readonly string[]).includes(v);
}

export type MetricColumn = { key: string; name: { uz: string; ru?: string; en?: string }; unit: string | null; higherIsBetter: boolean; reason?: ReasonCode };
export type MetricCell = { value: number | null; numerator: number | null; denominator: number | null; reason?: ReasonCode };
export type MonitoringRow = { tutorId: string; fullName: string; facultyId: string | null; facultyName: string | null; metrics: Record<string, MetricCell> };

/** Ustunlar (sort uchun ham kerak) — route avval shuni oladi. */
export async function monitoringColumns(tab: MonitoringTab): Promise<MetricColumn[]> {
  const rows = await db.select().from(metricDefs).where(eq(metricDefs.tab, tab)).orderBy(asc(metricDefs.key));
  // I-QW20: nom/birlik — kod manbai (seed `onConflictDoUpdate` bilan bir xil qoida); baza eski seed'da qolgan bo'lsa ham
  // yorliq raqam bilan zid bo'lmaydi (masalan eski "GPA < 2.4" → "GPA < 3.0", D-65d).
  const code = new Map(METRIC_DEFS.map((m) => [m.key, m]));
  if (rows.length) return rows.map((m) => ({ key: m.key, name: code.get(m.key)?.name ?? m.name, unit: code.get(m.key)?.unit ?? m.unit, higherIsBetter: code.get(m.key)?.higherIsBetter ?? m.higherIsBetter }));
  // metric_defs seed qilinmagan baza: B1 seed ro'yxati (kalitlar bir xil)
  return METRIC_DEFS.filter((m) => m.tab === tab)
    .map((m) => ({ key: m.key, name: m.name, unit: m.unit, higherIsBetter: m.higherIsBetter }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

export function monitoringListOptions(columns: MetricColumn[]): ListQueryOptions {
  return { sortable: ["fullName", "facultyName", ...columns.map((c) => c.key)], filterable: ["facultyId"], defaultSort: "fullName", allowCsv: true };
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export async function getMonitoringTab(actor: Actor, tab: string, q: ListQuery, columns?: MetricColumn[]) {
  requirePermission(actor, "monitoring.read");
  if (!isMonitoringTab(tab)) throw new NotFoundError();
  const cols = columns ?? (await monitoringColumns(tab));
  const keys = cols.map((c) => c.key);

  const w = [tutorScopeWhere(actor, "monitoring.read"), eq(tutors.active, true)];
  if (q.filter.facultyId) {
    if (q.filter.facultyId.some((x) => !/^[0-9a-f-]{36}$/i.test(x))) throw new ValidationError("So'rov parametri noto'g'ri", { "filter.facultyId": "Identifikator noto'g'ri" });
    w.push(inArray(tutors.facultyId, q.filter.facultyId));
  }
  if (q.q) w.push(sql`${employees.fullName} ilike ${`%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}`);
  const tutorRows = await db
    .select({ tutorId: tutors.id, fullName: employees.fullName, facultyId: tutors.facultyId, facultyName: sql<string | null>`${departments.name}->>'uz'` })
    .from(tutors)
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .leftJoin(departments, eq(departments.id, tutors.facultyId))
    .where(and(...w));

  // Eng oxirgi snapshot sanasi (shu tab metrikalari bo'yicha) — "asOf"
  let asOf: string | null = null;
  const byTutor = new Map<string, Record<string, MetricCell>>();
  let totals: Record<string, MetricCell> = {};
  if (keys.length) {
    const [{ d }] = await db
      .select({ d: sql<string | null>`max(${monitoringSnapshots.snapshotDate})::text` })
      .from(monitoringSnapshots)
      .where(and(eq(monitoringSnapshots.scopeType, "tutor"), inArray(monitoringSnapshots.metric, keys)));
    asOf = d;
    if (asOf) {
      const snaps = await db
        .select()
        .from(monitoringSnapshots)
        .where(and(eq(monitoringSnapshots.snapshotDate, asOf), inArray(monitoringSnapshots.metric, keys), inArray(monitoringSnapshots.scopeType, ["tutor", "university"])));
      for (const s of snaps) {
        const cell = { value: num(s.value), numerator: num(s.numerator), denominator: num(s.denominator) };
        if (s.scopeType === "university") totals[s.metric] = cell;
        else if (s.scopeId) {
          const m = byTutor.get(s.scopeId) ?? {};
          m[s.metric] = cell;
          byTutor.set(s.scopeId, m);
        }
      }
    }
  }
  // Snapshot yo'q → jonli hisob (lokal jadvallar). Jamilar faqat global scope'ga.
  let source: "snapshot" | "live" = "snapshot";
  let outCols = cols;
  /** Akademik tab: qarz/o'zlashtirish hisoblangan (oxirgi yopilgan) o'quv yili (I-QW02). */
  let educationYear: string | null = null;
  if (!asOf && keys.length) {
    source = "live";
    const live = await liveMonitoring(tab, tutorRows.map((t) => t.tutorId), keys);
    asOf = live.asOf;
    educationYear = live.educationYear ?? null;
    for (const [id, m] of live.byTutor) byTutor.set(id, m);
    totals = liveTotals([...live.byTutor.values()], keys, Object.fromEntries(cols.map((c) => [c.key, c.unit])));
    outCols = cols.map((c) => (live.columnReasons[c.key] ? { ...c, reason: live.columnReasons[c.key] } : c));
  }
  // Universitet jami faqat global scope'ga (fakultet foydalanuvchisiga boshqa fakultetlar agregati ko'rsatilmaydi)
  if (tutorScopeWhere(actor, "monitoring.read") !== undefined) totals = {};

  const empty: MetricCell = { value: null, numerator: null, denominator: null, reason: source === "snapshot" ? "not_computed" : "not_synced" };
  const rows: MonitoringRow[] = tutorRows.map((t) => {
    const m = byTutor.get(t.tutorId) ?? {};
    return { ...t, metrics: Object.fromEntries(keys.map((k) => [k, m[k] ?? empty])) };
  });
  const sort = q.sort.length ? q.sort : parseSort("fullName", ["fullName"]);
  rows.sort((a, b) => {
    for (const s of sort) {
      let av: string | number | null;
      let bv: string | number | null;
      if (s.field === "fullName" || s.field === "facultyName") {
        av = a[s.field];
        bv = b[s.field];
      } else {
        av = a.metrics[s.field]?.value ?? null;
        bv = b.metrics[s.field]?.value ?? null;
      }
      if (av === bv) continue;
      if (av === null) return 1; // null har doim oxirida
      if (bv === null) return -1;
      const c = typeof av === "string" ? av.localeCompare(String(bv), "uz") : av - Number(bv);
      if (c !== 0) return s.dir === "desc" ? -c : c;
    }
    return a.tutorId.localeCompare(b.tutorId);
  });
  const start = offsetOf(q);
  // I-QW10/22: qamrov ham shu scope + fakultet filtri bo'yicha (dekan — o'z fakulteti), global son emas.
  const scopeW = and(tutorScopeWhere(actor, "monitoring.read"), q.filter.facultyId ? inArray(tutors.facultyId, q.filter.facultyId) : undefined);
  const [links, tutorApi] = await Promise.all([tutorLinkCoverage(scopeW), tutorApiCoverage(scopeW)]);
  return {
    tab,
    columns: outCols,
    asOf,
    totals,
    items: rows.slice(start, start + q.size),
    total: rows.length,
    source,
    educationYear,
    coverage: { linkedTutors: links.linkedTutors, totalTutors: links.totalTutors, tutorApi: tutorApi.connected },
  };
}

/** Tyutor kesimida vaqt qatori (`days` ≤ 366). */
export async function getTutorMonitoring(actor: Actor, tutorId: string, days: number) {
  requirePermission(actor, "tutors.read");
  const t = await getTutor(actor, tutorId);
  const d = Math.max(1, Math.min(366, Math.trunc(days) || 30));
  const since = new Date(Date.now() + 5 * 3600_000 - d * 86_400_000).toISOString().slice(0, 10);
  const rows = await db
    .select({
      date: sql<string>`${monitoringSnapshots.snapshotDate}::text`,
      metric: monitoringSnapshots.metric,
      value: monitoringSnapshots.value,
      numerator: monitoringSnapshots.numerator,
      denominator: monitoringSnapshots.denominator,
      tab: metricDefs.tab,
      name: metricDefs.name,
      unit: metricDefs.unit,
    })
    .from(monitoringSnapshots)
    .innerJoin(metricDefs, eq(metricDefs.key, monitoringSnapshots.metric))
    .where(and(eq(monitoringSnapshots.scopeType, "tutor"), eq(monitoringSnapshots.scopeId, t.id), gte(monitoringSnapshots.snapshotDate, since)))
    .orderBy(asc(monitoringSnapshots.metric), asc(monitoringSnapshots.snapshotDate));
  const series = new Map<string, { metric: string; tab: string | null; name: unknown; unit: string | null; points: Array<{ date: string } & MetricCell> }>();
  for (const r of rows) {
    const s = series.get(r.metric) ?? { metric: r.metric, tab: r.tab, name: r.name, unit: r.unit, points: [] };
    s.points.push({ date: r.date, value: num(r.value), numerator: num(r.numerator), denominator: num(r.denominator) });
    series.set(r.metric, s);
  }
  return { tutorId: t.id, days: d, since, series: [...series.values()] };
}

/** DESIGN §3 standarti (D-51): ≥ green → yashil, ≥ yellow → sariq, aks holda qizil. */
export const DEFAULT_ZONES = {
  coverage: { green: 80, yellow: 50 },
  attendance: { green: 85, yellow: 75 },
  gpa: { green: 3.5, yellow: 3.0 },
  contract: { green: 100, yellow: 50 },
  load: { min: 120, max: 150 },
} as const;

/** `GET /settings/risk-rules`: hamma autentifikatsiyalanganga `zones`; `rules` — faqat `settings.manage` (D-51). */
export async function getRiskRules(actor: Actor) {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "risk.rules")).limit(1);
  const v = (row?.value ?? {}) as { zones?: Record<string, unknown>; rules?: unknown };
  const zones = { ...DEFAULT_ZONES, ...(v.zones && typeof v.zones === "object" ? v.zones : {}) };
  return hasPermission(actor, "settings.manage") ? { zones, rules: v.rules ?? null } : { zones };
}
