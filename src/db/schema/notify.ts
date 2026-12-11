/**
 * D-121 — Telegram bildirishnomalari, ilova ichidagi bildirishnomalar, navbat (outbox) va monitoring ogohlantirishlari.
 *
 *  user_telegram          — foydalanuvchi ↔ Telegram chat (chat_id FAQAT shu yerda; log/audit/javobga chiqmaydi).
 *  telegram_link_tokens   — bir martalik deep-link tokeni (`/start <token>`), DB'da sha256, 15 daqiqa.
 *  notification_prefs     — foydalanuvchi har bir xabar turini Telegram'da oladimi (qator yo'q → standart: yoqilgan).
 *  notifications          — ilova ichidagi saqlangan bildirishnomalar (dedupe_key bo'yicha takrorlanmaydi).
 *  notification_reads     — o'qilgan belgilari (saqlangan `n:<uuid>` va hosila hodisa id'lari uchun bir xil).
 *  notify_outbox          — Telegram navbati: qayta urinish (eksponensial), rate limit, yuborish oynasi.
 *  monitoring_alerts      — monitoring ogohlantirishlari (fingerprint bo'yicha 6 soat bostirish).
 */
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { inList, pk, tstz } from "./_shared";
import { users } from "./auth";

export const userTelegram = pgTable(
  "user_telegram",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    chatId: text("chat_id").notNull(),
    linkedAt: tstz("linked_at").notNull().defaultNow(),
    /** Foydalanuvchi botni bloklagan (Telegram 403) — yuborish to'xtatiladi, qayta `/start` bilan tiklanadi. */
    blocked: boolean("blocked").notNull().default(false),
    lastSentAt: tstz("last_sent_at"),
  },
  (t) => [uniqueIndex("user_telegram_chat_uq").on(t.chatId)],
);

export const telegramLinkTokens = pgTable(
  "telegram_link_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: tstz("expires_at").notNull(),
    usedAt: tstz("used_at"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("telegram_link_tokens_user_idx").on(t.userId)],
);

export const notificationPrefs = pgTable(
  "notification_prefs",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    telegram: boolean("telegram").notNull().default(true),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.type] })],
);

export const notifications = pgTable(
  "notifications",
  {
    id: pk(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Xabar turi (`tutor.absent_daily`, `visit.rejected` …). */
    type: text("type").notNull(),
    /** UI guruhi (inbox `NotificationKind`). */
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    link: text("link"),
    dedupeKey: text("dedupe_key"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("notifications_dedupe_uq").on(t.userId, t.dedupeKey).where(sql`${t.dedupeKey} is not null`),
    index("notifications_user_at_idx").on(t.userId, t.createdAt),
  ],
);

export const notificationReads = pgTable(
  "notification_reads",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    ref: text("ref").notNull(),
    readAt: tstz("read_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.ref] })],
);

export const OUTBOX_STATUSES = ["queued", "sent", "failed", "skipped"] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

export const notifyOutbox = pgTable(
  "notify_outbox",
  {
    id: pk(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    /** Qabul qiluvchi chat (foydalanuvchi chati yoki admin chati). */
    chatId: text("chat_id").notNull(),
    type: text("type").notNull(),
    text: text("text").notNull(),
    /** `urgent` — yuborish oynasidan tashqarida ham (monitoring). */
    urgent: boolean("urgent").notNull().default(false),
    dedupeKey: text("dedupe_key"),
    status: text("status").$type<OutboxStatus>().notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    nextAttemptAt: tstz("next_attempt_at").notNull().defaultNow(),
    /** Qisqa kod (`http_429`, `network`, `blocked` …) — token/matn yo'q. */
    lastError: text("last_error"),
    /** Bu vaqtdan keyin yuborilmaydi (eskirgan xabar yuborilmaydi). */
    expiresAt: tstz("expires_at"),
    createdAt: tstz("created_at").notNull().defaultNow(),
    sentAt: tstz("sent_at"),
  },
  (t) => [
    check("notify_outbox_status_chk", inList(t.status, OUTBOX_STATUSES)),
    uniqueIndex("notify_outbox_dedupe_uq").on(t.dedupeKey).where(sql`${t.dedupeKey} is not null`),
    index("notify_outbox_due_idx").on(t.status, t.nextAttemptAt),
  ],
);

export const ALERT_SEVERITIES = ["warning", "critical"] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

export const monitoringAlerts = pgTable(
  "monitoring_alerts",
  {
    id: pk(),
    /** `sync_failed`, `hemis_auth`, `upload`, `health`, `http_5xx`. */
    kind: text("kind").notNull(),
    /** Bostirish kaliti (masalan `sync_failed:students`). */
    fingerprint: text("fingerprint").notNull(),
    severity: text("severity").$type<AlertSeverity>().notNull().default("warning"),
    title: text("title").notNull(),
    body: text("body"),
    firstAt: tstz("first_at").notNull().defaultNow(),
    lastAt: tstz("last_at").notNull().defaultNow(),
    occurrences: integer("occurrences").notNull().default(1),
    notifiedAt: tstz("notified_at"),
    suppressed: integer("suppressed").notNull().default(0),
    resolvedAt: tstz("resolved_at"),
  },
  (t) => [
    check("monitoring_alerts_severity_chk", inList(t.severity, ALERT_SEVERITIES)),
    index("monitoring_alerts_fp_idx").on(t.fingerprint, t.lastAt),
    index("monitoring_alerts_last_idx").on(t.lastAt),
  ],
);

export type UserTelegram = typeof userTelegram.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;
export type OutboxRow = typeof notifyOutbox.$inferSelect;
export type MonitoringAlert = typeof monitoringAlerts.$inferSelect;
