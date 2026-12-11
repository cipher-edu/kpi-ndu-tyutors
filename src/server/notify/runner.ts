/**
 * D-121 · Bildirishnoma sikli (dev — server ichidagi taymer, prod — worker ishlari):
 *  - har daqiqa: Telegram navbati (`dispatchOutbox`);
 *  - har 5 daqiqa: monitoring tekshiruvlari, hodisa skanerlari (KPI qaytarildi, tashrif qarori);
 *  - kuniga bir marta 06:00 dan keyin (Toshkent) yoki tungi sinxron tugashi bilan: rejalashtirilgan xulosalar.
 * Monitoring ogohlantirishi superadmin'larga (`monitoring.alert`, urgent) va adminlar chatiga (`meta.chat_id`, bo'lsa) yuboriladi.
 */
import "server-only";
import { db } from "../../db/client";
import { loadBotConfig } from "./bot";
import { runScheduledDigests, scanEvents } from "./digests";
import { runMonitorCycle, type AlertInput } from "./monitor";
import { notify, usersWithRole } from "./notify";
import { dispatchOutbox, enqueueOutbox, tashkentHour } from "./outbox";

export async function notifyAdmins(a: AlertInput, alertId: string, now: Date): Promise<void> {
  const admins = await usersWithRole("superadmin");
  const payload = { title: a.title, body: a.body, dedupeKey: `alert:${alertId}:${now.toISOString()}` };
  for (const id of new Set(admins.map((x) => x.userId))) await notify(id, "monitoring.alert", payload, { now, urgent: true });
  const cfg = await loadBotConfig(db).catch(() => null);
  if (cfg?.adminChatId) {
    await enqueueOutbox(db, { chatId: cfg.adminChatId, type: "monitoring.alert", text: `Tyutor ERP: ${a.title}${a.body ? `\n${a.body}` : ""}`, urgent: true, dedupeKey: `admin_chat:${alertId}:${now.toISOString()}` }, now);
  }
}

export async function runMonitor(now = new Date()) {
  return runMonitorCycle(db, { now, notifyAdmins });
}

type RunnerState = { lastMonitor: number; lastDigestDay: string | null; busy: boolean };
const g = globalThis as unknown as { __notifyRunner?: RunnerState };
const st = () => (g.__notifyRunner ??= { lastMonitor: 0, lastDigestDay: null, busy: false });
const tDay = (d: Date) => new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10);

/** Tungi sinxron tugagach (dev-nightly / worker `sync:all`): xulosalar + monitoring darhol. */
export async function afterNightly(now = new Date()): Promise<void> {
  try {
    await runScheduledDigests(now);
    st().lastDigestDay = tDay(now);
    await runMonitor(now);
    st().lastMonitor = now.getTime();
  } catch (e) {
    console.warn(JSON.stringify({ level: "warn", event: "notify.after_nightly_failed", code: e instanceof Error ? e.name : "error" }));
  }
}

/** Bitta tik (dev taymeri har 60 s chaqiradi). Parallel tik yo'q. */
export async function notifyTick(now = new Date()): Promise<void> {
  const s = st();
  if (s.busy) return;
  s.busy = true;
  try {
    if (now.getTime() - s.lastMonitor >= 5 * 60_000) {
      s.lastMonitor = now.getTime();
      await runMonitor(now).catch(() => undefined);
      await scanEvents(now).catch(() => undefined);
    }
    if (s.lastDigestDay !== tDay(now) && tashkentHour(now) >= 6) {
      s.lastDigestDay = tDay(now);
      await runScheduledDigests(now).catch(() => undefined);
    }
    await dispatchOutbox({ db, now: () => new Date() });
  } catch (e) {
    console.warn(JSON.stringify({ level: "warn", event: "notify.tick_failed", code: e instanceof Error ? e.name : "error" }));
  } finally {
    s.busy = false;
  }
}
