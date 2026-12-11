/**
 * D-121 · Umumiy `notify(userId, type, payload)` — boshqa modullar (tashriflar, KPI) shu funksiyani chaqiradi:
 *
 *   import { notify } from "@/server/notify";
 *   await notify(tutorUserId, "visit.rejected", { visitId, studentName, visitedAt, reason });
 *   await notify(tutorUserId, "visit.approved", { visitId, studentName, visitedAt });
 *
 * Qadamlar: (1) admin global kaliti (`app_settings['notify.types']`, standart — yoqilgan) o'chiq → hech narsa;
 * (2) ilova ichidagi bildirishnoma (`notifications`, dedupe_key bo'yicha bir marta); (3) Telegram — `notify.telegram` flagi,
 * bot sozlangan, foydalanuvchi bog'langan (bloklanmagan) va o'z sozlamasida yoqilgan bo'lsa → `notify_outbox` (navbat).
 * Hech qachon xato tashlamaydi (chaqiruvchi amalini buzmaydi) — natija holati qaytariladi.
 */
import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { notificationPrefs, notifications, userTelegram } from "../../db/schema/notify";
import { appSettings } from "../../db/schema/settings";
import { isFeatureEnabled } from "../settings";
import { loadBotConfig } from "./bot";
import { enqueueOutbox } from "./outbox";
import { isNotifyType, NOTIFY_TYPE_META, NOTIFY_TYPES, renderNotification, telegramText, type NotifyType } from "./types";

export const GLOBAL_TYPES_KEY = "notify.types";

export type NotifyResult = {
  status: "ok" | "disabled" | "duplicate" | "invalid" | "error";
  inApp: boolean;
  telegram: "queued" | "duplicate" | "not_configured" | "flag_off" | "not_linked" | "blocked" | "user_off" | "skipped";
};

export async function getGlobalTypes(): Promise<Record<NotifyType, boolean>> {
  const out = Object.fromEntries(NOTIFY_TYPES.map((t) => [t, true])) as Record<NotifyType, boolean>;
  try {
    const [r] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, GLOBAL_TYPES_KEY)).limit(1);
    const v = r?.value;
    if (v && typeof v === "object") for (const [k, b] of Object.entries(v as Record<string, unknown>)) if (isNotifyType(k) && typeof b === "boolean") out[k] = b;
  } catch {
    /* sozlama o'qilmasa — standart */
  }
  return out;
}

export async function getUserPrefs(userId: string): Promise<Record<NotifyType, boolean>> {
  const out = Object.fromEntries(NOTIFY_TYPES.map((t) => [t, true])) as Record<NotifyType, boolean>;
  const rows = await db.select({ type: notificationPrefs.type, telegram: notificationPrefs.telegram }).from(notificationPrefs).where(eq(notificationPrefs.userId, userId));
  for (const r of rows) if (isNotifyType(r.type)) out[r.type] = r.telegram;
  return out;
}

export async function setUserPref(userId: string, type: NotifyType, telegram: boolean): Promise<void> {
  await db
    .insert(notificationPrefs)
    .values({ userId, type, telegram, updatedAt: new Date() })
    .onConflictDoUpdate({ target: [notificationPrefs.userId, notificationPrefs.type], set: { telegram, updatedAt: new Date() } });
}

export type NotifyOptions = { now?: Date; urgent?: boolean; expiresAt?: Date | null; skipInApp?: boolean };

export async function notify(userId: string, type: NotifyType, payload: Record<string, unknown> = {}, opts: NotifyOptions = {}): Promise<NotifyResult> {
  if (!isNotifyType(type) || !/^[0-9a-f-]{36}$/i.test(userId)) return { status: "invalid", inApp: false, telegram: "skipped" };
  try {
    const global = await getGlobalTypes();
    if (!global[type]) return { status: "disabled", inApp: false, telegram: "skipped" };
    const now = opts.now ?? new Date();
    const r = renderNotification(type, payload);
    const meta = NOTIFY_TYPE_META[type];

    let inApp = false;
    if (!opts.skipInApp) {
      const ins = await db
        .insert(notifications)
        .values({ userId, type, kind: meta.kind, title: r.title, body: r.body, link: r.link, dedupeKey: r.dedupeKey, createdAt: now })
        .onConflictDoNothing()
        .returning({ id: notifications.id });
      inApp = ins.length > 0;
      if (!inApp && r.dedupeKey) return { status: "duplicate", inApp: false, telegram: "duplicate" };
    }

    if (!(await isFeatureEnabled("notify.telegram"))) return { status: "ok", inApp, telegram: "flag_off" };
    if (!(await loadBotConfig(db))) return { status: "ok", inApp, telegram: "not_configured" };
    const [link] = await db.select({ chatId: userTelegram.chatId, blocked: userTelegram.blocked }).from(userTelegram).where(eq(userTelegram.userId, userId)).limit(1);
    if (!link) return { status: "ok", inApp, telegram: "not_linked" };
    if (link.blocked) return { status: "ok", inApp, telegram: "blocked" };
    const prefs = await getUserPrefs(userId);
    if (!prefs[type]) return { status: "ok", inApp, telegram: "user_off" };
    const queued = await enqueueOutbox(
      db,
      {
        userId,
        chatId: link.chatId,
        type,
        text: telegramText(r, process.env.APP_ORIGIN?.trim() || null),
        urgent: opts.urgent ?? meta.urgent ?? false,
        dedupeKey: r.dedupeKey ? `${userId}:${type}:${r.dedupeKey}` : null,
        expiresAt: opts.expiresAt ?? null,
      },
      now,
    );
    return { status: "ok", inApp, telegram: queued ? "queued" : "duplicate" };
  } catch (e) {
    console.warn(JSON.stringify({ level: "warn", event: "notify.failed", type, code: e instanceof Error ? e.name : "error" }));
    return { status: "error", inApp: false, telegram: "skipped" };
  }
}

/** Rol bo'yicha faol foydalanuvchilar (ixtiyoriy fakultet). */
export async function usersWithRole(role: string, facultyId?: string | null): Promise<{ userId: string; facultyId: string | null }[]> {
  const res = await db.execute(sql`
    select distinct ur.user_id, ur.faculty_id from user_roles ur join users u on u.id = ur.user_id
     where ur.role = ${role} and u.status = 'active' and ur.valid_from <= now() and (ur.valid_to is null or ur.valid_to > now())
       ${facultyId ? sql`and ur.faculty_id = ${facultyId}::uuid` : sql``}`);
  const rows = ((res as unknown as { rows?: Record<string, unknown>[] }).rows ?? []) as Record<string, unknown>[];
  return rows.map((r) => ({ userId: String(r.user_id), facultyId: (r.faculty_id as string | null) ?? null }));
}

export async function isUserLinked(userId: string): Promise<boolean> {
  const [r] = await db.select({ u: userTelegram.userId }).from(userTelegram).where(and(eq(userTelegram.userId, userId), eq(userTelegram.blocked, false))).limit(1);
  return !!r;
}
