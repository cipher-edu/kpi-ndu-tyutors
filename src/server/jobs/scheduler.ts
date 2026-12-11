/**
 * B3 · Scheduler (§11): worker har daqiqada jadvalni tekshiradi va vaqti kelgan ishlarni `jobs` ga (dedupe bilan) qo'yadi.
 * Jadval manbalari: (1) B3 standart ishlari (pastda), (2) `app_settings.sync.schedule` (B1 yuklovchisi, `ScheduleSource`).
 * Next.js ichida `setInterval` YO'Q — faqat worker jarayoni chaqiradi.
 */
import { cronMatches, minuteKey, parseCron, type CronSpec } from "./cron";
import { enqueue } from "./queue";
import type { JobKind, SqlExecutor } from "./types";

export const SCHEDULE_TZ = "Asia/Tashkent";

export type ScheduleEntry = {
  kind: JobKind;
  /** 5 maydonli cron, Asia/Tashkent. */
  cron: string;
  payload?: unknown;
  /** Standart: `kind` (bir turdagi faol ish bitta). */
  dedupeKey?: string;
};

/** B3 egaligidagi davriy ishlar (§11). `sync:*` jadvali `app_settings.sync.schedule` dan keladi (B1). */
export const DEFAULT_SCHEDULE: readonly ScheduleEntry[] = [
  { kind: "kpi:nightly-recalc", cron: "0 4 * * *" },
  { kind: "sla:tick", cron: "0 8-18 * * *" },
  { kind: "cleanup", cron: "30 3 * * *" },
  { kind: "ai:summary", cron: "0 6 * * *" },
  { kind: "hemis:tutor-token-refresh", cron: "15 * * * *" },
  // HEMIS 429 → Telegram (BRIEF 8): faqat lokal `hemis_rate_state` o'qiladi, HEMIS chaqirilmaydi; flag `notify.telegram`.
  { kind: "notify:hemis-429", cron: "*/2 * * * *" },
  // D-121: Telegram navbati, monitoring ogohlantirishlari, kunlik/haftalik xulosalar (tungi sinxrondan keyin).
  { kind: "notify:outbox", cron: "* * * * *" },
  { kind: "notify:monitor", cron: "*/5 * * * *" },
  { kind: "notify:digests", cron: "15 6 * * *" },
];

/** Qo'shimcha jadval manbai (masalan B1: `app_settings.sync.schedule` → `sync:<resource>` yozuvlari). */
export type ScheduleSource = (db: SqlExecutor) => Promise<readonly ScheduleEntry[]>;

export type SchedulerState = {
  /** Oxirgi ishlangan daqiqa kaliti — bir daqiqada ikki marta qo'ymaslik (worker qayta tiklansa ham dedupe himoya qiladi). */
  lastMinute: string | null;
  parsed: Map<string, CronSpec>;
};

export function createSchedulerState(): SchedulerState {
  return { lastMinute: null, parsed: new Map() };
}

function specOf(state: SchedulerState, expr: string): CronSpec | null {
  let s = state.parsed.get(expr);
  if (!s) {
    try {
      s = parseCron(expr);
    } catch {
      return null; // noto'g'ri ifoda — e'tiborsiz (validatsiya sozlamalar saqlanayotganda)
    }
    state.parsed.set(expr, s);
  }
  return s;
}

export function dueEntries(entries: readonly ScheduleEntry[], now: Date, state: SchedulerState, timeZone = SCHEDULE_TZ): ScheduleEntry[] {
  return entries.filter((e) => {
    const spec = specOf(state, e.cron);
    return spec ? cronMatches(spec, now, timeZone) : false;
  });
}

export type TickResult = { minute: string; enqueued: string[]; deduped: string[]; skipped: boolean };

/** Bir "tik": shu daqiqa allaqachon ishlangan bo'lsa — hech narsa qilmaydi. */
export async function tickScheduler(
  db: SqlExecutor,
  now: Date,
  entries: readonly ScheduleEntry[],
  state: SchedulerState,
  timeZone = SCHEDULE_TZ,
): Promise<TickResult> {
  const minute = minuteKey(now, timeZone);
  if (state.lastMinute === minute) return { minute, enqueued: [], deduped: [], skipped: true };
  state.lastMinute = minute;
  const enqueued: string[] = [];
  const deduped: string[] = [];
  for (const e of dueEntries(entries, now, state, timeZone)) {
    const r = await enqueue(db, { kind: e.kind, payload: e.payload ?? {}, dedupeKey: e.dedupeKey ?? e.kind });
    (r.created ? enqueued : deduped).push(e.kind);
  }
  return { minute, enqueued, deduped, skipped: false };
}
