/**
 * D-121 · Telegram navbati (`notify_outbox`): qayta urinish + rate limit + yuborish oynasi.
 *
 *  - Rate limit (Telegram qoidasi): umumiy ≤ 30 xabar/s, bitta chatga ≤ 1 xabar/s (`RateGate`, jarayon ichida).
 *  - Yuborish oynasi (Asia/Tashkent): tungi oyna 00:00–06:00 (tungi sinxrondan keyin) va kunduz 08:00–20:00.
 *    `urgent` (monitoring ogohlantirishlari) — har doim.
 *  - Xato: 429 → `retry_after` dan keyin (urinish sanalmaydi); 5xx/tarmoq → eksponensial (30 s · 2^n, ≤ 1 soat), `max_attempts` dan
 *    keyin `failed`; 403 (bot bloklangan) → `user_telegram.blocked=true`, `failed`; 400 → `failed`; 401/404 (token yaroqsiz) → sikl to'xtaydi.
 *  - Bot sozlanmagan → hech narsa yuborilmaydi; 24 soatdan eski navbat `skipped` (`not_configured`).
 * Navbat matnida PII minimal (shablonlar `types.ts`), `last_error` — faqat qisqa kod.
 */
import "server-only";
import { sql } from "drizzle-orm";
import { rowsOf, type SqlExecutor } from "../jobs";
import { loadBotConfig, sendTelegramMessage, type BotConfig } from "./bot";

export const GLOBAL_PER_SEC = 30;
export const PER_CHAT_MS = 1000;
export const DAY_WINDOW = { fromHour: 8, toHour: 20 } as const;
export const NIGHT_WINDOW = { fromHour: 0, toHour: 6 } as const;

/** Toshkent soati (UTC+5, DST yo'q). */
export const tashkentHour = (d: Date) => (d.getUTCHours() + 5) % 24;

export function sendWindowOpen(now: Date): boolean {
  const h = tashkentHour(now);
  return (h >= DAY_WINDOW.fromHour && h < DAY_WINDOW.toHour) || (h >= NIGHT_WINDOW.fromHour && h < NIGHT_WINDOW.toHour);
}

export function backoffMs(attempts: number): number {
  return Math.min(3600_000, 30_000 * 2 ** Math.max(0, attempts - 1));
}

/** Sirpanuvchi 1 s oyna (umumiy) + chat bo'yicha oxirgi yuborish. `waitFor` — kutish (ms), `record` — yuborildi. */
export class RateGate {
  private sent: number[] = [];
  private lastByChat = new Map<string, number>();
  constructor(
    readonly globalPerSec = GLOBAL_PER_SEC,
    readonly perChatMs = PER_CHAT_MS,
  ) {}

  waitFor(chatId: string, nowMs: number): number {
    this.sent = this.sent.filter((t) => nowMs - t < 1000);
    const g = this.sent.length >= this.globalPerSec ? 1000 - (nowMs - this.sent[0]) : 0;
    const last = this.lastByChat.get(chatId);
    const c = last !== undefined && nowMs - last < this.perChatMs ? this.perChatMs - (nowMs - last) : 0;
    return Math.max(0, g, c);
  }

  record(chatId: string, nowMs: number): void {
    this.sent.push(nowMs);
    this.lastByChat.set(chatId, nowMs);
    if (this.lastByChat.size > 5000) {
      for (const [k, t] of this.lastByChat) if (nowMs - t > 10_000) this.lastByChat.delete(k);
    }
  }
}

const gg = globalThis as unknown as { __tgGate?: RateGate };
export const sharedGate = () => (gg.__tgGate ??= new RateGate());

export type EnqueueOutboxInput = {
  userId?: string | null;
  chatId: string;
  type: string;
  text: string;
  urgent?: boolean;
  dedupeKey?: string | null;
  expiresAt?: Date | null;
  maxAttempts?: number;
};

/** Navbatga qo'yish (dedupe_key bo'yicha takrorlanmaydi). `true` — yangi qator. */
export async function enqueueOutbox(db: SqlExecutor, e: EnqueueOutboxInput, now = new Date()): Promise<boolean> {
  const r = rowsOf(
    await db.execute(sql`
      insert into notify_outbox (user_id, chat_id, type, text, urgent, dedupe_key, expires_at, max_attempts, next_attempt_at, created_at)
      values (${e.userId ?? null}, ${e.chatId}, ${e.type}, ${e.text.slice(0, 3500)}, ${e.urgent ?? false}, ${e.dedupeKey ?? null},
              ${e.expiresAt ? e.expiresAt.toISOString() : null}::timestamptz, ${e.maxAttempts ?? 5}, ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz)
      on conflict do nothing
      returning id`),
  );
  return r.length > 0;
}

export type DispatchResult = {
  status: "ok" | "not_configured" | "unauthorized" | "window_closed";
  sent: number;
  retried: number;
  failed: number;
  skipped: number;
};

export type DispatchDeps = {
  db: SqlExecutor;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  limit?: number;
  /** Bitta siklning eng uzun davomi (ms). */
  budgetMs?: number;
  gate?: RateGate;
  loadConfig?: (db: SqlExecutor) => Promise<BotConfig | null>;
};

