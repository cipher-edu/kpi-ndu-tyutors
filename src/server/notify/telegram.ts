/**
 * B3 · Telegram yuboruvchi (ARCHITECTURE §11 `notify.telegram`). Paketsiz — `fetch` (Bot API `sendMessage`).
 *
 * Sozlama faqat `integration_secrets['telegram.bot']` dan (§14: Telegram kaliti env'da YO'Q):
 *   sealed = bot token (secret-box, aad `integration:telegram.bot` — B2 `hemis/config` bilan bir xil konvensiya),
 *   meta.chat_id = adminlar chati (sir emas).
 * Token hech qachon log/xato/natijaga chiqmaydi: tarmoq xatosi asl xabarsiz qayta tashlanadi (URL ichida token bor).
 */
import "server-only";
import { sql } from "drizzle-orm";
import { PermanentJobError, rowsOf, type SqlExecutor } from "../jobs";
import { open } from "../security";

export const TELEGRAM_SECRET_KEY = "telegram.bot";
const API = "https://api.telegram.org";
const TIMEOUT_MS = 10_000;
const MAX_TEXT = 3500;

export type TelegramConfig = { token: string; chatId: string };
export type FetchLike = (url: string, init: RequestInit) => Promise<Pick<Response, "ok" | "status">>;

/** Sozlanmagan / ochilmagan / chat_id yo'q → null (xato emas: ogohlantirish shunchaki yuborilmaydi). */
export async function loadTelegramConfig(db: SqlExecutor): Promise<TelegramConfig | null> {
  const [row] = rowsOf(await db.execute(sql`select sealed, meta from integration_secrets where key = ${TELEGRAM_SECRET_KEY} limit 1`));
  if (!row) return null;
  const token = open(row.sealed as string | null, `integration:${TELEGRAM_SECRET_KEY}`)?.trim();
  let meta = row.meta as unknown;
  if (typeof meta === "string") {
    try {
      meta = JSON.parse(meta);
    } catch {
      meta = {};
    }
  }
  const raw = (meta as { chat_id?: unknown } | null)?.chat_id;
  const chatId = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (!token || !/^-?\d+$|^@[A-Za-z0-9_]{5,}$/.test(chatId)) return null;
  return { token, chatId };
}

export class TelegramSendError extends Error {
  readonly status: number | null;
  readonly retryable: boolean;
  constructor(status: number | null) {
    super(status === null ? "Telegram: tarmoq xatosi" : `Telegram: sendMessage ${status}`);
    this.name = "TelegramSendError";
    this.status = status;
    this.retryable = status === null || status === 429 || status >= 500;
  }
}

/** Oddiy matn (parse_mode yo'q — HTML/Markdown in'ektsiyasi yo'q). 4xx (429 dan tashqari) → `PermanentJobError`. */
export async function sendTelegram(cfg: TelegramConfig, text: string, fetchImpl: FetchLike = fetch): Promise<void> {
  let res: Pick<Response, "ok" | "status">;
  try {
    res = await fetchImpl(`${API}/bot${cfg.token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: cfg.chatId, text: text.slice(0, MAX_TEXT), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new TelegramSendError(null);
  }
  if (res.ok) return;
  const err = new TelegramSendError(res.status);
  if (!err.retryable) throw new PermanentJobError(err.message);
  throw err;
}
