/*
 * Topbar "Oxirgi sinxron: HH:MM" indikatori (BRIEF "FAQAT REAL MA'LUMOT", D-62d, I-D03) — sof funksiya (server + client).
 * Manba: B3 `GET /api/v1/sync/status` xulosasi (`SyncStatusSummary`: lastSyncAt, running, resources[].state).
 * Soxta vaqt/holat yo'q: hech narsa sinxronlanmagan bo'lsa — `not_synced` va sababi.
 */

export type ResourceState = "ok" | "stale" | "not_synced" | "running" | "failed";

/** B3 `SyncStatusSummary` bilan mos (client bundle'ga server modulini olib kirmaslik uchun shu yerda tuzilma tipi). */
export type SyncSummaryLike = {
  lastSyncAt: string | null;
  running: boolean;
  resources: { key: string; label: string; lastSuccessAt: string | null; state: ResourceState }[];
};

/** Umumiy holat: ok — hammasi yangi; partial — ba'zi resurslar hech qachon sinxronlanmagan; stale — eskirgan; failed — oxirgi run xato. */
export type ShellSyncState = "ok" | "partial" | "stale" | "failed" | "running" | "not_synced";
export type ShellSyncTone = "success" | "warning" | "danger" | "info" | "neutral";

export type ShellSync = {
  state: ShellSyncState;
  tone: ShellSyncTone;
  /** Oxirgi muvaffaqiyatli sinxron (ISO) yoki null */
  at: string | null;
  /** Qisqa vaqt: bugun → "HH:MM", aks holda "dd.mm HH:MM" (Asia/Tashkent); null — hech qachon */
  time: string | null;
  /** To'liq vaqt "dd.mm.yyyy HH:MM" */
  fullTime: string | null;
  synced: number;
  total: number;
  failed: string[];
  stale: string[];
  missing: string[];
  /** `/settings/sync` — faqat `sync.run` ruxsati bo'lsa; aks holda null (bosilmaydi) */
  href: string | null;
};

export const SYNC_TONE: Record<ShellSyncState, ShellSyncTone> = {
  ok: "success",
  partial: "warning",
  stale: "warning",
  failed: "danger",
  running: "info",
  not_synced: "neutral",
};

const TZ = "Asia/Tashkent";

function parts(d: Date): Record<string, string> {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
}

/** "HH:MM" (bugun) yoki "dd.mm HH:MM" + to'liq "dd.mm.yyyy HH:MM" — Toshkent vaqtida. */
export function formatSyncTime(iso: string | null, now: Date = new Date()): { time: string | null; fullTime: string | null } {
  if (!iso) return { time: null, fullTime: null };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { time: null, fullTime: null };
  const p = parts(d);
  const n = parts(now);
  const hm = `${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
  const sameDay = p.day === n.day && p.month === n.month && p.year === n.year;
  return { time: sameDay ? hm : `${p.day}.${p.month} ${hm}`, fullTime: `${p.day}.${p.month}.${p.year} ${hm}` };
}

export function syncIndicator(summary: SyncSummaryLike | null, opts: { now?: Date; canOpen?: boolean } = {}): ShellSync {
  const href = opts.canOpen ? "/settings/sync" : null;
  const res = summary?.resources ?? [];
  const names = (st: ResourceState) => res.filter((r) => r.state === st).map((r) => r.label);
  const failed = names("failed");
  const stale = names("stale");
  const missing = names("not_synced");
  const synced = res.filter((r) => !!r.lastSuccessAt).length;
  const { time, fullTime } = formatSyncTime(summary?.lastSyncAt ?? null, opts.now);

  let state: ShellSyncState;
  if (summary?.running || res.some((r) => r.state === "running")) state = "running";
  else if (!summary?.lastSyncAt || !time) state = "not_synced";
  else if (failed.length) state = "failed";
  else if (stale.length) state = "stale";
  else if (missing.length) state = "partial";
  else state = "ok";

  return { state, tone: SYNC_TONE[state], at: time ? (summary?.lastSyncAt ?? null) : null, time, fullTime, synced, total: res.length, failed, stale, missing, href };
}
