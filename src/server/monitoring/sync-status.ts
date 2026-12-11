/**
 * B3 · `GET /api/v1/sync/status` (BRIEF "FAQAT REAL MA'LUMOT", D-62d; SOURCE-MAP §4.0/§4.11, I-D03).
 *
 * Har resurs: oxirgi run (holat, vaqt, davomiylik, counterlar, izoh/xato), oxirgi muvaffaqiyatli vaqt, kursor, keyingi rejali vaqt
 * (`app_settings.sync.schedule`, Asia/Tashkent), eskirganlik; ishlayotgan run (sahifa progressi), navbatdagi ishlar,
 * oxirgi xatolar (`sync_errors` — PII'siz), ochiq konfliktlar, HEMIS so'rovlari/daq + oxirgi 429 (`hemis-requests.ts`).
 *
 * FAQAT lokal o'qish (HEMIS chaqirilmaydi). Ruxsat:
 *  - to'liq javob — `integrations.read` yoki `sync.run` (superadmin/admin);
 *  - boshqa autentifikatsiyalangan foydalanuvchi — faqat xulosa (topbar "Oxirgi sinxron: HH:MM" indikatori): resurs nomi,
 *    oxirgi muvaffaqiyatli vaqt, holat. Xato matnlari/counterlar/HEMIS yuklamasi berilmaydi.
 */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../../db/client";
import type { Actor } from "../http/service";
import { parseCron } from "../jobs";
import type { CronSpec } from "../jobs/cron";
import { devInprocEnabled, inprocState } from "../org";
import { hasPermission } from "../rbac";
import { DEFAULT_SYNC_SCHEDULE, SYNC_RESOURCES, syncScheduleValue, type SyncScheduleValue } from "../sync";
import { describeConflicts } from "../sync/conflicts";
import { getHemisRequests } from "./hemis-requests";

export const SYNC_RESOURCE_LABELS: Record<string, string> = {
  departments: "Bo'limlar (fakultet, kafedra)",
  groups: "Guruhlar",
  classifiers: "Klassifikatorlar",
  employees: "Xodimlar va tyutorlar",
  students: "Talabalar",
  tutor_links: "Tyutor ↔ talaba biriktirishlari",
  student_status: "Talaba holati (o'zgarganlar)",
  status_events: "Holat tarixi (chetlatish, ta'til)",
  student_gpa: "GPA va akademik qarz",
  attendance: "Davomat",
  contracts: "Kontrakt to'lovi",
};

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}
const iso = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

// ── Jadval: keyingi ishga tushish vaqti (Asia/Tashkent = UTC+5, DST yo'q) ──

const TZ_MS = 5 * 3600_000;

function matches(s: CronSpec, d: Date): boolean {
  const t = new Date(d.getTime() + TZ_MS);
  const wd = t.getUTCDay();
  if (!s.minute.has(t.getUTCMinutes()) || !s.hour.has(t.getUTCHours()) || !s.month.has(t.getUTCMonth() + 1)) return false;
  const domOk = s.dayOfMonth.has(t.getUTCDate());
  const dowOk = s.dayOfWeek.has(wd) || (wd === 0 && s.dayOfWeek.has(7));
  if (s.domRestricted && s.dowRestricted) return domOk || dowOk;
  return domOk && dowOk;
}

/** `after` dan keyingi birinchi mos daqiqa (≤ 32 kun ichida), aks holda null. */
export function nextCronRun(expr: string, after: Date): Date | null {
  let spec: CronSpec;
  try {
    spec = parseCron(expr);
  } catch {
    return null;
  }
  let m = Math.floor(after.getTime() / 60_000) + 1;
  const end = m + 32 * 24 * 60;
  for (; m < end; m++) {
    const d = new Date(m * 60_000);
    if (matches(spec, d)) return d;
  }
  return null;
}

/** Odam tilidagi jadval matni (o'zbekcha), masalan "har kuni 02:00", "yakshanba 04:00 (to'liq)", "07:00–21:00 har 2 soatda". */
export function scheduleText(expr: string, mode?: string): string {
  const p = expr.trim().split(/\s+/);
  if (p.length !== 5) return expr;
  const [mi, h, dom, mon, dow] = p as [string, string, string, string, string];
  const pad = (x: string) => x.padStart(2, "0");
  const days = ["yakshanba", "dushanba", "seshanba", "chorshanba", "payshanba", "juma", "shanba", "yakshanba"];
  let when: string;
  const step = /^(\d+)-(\d+)\/(\d+)$/.exec(h);
  if (/^\d+$/.test(mi) && /^\d+$/.test(h)) when = `${pad(h)}:${pad(mi)}`;
  else if (/^\d+$/.test(mi) && step) when = `${pad(step[1]!)}:${pad(mi)}–${pad(step[2]!)}:${pad(mi)} har ${step[3]} soatda`;
  else if (/^\*\/\d+$/.test(mi) && h === "*") when = `har ${mi.slice(2)} daqiqada`;
  else if (/^\d+$/.test(mi) && h === "*") when = `har soat :${pad(mi)}`;
  else return expr;
  let day = "har kuni";
  if (dom === "*" && mon === "*" && /^\d$/.test(dow)) day = days[Number(dow)] ?? dow;
  else if (dom !== "*" || mon !== "*" || dow !== "*") return expr;
  return `${day} ${when}${mode === "full" ? " (to'liq)" : mode === "incremental" ? " (inkremental)" : ""}`;
}

