/**
 * B1 — sinxron ishga tushirish: qulf → `version-info` tekshiruvi → resurs → yakun (+ kursor).
 *
 * Vaqt qoidasi (BRIEF 3): to'liq sinxron faqat 00:00–06:00 (Toshkent, D-74) yoki qo'lda. Cron kunduzi full so'rasa:
 * `students` → incremental'ga tushiriladi, qolganlari (faqat full) → `skipped: outside_full_window`.
 * 401/403 → run `failed`, xato qayta urinilmaydi (worker: `retryable:false`). 429/CIRCUIT_OPEN → job ≥ 60 s dan keyin.
 */
import "server-only";
import { db as defaultDb, type DB } from "../../db/client";
import { isHemisError } from "../hemis/http";
import { SyncAbortedError, type SyncCtx } from "./engine";
import { finishRun, getCursor, saveCursor, startRun } from "./run";
import { syncClassifiers } from "./resources/classifiers";
import { syncDepartments } from "./resources/departments";
import { syncEmployees } from "./resources/employees";
import { syncGroups } from "./resources/groups";
import { syncStudents, syncStudentStatus } from "./resources/students";
import { syncTutorLinks } from "./resources/tutor-links";
import { syncAttendance } from "./resources/attendance";
import { syncContracts } from "./resources/contracts";
import { syncStudentGpa } from "./resources/gpa";
import { syncStatusEvents } from "./resources/status-events";
import { educationYearStart } from "./resources/_common";
import { createHemisDataSource, type HemisDataSource } from "./source";
import {
  emptyCounters,
  INCREMENTAL_OVERLAP_MS,
  SYNC_CHAIN,
  type SyncMode,
  type SyncResource,
  type SyncResult,
  type SyncTrigger,
} from "./types";
import { errorCode, inFullWindow } from "./util";

export type RunSyncOptions = {
  /** Kursorli resurslar (`students`, `student_status`, `status_events`, `attendance`) uchun; qolganlari doim full. Standart: incremental. */
  mode?: SyncMode;
  trigger?: SyncTrigger;
  jobId?: string | null;
  triggeredBy?: string | null;
  signal?: AbortSignal;
  db?: DB;
  source?: HemisDataSource;
  now?: () => Date;
  /** `version-info` tekshiruvini o'tkazib yuborish (`sync:all` ichida faqat birinchi resursda). */
  skipVersionCheck?: boolean;
};

/** Faqat to'liq rejimda ishlaydigan resurslar. */
const FULL_ONLY: ReadonlySet<SyncResource> = new Set(["departments", "groups", "classifiers", "employees", "tutor_links", "student_gpa", "contracts"]);
/** Kursor bo'yicha inkremental resurslar (full = kursorsiz: o'quv yili boshidan / backfill). */
const CURSORED: ReadonlySet<SyncResource> = new Set(["students", "student_status", "status_events", "attendance"]);

function resolveMode(resource: SyncResource, o: RunSyncOptions, now: Date): { mode: SyncMode } | { skip: string } {
  const wanted: SyncMode = FULL_ONLY.has(resource) ? "full" : (o.mode ?? "incremental");
  if (wanted === "full" && (o.trigger ?? "cron") !== "manual" && !inFullWindow(now)) {
    if (!FULL_ONLY.has(resource)) return { mode: "incremental" };
    return { skip: "outside_full_window" };
  }
  return { mode: wanted };
}

export async function runSync(resource: SyncResource, o: RunSyncOptions = {}): Promise<SyncResult> {
  const db = o.db ?? defaultDb;
  const now = (o.now ?? (() => new Date()))();
  const resolved = resolveMode(resource, o, now);
  if ("skip" in resolved) return { runId: null, resource, mode: "full", status: "skipped", note: resolved.skip, ...emptyCounters() };

  let mode = resolved.mode;
  let updatedFrom: Date | null = null;
  if (CURSORED.has(resource) && mode === "incremental") {
    const cur = await getCursor(db, resource);
    if (cur?.lastSuccessCursor) updatedFrom = new Date(cur.lastSuccessCursor.getTime() - INCREMENTAL_OVERLAP_MS);
    else mode = "full"; // birinchi run — to'liq (kursor yo'q)
  }

  const run = await startRun(db, { resource, mode, trigger: o.trigger ?? "cron", jobId: o.jobId, triggeredBy: o.triggeredBy, cursorFrom: updatedFrom });
  const counters = emptyCounters();
  const ctx: SyncCtx = { db, source: o.source ?? createHemisDataSource(), run, counters, signal: o.signal };
  try {
    if (!o.skipVersionCheck) await ctx.source.versionInfo();
    let r: { partial: boolean; note?: string };
    switch (resource) {
      case "departments":
        r = await syncDepartments(ctx);
        break;
      case "groups":
        r = await syncGroups(ctx);
        break;
      case "classifiers":
        r = await syncClassifiers(ctx);
        break;
      case "employees":
        r = await syncEmployees(ctx);
        break;
      case "students":
        r = await syncStudents(ctx, { mode, updatedFrom });
        break;
      case "tutor_links":
        r = await syncTutorLinks(ctx, now);
        break;
      case "student_status":
        // full = joriy o'quv yili boshidan (hajm cheklangan); incremental = kursor − 10 daq
        r = await syncStudentStatus(ctx, { updatedFrom: updatedFrom ?? educationYearStart(now) });
        break;
      case "status_events":
        r = await syncStatusEvents(ctx, { createdFrom: updatedFrom, now });
        break;
      case "student_gpa":
        r = await syncStudentGpa(ctx, { now });
        break;
      case "attendance":
        r = await syncAttendance(ctx, { cursor: updatedFrom, now });
        break;
      case "contracts":
        r = await syncContracts(ctx, { now });
        break;
    }
    const partial = r.partial || counters.errorsCount > 0;
    const status = partial ? "partial" : "success";
    await finishRun(db, run.id, status, counters, { error: r.note ?? null, cursorTo: run.startedAt });
    // Kursor: element xatolari bo'lsa ham suriladi (xatolar sync_errors da; keyingi full ularni qayta oladi),
    // lekin deaktivatsiya qilinmaydi (engine guard).
    await saveCursor(db, resource, mode === "full" ? { lastSuccessCursor: run.startedAt, lastFullAt: run.startedAt } : { lastSuccessCursor: run.startedAt });
    return { runId: run.id, resource, mode, status, note: r.note, ...counters };
  } catch (e) {
    const code = e instanceof SyncAbortedError ? "ABORTED" : errorCode(e);
    await finishRun(db, run.id, e instanceof SyncAbortedError ? "cancelled" : "failed", counters, { error: code }).catch(() => undefined);
    throw e;
  }
}

/** `sync:all` — §10.2 tartibi; birinchi xato zanjirni to'xtatadi (keyingilari eskirgan ma'lumotga tayanmasin). */
export async function runSyncChain(o: RunSyncOptions = {}): Promise<SyncResult[]> {
  const out: SyncResult[] = [];
  for (const [i, resource] of SYNC_CHAIN.entries()) {
    out.push(await runSync(resource, { ...o, skipVersionCheck: o.skipVersionCheck || i > 0 }));
  }
  return out;
}

/** Worker uchun: HEMIS xatosi qayta urinilmasligi kerakmi (401/403/konfiguratsiya). */
export function isPermanentSyncError(e: unknown): boolean {
  return isHemisError(e) && (e.code === "UNAUTHORIZED" || e.code === "CONFIG" || e.code === "CLIENT_ERROR");
}
