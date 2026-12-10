/** Next.js instrumentation: LOCAL dev'da tungi (00:00) HEMIS sinxroni rejalashtiruvchisi (D-74). Prod — worker. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startDevNightly } = await import("./server/sync/dev-nightly");
    startDevNightly();
  }
}