async function loadSchedule(): Promise<SyncScheduleValue> {
  try {
    const rows = rowsOf(await db.execute(sql`select value from app_settings where key = 'sync.schedule' limit 1`));
    const parsed = rows.length ? syncScheduleValue.safeParse(rows[0]!.value) : null;
    return parsed?.success ? parsed.data : DEFAULT_SYNC_SCHEDULE;
  } catch {
    return DEFAULT_SYNC_SCHEDULE;
  }
}

export type SyncRunDto = {
  id: string;
  resource: string;
  mode: string;
  trigger: string;
  status: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  pagesDone: number;
  itemsSeen: number;
  itemsUpserted: number;
  itemsDeactivated: number;
  errorsCount: number;
  /** Qisqa kod (masalan `no_tutor_pin`, `RATE_LIMITED`) — PII'siz. */
  note: string | null;
  triggeredBy: string | null;
};

export type SyncResourceStatus = {
  key: string;
  label: string;
  schedule: { cron: string; mode: string | null; text: string; nextRunAt: string | null }[];
  nextRunAt: string | null;
  lastRun: SyncRunDto | null;
  lastSuccessAt: string | null;
  lastFullAt: string | null;
  cursor: string | null;
  /** Oxirgi muvaffaqiyatli sinxron jadval oralig'ining 2 baravaridan eski (yoki hech qachon) → `stale` / `not_synced`. */
  state: "ok" | "stale" | "not_synced" | "running" | "failed";
  queued: { jobId: string; status: string; runAt: string | null } | null;
};

export type SyncStatusSummary = {
  lastSyncAt: string | null;
  running: boolean;
  resources: { key: string; label: string; lastSuccessAt: string | null; state: SyncResourceStatus["state"] }[];
};

const runCols = sql`id, resource, mode, trigger, status, started_at, finished_at, pages_done, items_seen, items_upserted, items_deactivated, errors_count, error, triggered_by`;

function toRun(r: Record<string, unknown>): SyncRunDto {
  const s = iso(r.started_at);
  const f = iso(r.finished_at);
  return {
    id: String(r.id),
    resource: String(r.resource),
    mode: String(r.mode),
    trigger: String(r.trigger),
    status: String(r.status),
    startedAt: s,
    finishedAt: f,
    durationMs: s && f ? new Date(f).getTime() - new Date(s).getTime() : null,
    pagesDone: num(r.pages_done),
    itemsSeen: num(r.items_seen),
    itemsUpserted: num(r.items_upserted),
    itemsDeactivated: num(r.items_deactivated),
    errorsCount: num(r.errors_count),
    note: (r.error as string | null) ?? null,
    triggeredBy: (r.triggered_by as string | null) ?? null,
  };
}

/** Ishlayotgan run (sahifa progressi bilan) va in-process holat. */
async function runningRun(): Promise<(SyncRunDto & { heartbeatAt: string | null }) | null> {
  const r = rowsOf(await db.execute(sql`select ${runCols}, heartbeat_at from sync_runs where status = 'running' order by started_at desc limit 1`))[0];
  return r ? { ...toRun(r), heartbeatAt: iso(r.heartbeat_at) } : null;
}