const iso = (d: Date) => d.toISOString();

export async function dispatchOutbox(deps: DispatchDeps): Promise<DispatchResult> {
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const gate = deps.gate ?? sharedGate();
  const db = deps.db;
  const out: DispatchResult = { status: "ok", sent: 0, retried: 0, failed: 0, skipped: 0 };
  const start = now();

  const cfg = await (deps.loadConfig ?? loadBotConfig)(db);
  if (!cfg) {
    const old = rowsOf(
      await db.execute(sql`update notify_outbox set status = 'skipped', last_error = 'not_configured'
        where status = 'queued' and created_at < ${iso(new Date(start.getTime() - 24 * 3600_000))}::timestamptz returning id`),
    );
    return { ...out, status: "not_configured", skipped: old.length };
  }
  const open = sendWindowOpen(start);
  const rows = rowsOf(
    await db.execute(sql`
      select id, chat_id, text, urgent, attempts, max_attempts, expires_at from notify_outbox
       where status = 'queued' and next_attempt_at <= ${iso(start)}::timestamptz and (urgent or ${open})
       order by urgent desc, created_at asc limit ${deps.limit ?? 120}`),
  );
  if (!rows.length && !open) return { ...out, status: "window_closed" };

  for (const r of rows) {
    const t = now();
    if (t.getTime() - start.getTime() > (deps.budgetMs ?? 25_000)) break;
    const id = String(r.id);
    const chatId = String(r.chat_id);
    const exp = r.expires_at ? new Date(r.expires_at as string) : null;
    if (exp && exp.getTime() <= t.getTime()) {
      await db.execute(sql`update notify_outbox set status = 'skipped', last_error = 'expired' where id = ${id}::uuid`);
      out.skipped++;
      continue;
    }
    const wait = gate.waitFor(chatId, t.getTime());
    if (wait > 0) await sleep(wait);
    const res = await sendTelegramMessage(cfg.token, chatId, String(r.text));
    gate.record(chatId, now().getTime());
    const attempts = Number(r.attempts) + 1;
    if (res.ok) {
      await db.execute(sql`update notify_outbox set status = 'sent', attempts = ${attempts}, sent_at = ${iso(now())}::timestamptz, last_error = null where id = ${id}::uuid`);
      await db.execute(sql`update user_telegram set last_sent_at = ${iso(now())}::timestamptz where chat_id = ${chatId}`);
      out.sent++;
      continue;
    }
    if (res.status === 429) {
      const next = new Date(now().getTime() + (res.retryAfterS ?? 30) * 1000);
      await db.execute(sql`update notify_outbox set next_attempt_at = ${iso(next)}::timestamptz, last_error = 'http_429' where id = ${id}::uuid`);
      out.retried++;
      continue;
    }
    if (res.status === 403) {
      await db.execute(sql`update user_telegram set blocked = true where chat_id = ${chatId}`);
      await db.execute(sql`update notify_outbox set status = 'failed', attempts = ${attempts}, last_error = 'blocked' where id = ${id}::uuid`);
      out.failed++;
      continue;
    }
    if (res.status === 400) {
      await db.execute(sql`update notify_outbox set status = 'failed', attempts = ${attempts}, last_error = 'bad_request' where id = ${id}::uuid`);
      out.failed++;
      continue;
    }
    // 401/404 — token yaroqsiz: qolganlarini ham yubora olmaymiz, sikl to'xtaydi (urinish sanaladi).
    const fatalToken = res.status === 401 || res.status === 404;
    if (attempts >= Number(r.max_attempts)) {
      await db.execute(sql`update notify_outbox set status = 'failed', attempts = ${attempts}, last_error = ${res.code} where id = ${id}::uuid`);
      out.failed++;
    } else {
      const next = new Date(now().getTime() + backoffMs(attempts));
      await db.execute(sql`update notify_outbox set attempts = ${attempts}, next_attempt_at = ${iso(next)}::timestamptz, last_error = ${res.code} where id = ${id}::uuid`);
      out.retried++;
    }
    if (fatalToken) return { ...out, status: "unauthorized" };
  }
  return out;
}

export type OutboxStats = { queued: number; sent24h: number; failed24h: number; lastSentAt: string | null; lastError: string | null };

export async function outboxStats(db: SqlExecutor, now = new Date()): Promise<OutboxStats> {
  const since = iso(new Date(now.getTime() - 24 * 3600_000));
  const [r] = rowsOf(
    await db.execute(sql`select count(*) filter (where status = 'queued')::int q,
      count(*) filter (where status = 'sent' and sent_at >= ${since}::timestamptz)::int s,
      count(*) filter (where status = 'failed' and created_at >= ${since}::timestamptz)::int f,
      max(sent_at) last_sent,
      (select last_error from notify_outbox where last_error is not null order by created_at desc limit 1) last_error
      from notify_outbox`),
  );
  return {
    queued: Number(r?.q ?? 0),
    sent24h: Number(r?.s ?? 0),
    failed24h: Number(r?.f ?? 0),
    lastSentAt: r?.last_sent ? new Date(r.last_sent as string).toISOString() : null,
    lastError: (r?.last_error as string | null) ?? null,
  };
}
