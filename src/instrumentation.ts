/**
 * Next.js instrumentation (Node runtime, server start):
 * - S-W4-05: konfiguratsiya tekshiruvi — production'da `APP_ORIGIN` yo'q/noto'g'ri → aniq xato va jarayon to'xtaydi; dev'da ogohlantirish.
 * - LOCAL dev'da tungi (00:00) HEMIS sinxroni rejalashtiruvchisi (D-74). Prod — worker.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { enforceStartupConfig } = await import("./server/security/startup");
    enforceStartupConfig();
    const { startDevNightly } = await import("./server/sync/dev-nightly");
    startDevNightly();
    // D-121: dev — bildirishnoma navbati/monitoring/xulosalar taymeri (+ ixtiyoriy Telegram long-polling).
    const { startDevNotify } = await import("./server/notify/dev-runner");
    startDevNotify();
  }
}