export async function getSyncStatus(actor: Actor, opts: { now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const full = hasPermission(actor, "integrations.read") || hasPermission(actor, "sync.run");
  const schedule = await loadSchedule();

  const [lastRunsRes, lastOkRes, cursorsRes, running] = await Promise.all([
    db.execute(sql`select distinct on (resource) ${runCols} from sync_runs order by resource, created_at desc`),
    db.execute(sql`select resource, max(finished_at) as at from sync_runs where status in ('success', 'partial') group by resource`),
    db.execute(sql`select resource, last_success_cursor, last_full_at from sync_cursors`),
    runningRun(),
  ]);
  const lastRun = new Map(rowsOf(lastRunsRes).map((r) => [String(r.resource), toRun(r)]));
  const lastOk = new Map(rowsOf(lastOkRes).map((r) => [String(r.resource), iso(r.at)]));
  const cursors = new Map(rowsOf(cursorsRes).map((r) => [String(r.resource), r]));
  const inproc = inprocState();

  const keys = [...SYNC_RESOURCES] as string[];
  const queuedRes = full
    ? rowsOf(await db.execute(sql`select distinct on (kind) id, kind, status, run_at from jobs where kind like 'sync:%' and status in ('queued', 'running') order by kind, created_at desc`))
    : [];
  const queued = new Map(queuedRes.map((r) => [String(r.kind).slice(5), r]));

  const resources: SyncResourceStatus[] = keys.map((key) => {
    // D-74: `all` yozuvi (tungi to'liq zanjir) har bir resursga tegishli
    const entries = schedule.entries.filter((e) => (e.resource === key || e.resource === "all") && e.enabled !== false);
    const sch = entries.map((e) => ({ cron: e.cron, mode: e.mode ?? null, text: scheduleText(e.cron, e.mode), nextRunAt: iso(nextCronRun(e.cron, now)) }));
    const nextRunAt = sch.map((s) => s.nextRunAt).filter((x): x is string => !!x).sort()[0] ?? null;
    const lr = lastRun.get(key) ?? null;
    const ok = lastOk.get(key) ?? null;
    // Eskirganlik: eng zich jadval yozuvining 2 ta ketma-ket ishga tushishi orasidagi oraliq × 2
    let interval: number | null = null;
    for (const e of entries) {
      const a = nextCronRun(e.cron, now);
      const b = a ? nextCronRun(e.cron, a) : null;
      if (a && b) interval = Math.min(interval ?? Infinity, b.getTime() - a.getTime());
    }
    let state: SyncResourceStatus["state"] = "ok";
    if (running?.resource === key || (lr?.status === "running")) state = "running";
    else if (!ok) state = lr?.status === "failed" ? "failed" : "not_synced";
    else if (lr?.status === "failed") state = "failed";
    else if (interval !== null && now.getTime() - new Date(ok).getTime() > 2 * interval) state = "stale";
    const cur = cursors.get(key);
    const q = queued.get(key);
    return {
      key,
      label: SYNC_RESOURCE_LABELS[key] ?? key,
      schedule: sch,
      nextRunAt,
      lastRun: lr,
      lastSuccessAt: ok,
      lastFullAt: iso(cur?.last_full_at),
      cursor: iso(cur?.last_success_cursor),
      state,
      queued: q ? { jobId: String(q.id), status: String(q.status), runAt: iso(q.run_at) } : null,
    };
  });

  const lastSyncAt = resources.map((r) => r.lastSuccessAt).filter((x): x is string => !!x).sort().at(-1) ?? null;
  const summary: SyncStatusSummary = {
    lastSyncAt,
    running: !!running || inproc.running,
    resources: resources.map((r) => ({ key: r.key, label: r.label, lastSuccessAt: r.lastSuccessAt, state: r.state })),
  };
  if (!full) return { now: now.toISOString(), scope: "summary" as const, ...summary };

  const [runsRes, errorsRes, conflictsRes, openConflictsRes, hemis] = await Promise.all([
    db.execute(sql`select ${runCols} from sync_runs order by created_at desc limit 20`),
    db.execute(sql`
      select e.id, r.resource, e.page, e.hemis_id, e.code, e.message, e.created_at
        from sync_errors e join sync_runs r on r.id = e.run_id
       order by e.created_at desc limit 20`),
    db.execute(sql`select id, resource, hemis_id, kind, details, created_at from sync_conflicts where resolved_at is null order by created_at desc limit 50`),
    db.execute(sql`select count(*)::int as c from sync_conflicts where resolved_at is null`),
    hasPermission(actor, "integrations.read") ? getHemisRequests(actor, { minutes: 60 }, { now }) : Promise.resolve(null),
  ]);
  const last = hemis?.perMinute.at(-1) ?? null;

  return {
    now: now.toISOString(),
    scope: "full" as const,
    ...summary,
    executor: devInprocEnabled() ? ("inproc" as const) : ("queue" as const),
    inproc: devInprocEnabled() ? inproc : null,
    current: running,
    resources,
    runs: rowsOf(runsRes).map(toRun),
    errors: rowsOf(errorsRes).map((r) => ({
      id: String(r.id),
      resource: String(r.resource),
      page: r.page == null ? null : num(r.page),
      hemisId: r.hemis_id == null ? null : num(r.hemis_id),
      code: String(r.code),
      // sync_errors.message — B1 qiymatsiz yozadi (faqat id + maydon yo'li); baribir 300 belgigacha
      message: r.message == null ? null : String(r.message).slice(0, 300),
      at: iso(r.created_at),
    })),
    conflicts: {
      open: num(rowsOf(openConflictsRes)[0]?.c),
      // I-QX08: obyekt nomi, tyutorlar, tushunarli sabab (xom kod emas)
      items: await describeConflicts(rowsOf(conflictsRes)),
    },
    hemis: hemis
      ? {
          requestsLastMinute: last?.total ?? 0,
          requestsLastHour: hemis.perMinute.reduce((a, m) => a + m.total, 0),
          perMinute: hemis.perMinute,
          currentRps: hemis.currentRps,
          peakRps: hemis.peakRps,
          limitRps: hemis.limitRps,
          last429At: hemis.last429At,
          circuit: hemis.circuit,
          pausedUntil: hemis.pausedUntil,
        }
      : null,
  };
}

export type SyncStatusDto = Awaited<ReturnType<typeof getSyncStatus>>;
