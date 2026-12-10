/** B1 — fon ishlari navbati (Postgres, Redis yo'q) va hisobot fayllari. ARCHITECTURE §6 #63–64, §11. Navbat logikasi — B3. */
import { check, index, jsonb, pgTable, smallint, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { inList, pk, tstz } from "./_shared";

export const JOB_STATUSES = ["queued", "running", "done", "failed"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/**
 * `dedupe_key` faqat FAOL (queued/running) ishlar orasida yagona — tugagan `sync:students` keyingi run'ni bloklamaydi.
 * Olish: `SELECT … WHERE status='queued' AND run_at <= now() ORDER BY run_at FOR UPDATE SKIP LOCKED`.
 */
export const jobs = pgTable(
  "jobs",
  {
    id: pk(),
    kind: text("kind").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    dedupeKey: text("dedupe_key"),
    runAt: tstz("run_at").notNull().defaultNow(),
    status: text("status").notNull().default("queued"),
    attempts: smallint("attempts").notNull().default(0),
    maxAttempts: smallint("max_attempts").notNull().default(5),
    lockedBy: text("locked_by"),
    lockedAt: tstz("locked_at"),
    lastError: text("last_error"),
    startedAt: tstz("started_at"),
    finishedAt: tstz("finished_at"),
    result: jsonb("result"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("jobs_status_chk", inList(t.status, JOB_STATUSES)),
    check("jobs_attempts_chk", sql`${t.attempts} >= 0 and ${t.maxAttempts} >= 1`),
    uniqueIndex("jobs_dedupe_active_uq")
      .on(t.dedupeKey)
      .where(sql`${t.dedupeKey} is not null and ${t.status} in ('queued', 'running')`),
    index("jobs_pick_idx").on(t.runAt).where(sql`${t.status} = 'queued'`),
    index("jobs_kind_idx").on(t.kind, t.createdAt),
  ],
);

export const REPORT_FORMATS = ["pdf", "xlsx", "csv"] as const;

/** Tayyor hisobot fayllari (30 kun). `file_id` → `files.id` (kpi-evidence.ts, Sprint 2) — FK o'shanda qo'shiladi. */
export const reportFiles = pgTable(
  "report_files",
  {
    id: pk(),
    jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
    type: text("type").notNull(),
    format: text("format").notNull(),
    fileId: uuid("file_id"),
    requestedBy: uuid("requested_by"),
    expiresAt: tstz("expires_at")
      .notNull()
      .default(sql`now() + interval '30 days'`),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("report_files_format_chk", inList(t.format, REPORT_FORMATS)),
    index("report_files_expires_idx").on(t.expiresAt),
  ],
);
