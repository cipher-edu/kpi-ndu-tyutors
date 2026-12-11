/**
 * D-74 — LOCAL (PGlite, bitta jarayon, alohida worker yo'q): dev server ichida tungi sinxron. Har 30 s tekshiradi:
 * Toshkent vaqti FULL_WINDOW (00:00–05:59) ichida va bugun hali `cron` tungi run bo'lmagan bo'lsa → `runNightly()`. Prod'da ishlamaydi
 * (u yerda worker + scheduler `sync:all` 00:00). 00:00 da band bo'lsa (qo'lda sinxron) — oyna ichida keyinroq yetib oladi. Qo'lda dev sinxroni bilan bir vaqtda ishlamaydi (`__devSync.running`).
 */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../../db/client";
import { runNightly } from "./nightly";
import { FULL_WINDOW } from "./types";

type DevState = { running: boolean; resource?: string; startedAt?: string; finishedAt?: string; lastError?: string | null };
const g = globalThis as unknown as { __devSync?: DevState; __devNightlyTimer?: ReturnType<typeof setInterval> };

function tashkent(now = new Date()): { day: string; hour: number } {
  const t = new Date(now.getTime() + 5 * 3600_000);
  return { day: t.toISOString().slice(0, 10), hour: t.getUTCHours() };
}

async function ranTonight(day: string): Promise<boolean> {
  // Toshkent kuni boshidan (UTC −5 soat) beri cron trigger'li run bormi
  const fromUtc = new Date(`${day}T00:00:00+05:00`).toISOString();
  const r = (await db.execute(sql`select 1 from sync_runs where trigger = 'cron' and started_at >= ${fromUtc} limit 1`)) as unknown as { rows?: unknown[] };
  return ((r.rows ?? (r as unknown as unknown[])) as unknown[]).length > 0;
}

export function startDevNightly(): void {
  if (process.env.NODE_ENV !== "development" || process.env.DEV_INPROC_SYNC !== "true") return;
  if (g.__devNightlyTimer) return;
  g.__devSync ??= { running: false };
  g.__devNightlyTimer = setInterval(() => {
    void (async () => {
      const { day, hour } = tashkent();
      const st = g.__devSync!;
      if (hour < FULL_WINDOW.fromHour || hour >= FULL_WINDOW.toHour || st.running) return;
      if (await ranTonight(day).catch(() => true)) return;
      st.running = true;
      st.resource = "nightly";
      st.startedAt = new Date().toISOString();
      st.lastError = null;
      console.info(JSON.stringify({ level: "info", event: "sync.dev_nightly_start", day }));
      try {
        await runNightly({ trigger: "cron" });
        // D-121: tungi sinxrondan keyin — bildirishnoma xulosalari va monitoring (sinxron xatosi ogohlantirishi).
        await import("../notify/runner").then((m) => m.afterNightly()).catch(() => undefined);
      } catch (e) {
        st.lastError = e instanceof Error ? e.name : "error";
      } finally {
        st.running = false;
        st.finishedAt = new Date().toISOString();
      }
    })();
  }, 30_000);
  console.info(JSON.stringify({ level: "info", event: "sync.dev_nightly_armed", at: "00:00 Asia/Tashkent" }));
}
