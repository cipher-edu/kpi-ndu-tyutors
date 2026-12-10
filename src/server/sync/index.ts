/**
 * B1 — HEMIS → DB sinxronlash ommaviy interfeysi (ARCHITECTURE §10.2, §11).
 *  - `registerSyncJobs()` — worker'da (`src/server/jobs/handlers.ts`, B3) chaqiriladi: `sync:<resource>` + `sync:all`;
 *  - `syncScheduleSource` — `app_settings.sync.schedule` → scheduler yozuvlari;
 *  - `runSync` / `runSyncChain` — to'g'ridan-to'g'ri (testlar, CLI). Sahifalar HEMIS'ni chaqirmaydi (BRIEF 2):
 *    qo'lda sinxron API'si faqat `enqueue({kind:"sync:<resource>", payload:{trigger:"manual"}, dedupeKey})` qiladi.
 */
import "server-only";
import { runNightly } from "./nightly";
import { z } from "zod";
import { PermanentJobError, registerJob, type JobKind } from "../jobs";
import { db } from "../../db/client";
import { isPermanentSyncError, runSync } from "./service";
import { applyTutorProfileGroups } from "./resources/tutor-links";
import { SYNC_RESOURCES, type SyncResource } from "./types";

export { runSync, runSyncChain, type RunSyncOptions } from "./service";
export { syncScheduleSource, DEFAULT_SYNC_SCHEDULE, syncScheduleValue, toScheduleEntries, type SyncScheduleValue } from "./schedule";
export { SyncBusyError } from "./run";
export { createHemisDataSource, type HemisDataSource } from "./source";
export * from "./types";
export { applyTutorProfileGroups } from "./resources/tutor-links";

/** D-76: tyutor login → B2 `enqueue({kind:"sync:tutor_groups_from_profile", payload:{userId, groupHemisIds}})` (token/PINFL YO'Q). */
const profileGroupsPayload = z
  .object({ userId: z.uuid(), groupHemisIds: z.array(z.number().int().positive()).max(500) })
  .strip();

const payloadSchema = z
  .object({
    mode: z.enum(["full", "incremental"]).optional(),
    trigger: z.enum(["cron", "manual", "retry"]).optional(),
    triggeredBy: z.uuid().optional(),
  })
  .strip();
type Payload = z.infer<typeof payloadSchema>;

const parse = (p: unknown): Payload => payloadSchema.parse(p ?? {});

async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    // 401/403/konfiguratsiya — qayta urinish foydasiz (admin kalitni yangilaydi)
    if (isPermanentSyncError(e)) throw new PermanentJobError(`HEMIS: ${(e as { code: string }).code}`);
    throw e;
  }
}

let registered = false;

/** Faqat worker jarayonida. Takroriy chaqiruv xavfsiz. */
export function registerSyncJobs(): void {
  if (registered) return;
  registered = true;
  for (const resource of SYNC_RESOURCES) {
    registerJob<Payload>({
      kind: `sync:${resource}` as JobKind,
      owner: "B1",
      flag: "integration.hemis",
      parse,
      handler: (p, ctx) =>
        guard(() => runSync(resource as SyncResource, { mode: p.mode, trigger: p.trigger, triggeredBy: p.triggeredBy, jobId: ctx.job.id, signal: ctx.signal })),
    });
  }
  registerJob<z.infer<typeof profileGroupsPayload>>({
    kind: "sync:tutor_groups_from_profile",
    owner: "B1",
    flag: "integration.hemis",
    parse: (p) => profileGroupsPayload.parse(p),
    handler: async (p) => {
      await applyTutorProfileGroups(db, p);
    },
  });
  registerJob<Payload>({
    kind: "sync:all",
    owner: "B1",
    flag: "integration.hemis",
    parse,
    handler: (p, ctx) => guard(() => runNightly({ trigger: p.trigger, jobId: ctx.job.id, signal: ctx.signal })),
  });
}

export { runNightly, NIGHTLY_CHAIN } from "./nightly";
