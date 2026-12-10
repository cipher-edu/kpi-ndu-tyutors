/**
 * B1 — sinxron jadvali: `app_settings.sync.schedule` (admin o'zgartiradi) → B3 scheduler `ScheduleEntry[]`.
 * Qiymat shakli: `{ entries: [{ resource, cron, mode? , enabled? }] }`. Yo'q/yaroqsiz bo'lsa — `DEFAULT_SYNC_SCHEDULE` (§10.2).
 */
import { sql } from "drizzle-orm";
import { z } from "zod";
import { parseCron, type ScheduleEntry, type ScheduleSource } from "../jobs";
import { SYNC_RESOURCES } from "./types";

export const syncScheduleItem = z.object({
  resource: z.enum([...SYNC_RESOURCES, "all"]),
  cron: z.string().trim().min(9).max(64),
  mode: z.enum(["full", "incremental"]).optional(),
  enabled: z.boolean().optional(),
});
export const syncScheduleValue = z.object({ entries: z.array(syncScheduleItem).max(50) });
export type SyncScheduleValue = z.infer<typeof syncScheduleValue>;

/**
 * D-74 (foydalanuvchi qarori): HEMIS bilan sinxron FAQAT tunda — har kuni 00:00 (Asia/Tashkent) to'liq zanjir (`sync:all`,
 * `runNightly`). Kunduzi avtomatik HEMIS so'rovi yo'q (ban xavfi yo'q); qo'lda "Sinxronlash" tugmasi saqlanadi.
 */
export const DEFAULT_SYNC_SCHEDULE: SyncScheduleValue = {
  entries: [{ resource: "all", cron: "0 0 * * *", mode: "full" }],
};

export function toScheduleEntries(v: SyncScheduleValue): ScheduleEntry[] {
  const out: ScheduleEntry[] = [];
  for (const e of v.entries) {
    if (e.enabled === false) continue;
    try {
      parseCron(e.cron);
    } catch {
      continue;
    }
    const kind = `sync:${e.resource}` as const;
    out.push({ kind, cron: e.cron, payload: { trigger: "cron", ...(e.mode ? { mode: e.mode } : {}) }, dedupeKey: kind });
  }
  return out;
}

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const rows = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
}

/** B3 scheduler manbai (worker har daqiqada chaqiradi). */
export const syncScheduleSource: ScheduleSource = async (db) => {
  try {
    const rows = rowsOf(await db.execute(sql`select value from app_settings where key = 'sync.schedule'`));
    const parsed = rows.length ? syncScheduleValue.safeParse(rows[0].value) : null;
    return toScheduleEntries(parsed?.success ? parsed.data : DEFAULT_SYNC_SCHEDULE);
  } catch {
    return toScheduleEntries(DEFAULT_SYNC_SCHEDULE);
  }
};
