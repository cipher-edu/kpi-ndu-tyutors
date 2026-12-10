/**
 * B3 · Qo'lda sinxron (`POST /api/v1/sync/run`, ARCHITECTURE §9.2, I-41, BRIEF "FAQAT REAL MA'LUMOT").
 *
 * Ijrochi:
 *  - prod/test (`queue`): so'rov ichida sinxron BAJARILMAYDI (BRIEF 2) — faqat `jobs` navbatiga `sync:<resource>`
 *    (B1 handleri worker'da, limitator orqali). Dedupe kaliti `sync:<resource>` (scheduler bilan bir xil) — faol ish bo'lsa
 *    yangisi qo'shilmaydi, mavjud `jobId` qaytadi (`deduped:true`).
 *  - development (`inproc`, D-61d): local PGlite'ni faqat dev server ochadi — worker ishlay olmaydi. Sinxron server ichida
 *    FON vazifasi sifatida boshlanadi (javob kutmaydi, 202), `/api/dev/sync` bilan bir xil naqsh va umumiy holat
 *    (`globalThis.__devSync`). Barcha HEMIS chaqiruvlari baribir `runSync → hemisFetch → yagona limitator`.
 *    Band bo'lsa (in-process yoki `sync_runs` da `running`) → 409 `CONFLICT` `reason: "SYNC_BUSY"`.
 * Ruxsat: `sync.run` (superadmin/admin); `integration.hemis` flag o'chiq → 403 `feature_disabled`. Audit: `sync.run.manual`.
 */
import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { ConflictError, FeatureDisabledError } from "../http/errors";
import { audit, type Actor, type RequestMeta } from "../http/service";
import { enqueue, type JobKind, type SqlExecutor } from "../jobs";
import { requirePermission } from "../rbac";
import { isFeatureEnabled } from "../settings";
import { runNightly, runSync, STALE_RUN_MS, SYNC_RESOURCES, type SyncResource } from "../sync";

export const RunSyncInput = z
  .object({
    resource: z.enum([...SYNC_RESOURCES, "all"]),
    /** Faqat `students`/`all` uchun ma'noli; qolganlari B1 servisida doim full. */
    mode: z.enum(["full", "incremental"]).default("incremental"),
  })
  .strict();
export type RunSyncInput = z.infer<typeof RunSyncInput>;

export type RunSyncResult = { jobId: string; deduped: boolean } | { jobId: null; deduped: false; executor: "inproc"; resource: string; startedAt: string };

/** Dev in-process sinxron holati (`/api/dev/sync` bilan umumiy). Token/PII yo'q — faqat kodlar va vaqtlar. */
export type InprocState = { running: boolean; resource?: string | null; startedAt?: string; finishedAt?: string | null; lastError?: string | null };

export function inprocState(): InprocState {
  const g = globalThis as unknown as { __devSync?: InprocState };
  g.__devSync ??= { running: false };
  return g.__devSync;
}

/**
 * Local'da worker alohida ishlay olmaydi (PGlite bitta jarayon, D-61d) → server ichida fon vazifasi.
 * Faqat `NODE_ENV=development` + `DEV_INPROC_SYNC=true` (`/api/dev/sync` bilan bir xil shart); prod va testda doim navbat.
 */
export function devInprocEnabled(): boolean {
  return process.env.NODE_ENV === "development" && process.env.DEV_INPROC_SYNC === "true";
}

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}

/** Boshqa jarayon/so'rov boshlagan, hali tirik (heartbeat yangi) run bormi. */
async function runningInDb(now = new Date()): Promise<boolean> {
  const cutoff = new Date(now.getTime() - STALE_RUN_MS).toISOString();
  const r = rowsOf(
    await db.execute(sql`select 1 from sync_runs where status = 'running' and coalesce(heartbeat_at, started_at, created_at) >= ${cutoff}::timestamptz limit 1`),
  );
  return r.length > 0;
}

const busy = () => new ConflictError("Boshqa HEMIS sinxroni ishlamoqda — tugashini kuting", { reason: "SYNC_BUSY" });

/** Xato kodi (PII'siz): HEMIS/sync xatolarida `code`, aks holda nom. */
const codeOf = (e: unknown) => (e as { code?: string })?.code ?? (e instanceof Error ? e.name : "Error");

export async function enqueueManualSync(actor: Actor, input: RunSyncInput, meta: RequestMeta = {}): Promise<RunSyncResult> {
  requirePermission(actor, "sync.run");
  if (!(await isFeatureEnabled("integration.hemis"))) throw new FeatureDisabledError("HEMIS integratsiyasi o'chirilgan");

  if (devInprocEnabled()) {
    const state = inprocState();
    if (state.running) throw busy();
    // Band belgisi birinchi await'dan OLDIN (bir vaqtda kelgan ikki so'rov ikkalasi boshlamasin)
    const prev = { ...state };
    const startedAt = new Date().toISOString();
    Object.assign(state, { running: true, resource: input.resource, startedAt, finishedAt: null, lastError: null });
    if (await runningInDb()) {
      Object.assign(state, prev, { running: false });
      throw busy();
    }
    const opts = { mode: input.mode, trigger: "manual" as const, triggeredBy: actor.userId };
    // "all" — worker `sync:all` bilan bir xil (`runNightly`: classifiers + zanjir, resurs xatosi qolganini to'xtatmaydi)
    const job = input.resource === "all" ? runNightly({ trigger: "manual" }) : runSync(input.resource as SyncResource, opts);
    void job
      .catch((e: unknown) => {
        state.lastError = codeOf(e);
        console.warn(JSON.stringify({ level: "warn", module: "b3.sync-run", event: "inproc_sync_failed", resource: input.resource, code: state.lastError }));
      })
      .finally(() => {
        state.running = false;
        state.finishedAt = new Date().toISOString();
      });
    await audit(actor, { action: "sync.run.manual", entity: "sync", entityId: null, after: { resource: input.resource, mode: input.mode, executor: "inproc" } }, meta);
    return { jobId: null, deduped: false, executor: "inproc", resource: input.resource, startedAt };
  }

  const kind = `sync:${input.resource}` as JobKind;
  const r = await enqueue(db as unknown as SqlExecutor, {
    kind,
    dedupeKey: kind,
    payload: { mode: input.mode, trigger: "manual", triggeredBy: actor.userId },
  });
  await audit(actor, { action: "sync.run.manual", entity: "job", entityId: r.id, after: { resource: input.resource, mode: input.mode, deduped: !r.created } }, meta);
  return { jobId: r.id, deduped: !r.created };
}
