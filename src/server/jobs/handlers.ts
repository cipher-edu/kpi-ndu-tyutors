/**
 * B3 · Barcha job handlerlarini ro'yxatga olish nuqtasi (faqat `src/worker.ts` chaqiradi).
 *  - B1: `registerSyncJobs()` → `sync:<resource>`, `sync:all` (qo'lda: `POST /api/v1/sync/run` → navbat, I-41);
 *  - B3: `registerNotifyJobs()` → `notify:hemis-429` (BRIEF 8, I-39);
 *  - keyingi: B2 `hemis:tutor-token-refresh`; B3 `kpi:*`, `sla:tick`, `anomaly:check`, `risk:score`, `ai:summary`,
 *    `report:render`, `notify:dispatch`, `visits:push`, `cleanup` (§11).
 * Scheduler faqat ro'yxatdagi turlarni navbatga qo'yadi. Modullar kechiktirib (`import()`) yuklanadi — `jobs/index`
 * (sync/notify uni import qiladi) bilan aylanma import bo'lmasin.
 */
let done = false;

export async function registerAll(): Promise<void> {
  if (done) return;
  done = true;
  const [{ registerSyncJobs }, { registerNotifyJobs }] = await Promise.all([import("../sync"), import("../notify")]);
  registerSyncJobs();
  registerNotifyJobs();
  // D-128: `cleanup` — savatni avtomatik tozalash (sozlama `app_settings.trash`, standart o'chiq).
  await (await import("../trash/service")).registerTrashJobs();
}
