/**
 * D-121 · LOCAL dev (PGlite, alohida worker yo'q — D-61/D-74 naqshi): dev server ichida bildirishnoma taymeri (60 s) va
 * ixtiyoriy Telegram long-polling (`TELEGRAM_POLLING=true`, webhook o'rniga — faqat dev; bot sozlanmagan bo'lsa ishlamaydi).
 * Shart: NODE_ENV=development va DEV_INPROC_SYNC=true. Prod — worker (`notify:*` ishlari) va webhook.
 * Polling: `getUpdates` (timeout 25 s); 409 (webhook o'rnatilgan) → polling to'xtaydi. Token log'ga chiqmaydi.
 */
import "server-only";
import { db } from "../../db/client";
import { loadBotConfig, telegramCall } from "./bot";
import { notifyTick } from "./runner";
import { handleTelegramUpdate, type TgUpdate } from "./webhook";

const g = globalThis as unknown as { __devNotifyTimer?: ReturnType<typeof setInterval>; __devTgPolling?: boolean };

async function pollLoop(): Promise<void> {
  let offset = 0;
  while (g.__devTgPolling) {
    const cfg = await loadBotConfig(db).catch(() => null);
    if (!cfg) {
      await new Promise((r) => setTimeout(r, 60_000));
      continue;
    }
    const r = await telegramCall(cfg.token, "getUpdates", { offset, timeout: 25, allowed_updates: ["message"] }, 35_000);
    if (!r.ok) {
      if (r.status === 409) {
        console.warn(JSON.stringify({ level: "warn", event: "telegram.polling_stopped", reason: "webhook_set" }));
        g.__devTgPolling = false;
        return;
      }
      await new Promise((res) => setTimeout(res, 10_000));
      continue;
    }
    for (const u of (Array.isArray(r.data) ? r.data : []) as TgUpdate[]) {
      offset = Math.max(offset, Number(u.update_id ?? 0) + 1);
      try {
        const reply = await handleTelegramUpdate(u);
        if (reply) await telegramCall(cfg.token, reply.method, { chat_id: reply.chat_id, text: reply.text });
      } catch {
        /* keyingi yangilanish */
      }
    }
  }
}

export function startDevNotify(): void {
  if (process.env.NODE_ENV !== "development" || process.env.DEV_INPROC_SYNC !== "true") return;
  if (!g.__devNotifyTimer) {
    g.__devNotifyTimer = setInterval(() => void notifyTick(), 60_000);
    console.info(JSON.stringify({ level: "info", event: "notify.dev_runner_armed", everyS: 60 }));
  }
  if (process.env.TELEGRAM_POLLING === "true" && !g.__devTgPolling) {
    g.__devTgPolling = true;
    void pollLoop();
    console.info(JSON.stringify({ level: "info", event: "telegram.polling_started" }));
  }
}
