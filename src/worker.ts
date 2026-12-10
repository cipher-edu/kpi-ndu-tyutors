/**
 * B3 · Fon ishlari jarayoni (ARCHITECTURE §2, §11, D-15). Ishga tushirish: `npm run worker`
 * (B1 skripti: `tsx --conditions=react-server src/worker.ts` — `server-only` importlari uchun shart).
 * Next.js ichida scheduler/`setInterval` yo'q; tashqi cron endpointi yo'q.
 */
import { hostname } from "node:os";
import { db } from "./db/client";
import { FEATURE_FLAG_KEYS, type FeatureFlagKey } from "./db/schema/settings";
import { registerAll } from "./server/jobs/handlers";
import type { SqlExecutor } from "./server/jobs/types";
import { runWorker } from "./server/jobs/worker";
import { isFeatureEnabled, isMaintenance } from "./server/settings";
import { syncScheduleSource } from "./server/sync";

const isFlag = (k: string): k is FeatureFlagKey => (FEATURE_FLAG_KEYS as readonly string[]).includes(k);

async function main(): Promise<void> {
  await registerAll();
  const ac = new AbortController();
  const stop = () => ac.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  await runWorker({
    db: db as unknown as SqlExecutor,
    workerId: `${hostname()}:${process.pid}`,
    signal: ac.signal,
    // B2 settings (next/headers'siz): maintenance → pauza; flag yo'q/noma'lum → ish bajarilmaydi (xavfsiz standart).
    isPaused: () => isMaintenance(),
    isFlagEnabled: async (_db, flag) => isFlag(flag) && isFeatureEnabled(flag),
    // B1: `app_settings.sync.schedule` → `sync:<resource>` cron yozuvlari.
    scheduleSources: [syncScheduleSource],
  });
}

main().then(
  () => process.exit(0),
  (e: unknown) => {
    process.stderr.write(`[worker] fatal: ${e instanceof Error ? e.name : "Error"}\n`);
    process.exit(1);
  },
);
