/**
 * D-121 · Sozlamalar servislari (Server Action'lar shu yerni chaqiradi; mantiq + ruxsat + audit shu yerda).
 *  - `notifyAdminView()`        — bot holati, webhook ma'lumoti, global xabar turlari, navbat statistikasi, monitoring.
 *  - `setGlobalType()`          — admin global kaliti (security.manage).
 *  - `saveBotMeta()`            — bot username / adminlar chati (integrations.manage; token — Integratsiyalar sahifasida).
 *  - `installWebhook()`         — `setWebhook` (faqat superadmin tugmani bosganda; HTTPS APP_ORIGIN shart).
 */
import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { integrationSecrets } from "../../db/schema/auth";
import { appSettings } from "../../db/schema/settings";
import { audit, type Actor, type RequestMeta } from "../http/service";
import { requirePermission } from "../rbac";
import { isFeatureEnabled } from "../settings";
import { botStatusOf, CHAT_ID_RE, loadBotConfig, TELEGRAM_SECRET_KEY, telegramCall, USERNAME_RE, WEBHOOK_PATH, webhookSecret, type BotStatus } from "./bot";
import { recentAlerts, runChecks, type AlertView, type CheckOutcome } from "./monitor";
import { getGlobalTypes, GLOBAL_TYPES_KEY } from "./notify";
import { outboxStats, type OutboxStats } from "./outbox";
import type { NotifyType } from "./types";

export type NotifyAdminView = {
  bot: BotStatus;
  telegramFlag: boolean;
  webhook: { url: string | null; https: boolean };
  globalTypes: Record<NotifyType, boolean>;
  outbox: OutboxStats;
  linkedUsers: number;
  checks: Omit<CheckOutcome, "alerts">[];
  alerts: AlertView[];
};

function appOrigin(): string | null {
  const raw = process.env.APP_ORIGIN?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

export async function notifyAdminView(actor: Actor): Promise<NotifyAdminView> {
  requirePermission(actor, "security.manage");
  const cfg = await loadBotConfig(db).catch(() => null);
  const origin = appOrigin();
  const [checks, alerts, outbox, globalTypes, flag, linked] = await Promise.all([
    runChecks(db),
    recentAlerts(db, 30),
    outboxStats(db),
    getGlobalTypes(),
    isFeatureEnabled("notify.telegram"),
    db.execute(sql`select count(*)::int n from user_telegram where not blocked`),
  ]);
  const n = Number(((linked as unknown as { rows?: { n: number }[] }).rows ?? [])[0]?.n ?? 0);
  return {
    bot: botStatusOf(cfg),
    telegramFlag: flag,
    webhook: { url: origin ? `${origin}${WEBHOOK_PATH}` : null, https: !!origin?.startsWith("https://") },
    globalTypes,
    outbox,
    linkedUsers: n,
    checks: checks.map((c) => ({ kind: c.kind, ok: c.ok, label: c.label, detail: c.detail })),
    alerts,
  };
}

export async function setGlobalType(actor: Actor, type: NotifyType, enabled: boolean, meta: RequestMeta = {}): Promise<void> {
  requirePermission(actor, "security.manage");
  const cur = await getGlobalTypes();
  const next = { ...cur, [type]: enabled };
  await db
    .insert(appSettings)
    .values({ key: GLOBAL_TYPES_KEY, value: next, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: next, updatedBy: actor.userId, updatedAt: new Date() } });
  await audit(actor, { action: "settings.notify_type", entity: "app_setting", entityId: GLOBAL_TYPES_KEY, before: { [type]: cur[type] }, after: { [type]: enabled } }, meta);
}

export type BotMetaInput = { botUsername: string; adminChatId: string };
export type BotMetaResult = { ok: true } | { ok: false; message: string };

export async function saveBotMeta(actor: Actor, input: BotMetaInput, meta: RequestMeta = {}): Promise<BotMetaResult> {
  requirePermission(actor, "integrations.manage");
  const u = input.botUsername.trim().replace(/^@/, "");
  const c = input.adminChatId.trim();
  if (u && !USERNAME_RE.test(u)) return { ok: false, message: "Bot nomi noto'g'ri (masalan: tyutor_erp_bot)" };
  if (c && !CHAT_ID_RE.test(c)) return { ok: false, message: "Chat ID faqat raqam (guruh uchun minus bilan)" };
  const [row] = await db.select({ meta: integrationSecrets.meta }).from(integrationSecrets).where(eq(integrationSecrets.key, TELEGRAM_SECRET_KEY)).limit(1);
  if (!row) return { ok: false, message: "Avval bot tokenini saqlang (Integratsiyalar → Telegram bot)" };
  const m = { ...(row.meta ?? {}) } as Record<string, unknown>;
  if (u) m.bot_username = u;
  else delete m.bot_username;
  if (c) m.chat_id = c;
  else delete m.chat_id;
  await db.update(integrationSecrets).set({ meta: m, updatedBy: actor.userId, updatedAt: new Date() }).where(eq(integrationSecrets.key, TELEGRAM_SECRET_KEY));
  // chat_id auditga yozilmaydi — faqat fakt.
  await audit(actor, { action: "integration.telegram_meta", entity: "integration", entityId: "telegram", after: { botUsername: u || null, adminChat: !!c } }, meta);
  return { ok: true };
}

export type WebhookResult = { ok: boolean; message: string };

/** `setWebhook` (secret_token bilan). Faqat superadmin tugmasi; dev'da (http) rad etiladi. */
export async function installWebhook(actor: Actor, meta: RequestMeta = {}): Promise<WebhookResult> {
  requirePermission(actor, "security.manage");
  requirePermission(actor, "integrations.manage");
  const cfg = await loadBotConfig(db);
  if (!cfg) return { ok: false, message: "Telegram sozlanmagan" };
  const origin = appOrigin();
  if (!origin || !origin.startsWith("https://")) return { ok: false, message: "Webhook uchun APP_ORIGIN https:// bo'lishi shart (dev'da TELEGRAM_POLLING=true ishlating)" };
  const r = await telegramCall(cfg.token, "setWebhook", { url: `${origin}${WEBHOOK_PATH}`, secret_token: webhookSecret(cfg.token), allowed_updates: ["message"], drop_pending_updates: true });
  await audit(actor, { action: "integration.telegram_webhook", entity: "integration", entityId: "telegram", after: { ok: r.ok, code: r.ok ? null : r.code } }, meta);
  return r.ok ? { ok: true, message: "Webhook o'rnatildi" } : { ok: false, message: `Telegram javobi: ${r.code}` };
}
