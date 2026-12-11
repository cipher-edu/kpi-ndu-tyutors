/**
 * D-121 · `POST /api/telegram/webhook` — Telegram bot webhook (sessiyasiz, Origin'siz; middleware ochiq ro'yxatida).
 * Himoya: `X-Telegram-Bot-Api-Secret-Token` = HMAC(token) — timing-safe; mos kelmasa 404 (mavjudligi oshkor qilinmaydi).
 * Bot sozlanmagan → 404. Javob — Bot API metod obyekti (masalan `sendMessage`) yoki `{ok:true}`; tana ≤ 64 KB.
 * Telegram webhook'ni o'rnatish: Sozlamalar → Monitoring → "Telegram bot" (setWebhook, secret_token bilan).
 */
import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { loadBotConfig, SECRET_HEADER, verifyWebhookSecret } from "@/server/notify/bot";
import { handleTelegramUpdate, type TgUpdate } from "@/server/notify/webhook";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY = 64 * 1024;
const nf = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request): Promise<Response> {
  const cfg = await loadBotConfig(db).catch(() => null);
  if (!cfg || !verifyWebhookSecret(req.headers.get(SECRET_HEADER), cfg.token)) return nf();
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) return NextResponse.json({ ok: true });
  let update: TgUpdate;
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) return NextResponse.json({ ok: true });
    update = JSON.parse(raw) as TgUpdate;
  } catch {
    return NextResponse.json({ ok: true });
  }
  try {
    const reply = await handleTelegramUpdate(update);
    return NextResponse.json(reply ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.warn(JSON.stringify({ level: "warn", event: "telegram.webhook_failed", code: e instanceof Error ? e.name : "error" }));
    // 200 — Telegram qayta-qayta yubormasin (xato server logida).
    return NextResponse.json({ ok: true });
  }
}
