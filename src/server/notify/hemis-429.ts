/**
 * B3 · HEMIS 429 → Telegram ogohlantirish (BRIEF qoida 8, ARCHITECTURE §10.1 "429 … admin'ga bildirishnoma (Telegram flag bilan)", I-39).
 *
 * Ish `notify:hemis-429` — scheduler har 2 daqiqada (flag `notify.telegram`; o'chiq bo'lsa worker `skipped`).
 * Faqat LOKAL o'qiydi: B2 limitatori yozadigan `hemis_rate_state.last_429_at` + `hemis_request_log` (HEMIS chaqirilmaydi).
 * Takrorlanmaslik: oxirgi muvaffaqiyatli yuborish `jobs.result.notified429At` da (alohida jadval yo'q):
 *   - shu 429 haqida allaqachon yuborilgan → `already_notified`;
 *   - oxirgi yuborishdan COOLDOWN (15 daq) o'tmagan → `cooldown` (429 seriyasi bitta xabar);
 *   - 429 LOOKBACK (30 daq) dan eski → `stale` (worker uzoq o'chiq bo'lgan — eski hodisa uchun shovqin yo'q).
 * Xabarda token/PII/endpoint yo'q — faqat vaqt, pauza va son.
 */
import "server-only";
import { sql } from "drizzle-orm";
import { registerJob, rowsOf, type JobKind, type SqlExecutor } from "../jobs";
import { loadTelegramConfig, sendTelegram, type FetchLike, type TelegramConfig } from "./telegram";

export const HEMIS_429_ALERT_KIND: JobKind = "notify:hemis-429";
export const HEMIS_429_COOLDOWN_MS = 15 * 60_000;
export const HEMIS_429_LOOKBACK_MS = 30 * 60_000;

export type Hemis429AlertResult =
  | { status: "no_429" | "stale" | "already_notified" | "cooldown" | "not_configured"; last429At?: string }
  | { status: "sent"; notified429At: string; notifiedAt: string; count: number };

export type Hemis429Deps = {
  db: SqlExecutor;
  now?: () => Date;
  fetch?: FetchLike;
  /** Testlar uchun (secret-box'siz). */
  loadConfig?: (db: SqlExecutor) => Promise<TelegramConfig | null>;
};

const toDate = (v: unknown): Date | null => {
  if (v === null || v === undefined) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
};

const tashkent = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  })
    .format(d)
    .replace(/^(\d{2})\/(\d{2})\/(\d{4}),/, "$3-$2-$1");

export function hemis429Text(p: { last429At: Date; pausedUntil: Date | null; count: number; now: Date }): string {
  const lines = [
    "Tyutor ERP: HEMIS 429 (so'rovlar limiti oshdi)",
    `Oxirgi 429: ${tashkent(p.last429At)} (Toshkent)`,
    p.pausedUntil && p.pausedUntil.getTime() > p.now.getTime()
      ? `Circuit breaker: barcha HEMIS chaqiruvlari ${tashkent(p.pausedUntil)} gacha to'xtatilgan`
      : "Circuit breaker: pauza tugagan",
    `So'nggi 60 daqiqada 429 soni: ${p.count}`,
    "Batafsil: Sozlamalar -> Integratsiyalar -> HEMIS so'rovlari",
  ];
  return lines.join("\n");
}

export async function runHemis429Alert(deps: Hemis429Deps): Promise<Hemis429AlertResult> {
  const now = (deps.now ?? (() => new Date()))();
  const [st] = rowsOf(await deps.db.execute(sql`select last_429_at, paused_until from hemis_rate_state where bucket = 'hemis' limit 1`));
  const last429At = toDate(st?.last_429_at);
  if (!last429At) return { status: "no_429" };
  const lastIso = last429At.toISOString();
  if (now.getTime() - last429At.getTime() > HEMIS_429_LOOKBACK_MS) return { status: "stale", last429At: lastIso };

  const [prev] = rowsOf(
    await deps.db.execute(sql`
      select result from jobs
       where kind = ${HEMIS_429_ALERT_KIND} and status = 'done' and result ->> 'status' = 'sent'
       order by finished_at desc nulls last limit 1`),
  );
  const prevRes = (typeof prev?.result === "string" ? JSON.parse(prev.result) : prev?.result) as { notified429At?: string; notifiedAt?: string } | undefined;
  const prev429 = toDate(prevRes?.notified429At);
  const prevAt = toDate(prevRes?.notifiedAt);
  if (prev429 && prev429.getTime() >= last429At.getTime()) return { status: "already_notified", last429At: lastIso };
  if (prevAt && now.getTime() - prevAt.getTime() < HEMIS_429_COOLDOWN_MS) return { status: "cooldown", last429At: lastIso };

  const cfg = await (deps.loadConfig ?? loadTelegramConfig)(deps.db);
  if (!cfg) return { status: "not_configured", last429At: lastIso };

  const since = new Date(now.getTime() - 60 * 60_000).toISOString();
  const [c] = rowsOf(await deps.db.execute(sql`select count(*)::int as n from hemis_request_log where rate_limited and at >= ${since}::timestamptz`));
  const count = Math.max(1, Number(c?.n ?? 0));
  await sendTelegram(cfg, hemis429Text({ last429At, pausedUntil: toDate(st?.paused_until), count, now }), deps.fetch);
  return { status: "sent", notified429At: lastIso, notifiedAt: now.toISOString(), count };
}

let registered = false;

/** Faqat worker (`src/server/jobs/handlers.ts`). Takroriy chaqiruv xavfsiz. */
export function registerNotifyJobs(): void {
  if (registered) return;
  registered = true;
  registerJob({
    kind: HEMIS_429_ALERT_KIND,
    owner: "B3",
    flag: "notify.telegram",
    maxAttempts: 3,
    handler: (_p, ctx) => runHemis429Alert({ db: ctx.db }),
  });
  // D-121 (prod worker): navbat, monitoring, xulosalar. Telegram yuborish flag'i `notify()` ichida tekshiriladi.
  registerJob({ kind: "notify:outbox", owner: "B3", maxAttempts: 1, handler: async (_p, ctx) => (await import("./outbox")).dispatchOutbox({ db: ctx.db }) });
  registerJob({
    kind: "notify:monitor",
    owner: "B3",
    maxAttempts: 1,
    handler: async () => {
      const m = await import("./runner");
      const r = await m.runMonitor();
      await (await import("./digests")).scanEvents();
      return r;
    },
  });
  registerJob({ kind: "notify:digests", owner: "B3", maxAttempts: 2, handler: async () => (await import("./digests")).runScheduledDigests() });
}
