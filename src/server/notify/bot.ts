/**
 * D-121 · Telegram bot konfiguratsiyasi va Bot API chaqiruvi (paketsiz `fetch`).
 *
 * Token — FAQAT `integration_secrets['telegram.bot'].sealed` (Sozlamalar → Integratsiyalar; env'da yo'q).
 * Ochiq sozlamalar `meta` da: `bot_username` (deep-link uchun), `chat_id` (adminlar chati, ixtiyoriy).
 * Token yo'q → hamma joyda aniq holat "Telegram sozlanmagan" (`BotStatus.reason = "not_configured"`).
 *
 * Webhook maxfiy kaliti: `HMAC-SHA256(token, "tyutor-erp:webhook")` base64url (43 belgi) — alohida saqlanmaydi,
 * token almashsa o'zi o'zgaradi. Telegram uni `X-Telegram-Bot-Api-Secret-Token` sarlavhasida yuboradi.
 * Token hech qachon log/xato/javobga chiqmaydi (URL ichida bo'lgani uchun tarmoq xatosi matni tashlab yuboriladi).
 * Testlar `configureTelegramFetch(mock)` bilan — real api.telegram.org'ga so'rov yo'q.
 */
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { rowsOf, type SqlExecutor } from "../jobs";
import { open } from "../security";

export const TELEGRAM_SECRET_KEY = "telegram.bot";
const API = "https://api.telegram.org";
const TIMEOUT_MS = 10_000;
export const WEBHOOK_PATH = "/api/telegram/webhook";
export const SECRET_HEADER = "x-telegram-bot-api-secret-token";

export type BotConfig = { token: string; username: string | null; adminChatId: string | null };
export type BotStatus =
  | { configured: false; reason: "not_configured"; message: string }
  | { configured: true; reason: "ok" | "no_username"; username: string | null; adminChat: boolean; message: string };

export type TgResponse = { ok: boolean; status: number; json?: () => Promise<unknown> };
export type TgFetch = (url: string, init: RequestInit) => Promise<TgResponse>;

const g = globalThis as unknown as { __tgFetch?: TgFetch | null };

/** Testlar/e2e: Telegram'ga chiqmaydigan mock (`null` — standart `fetch`). */
export function configureTelegramFetch(fn: TgFetch | null): void {
  g.__tgFetch = fn;
}
function tgFetch(): TgFetch {
  return g.__tgFetch ?? (fetch as unknown as TgFetch);
}

function parseMeta(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
}

export const USERNAME_RE = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;
export const CHAT_ID_RE = /^-?\d{1,20}$/;

export async function loadBotConfig(db: SqlExecutor): Promise<BotConfig | null> {
  const [row] = rowsOf(await db.execute(sql`select sealed, meta from integration_secrets where key = ${TELEGRAM_SECRET_KEY} limit 1`));
  if (!row) return null;
  let token: string | null = null;
  try {
    token = open(row.sealed as string | null, `integration:${TELEGRAM_SECRET_KEY}`)?.trim() ?? null;
  } catch {
    token = null;
  }
  if (!token) return null;
  const meta = parseMeta(row.meta);
  const u = typeof meta.bot_username === "string" ? meta.bot_username.replace(/^@/, "").trim() : "";
  const c = typeof meta.chat_id === "number" ? String(meta.chat_id) : typeof meta.chat_id === "string" ? meta.chat_id.trim() : "";
  return { token, username: USERNAME_RE.test(u) ? u : null, adminChatId: CHAT_ID_RE.test(c) ? c : null };
}

export function botStatusOf(cfg: BotConfig | null): BotStatus {
  if (!cfg) return { configured: false, reason: "not_configured", message: "Telegram sozlanmagan: bot tokeni kiritilmagan (Sozlamalar → Integratsiyalar → Telegram bot)." };
  if (!cfg.username) return { configured: true, reason: "no_username", username: null, adminChat: !!cfg.adminChatId, message: "Bot tokeni bor, lekin bot nomi (username) kiritilmagan — ulash havolasi yaratilmaydi." };
  return { configured: true, reason: "ok", username: cfg.username, adminChat: !!cfg.adminChatId, message: `Bot: @${cfg.username}` };
}

export function webhookSecret(token: string): string {
  return createHmac("sha256", token).update("tyutor-erp:webhook").digest("base64url");
}

/** `X-Telegram-Bot-Api-Secret-Token` tekshiruvi (timing-safe). */
export function verifyWebhookSecret(header: string | null | undefined, token: string): boolean {
  if (!header) return false;
  const want = webhookSecret(token);
  return header.length === want.length && timingSafeEqual(Buffer.from(header), Buffer.from(want));
}

export type TgResult = { ok: true; data: unknown } | { ok: false; status: number | null; code: string; retryAfterS?: number };

/** Bot API chaqiruvi. Xato kodi qisqa (`http_429`, `network` …) — token/matn yo'q. */
export async function telegramCall(token: string, method: string, body: Record<string, unknown>, timeoutMs = TIMEOUT_MS): Promise<TgResult> {
  let res: TgResponse;
  try {
    res = await tgFetch()(`${API}/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch {
    return { ok: false, status: null, code: "network" };
  }
  let data: unknown = null;
  try {
    data = res.json ? await res.json() : null;
  } catch {
    data = null;
  }
  if (res.ok) return { ok: true, data: (data as { result?: unknown } | null)?.result ?? data };
  const retry = Number((data as { parameters?: { retry_after?: unknown } } | null)?.parameters?.retry_after);
  return { ok: false, status: res.status, code: `http_${res.status}`, ...(Number.isFinite(retry) && retry > 0 ? { retryAfterS: Math.min(retry, 3600) } : {}) };
}

export async function sendTelegramMessage(token: string, chatId: string, text: string): Promise<TgResult> {
  return telegramCall(token, "sendMessage", { chat_id: chatId, text: text.slice(0, 3500), disable_web_page_preview: true });
}

/** Deep-link: `https://t.me/<bot>?start=<token>`. */
export function deepLink(username: string, token: string): string {
  return `https://t.me/${username}?start=${token}`;
}
