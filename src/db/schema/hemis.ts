/**
 * B1 — HEMIS sinxronlash jurnali. ARCHITECTURE §6 #20–23, §10.2.
 *
 * Chiquvchi limitator (`hemis_rate_state`, `hemis_rate_leases`) va so'rov jurnali (`hemis_request_log`) —
 * B2 `auth.ts` da (limitatorning yagona iste'molchisi B2 `hemisFetch`); B1 ularni `schema.ts` orqali qayta eksport qiladi.
 */
import { check, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { inList, pk, tstz } from "./_shared";

// ── Sinxronlash ────────────────────────────────────────────────────────────

export const SYNC_MODES = ["full", "incremental"] as const;
export const SYNC_TRIGGERS = ["cron", "manual", "retry"] as const;
export const SYNC_STATUSES = ["queued", "running", "success", "partial", "failed", "cancelled"] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

export const syncRuns = pgTable(
  "sync_runs",
  {
    id: pk(),
    resource: text("resource").notNull(),
    mode: text("mode").notNull(),
    trigger: text("trigger").notNull(),
    triggeredBy: uuid("triggered_by"),
    jobId: uuid("job_id"),
    status: text("status").notNull().default("queued"),
    cursorFrom: tstz("cursor_from"),
    cursorTo: tstz("cursor_to"),
    pagesDone: integer("pages_done").notNull().default(0),
    itemsSeen: integer("items_seen").notNull().default(0),
    itemsUpserted: integer("items_upserted").notNull().default(0),
    itemsDeactivated: integer("items_deactivated").notNull().default(0),
    errorsCount: integer("errors_count").notNull().default(0),
    error: text("error"),
    startedAt: tstz("started_at"),
    /** Har sahifadan keyin yangilanadi; eskirgan `running` (jarayon o'lgan) shu bo'yicha aniqlanadi. */
    heartbeatAt: tstz("heartbeat_at"),
    finishedAt: tstz("finished_at"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    /** "Bir vaqtda bitta sinxron" (BRIEF 3): butun tizimda bitta `running` run — jarayonlararo qulf. */
    uniqueIndex("sync_runs_single_running_uq")
      .on(sql`(true)`)
      .where(sql`${t.status} = 'running'`),
    check("sync_runs_mode_chk", inList(t.mode, SYNC_MODES)),
    check("sync_runs_trigger_chk", inList(t.trigger, SYNC_TRIGGERS)),
    check("sync_runs_status_chk", inList(t.status, SYNC_STATUSES)),
    index("sync_runs_resource_idx").on(t.resource, t.createdAt),
    index("sync_runs_status_idx").on(t.status),
  ],
);

export const syncCursors = pgTable("sync_cursors", {
  resource: text("resource").primaryKey(),
  lastSuccessCursor: tstz("last_success_cursor"),
  lastFullAt: tstz("last_full_at"),
  updatedAt: tstz("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/** Rad etilgan yozuvlar (zod va h.k.). `payload_excerpt` — PII'siz (passport_*, pinfl, telefon olib tashlangan). */
export const syncErrors = pgTable(
  "sync_errors",
  {
    id: pk(),
    runId: uuid("run_id")
      .notNull()
      .references(() => syncRuns.id, { onDelete: "cascade" }),
    page: integer("page"),
    hemisId: integer("hemis_id"),
    code: text("code").notNull(),
    message: text("message"),
    payloadExcerpt: jsonb("payload_excerpt"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("sync_errors_run_idx").on(t.runId)],
);

export const SYNC_CONFLICT_KINDS = ["no_match", "multiple_match"] as const;

export const syncConflicts = pgTable(
  "sync_conflicts",
  {
    id: pk(),
    resource: text("resource").notNull(),
    hemisId: integer("hemis_id"),
    kind: text("kind").notNull(),
    details: jsonb("details"),
    resolvedBy: uuid("resolved_by"),
    resolvedAt: tstz("resolved_at"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("sync_conflicts_kind_chk", inList(t.kind, SYNC_CONFLICT_KINDS)),
    index("sync_conflicts_open_idx").on(t.resource).where(sql`${t.resolvedAt} is null`),
  ],
);
