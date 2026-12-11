/**
 * D-74 — tungi to'liq sinxron (har kuni 00:00, Asia/Tashkent). `SYNC_CHAIN` + classifiers ketma-ket, BITTA-BITTA:
 * bir resurs xatosi (masalan HEMIS BAD_RESPONSE) qolganlarini to'xtatmaydi; faqat doimiy xato (401/403/konfiguratsiya)
 * yoki 429 (rate limit) zanjirni to'xtatadi — HEMIS'ni bosib qolmaslik uchun. Barcha so'rovlar global limitator orqali
 * (HEMIS_MAX_RPS, HEMIS_MAX_CONCURRENCY=1; 429 → ≥60 s pauza).
 */
import "server-only";
import { isHemisError } from "../hemis/http";
import { isPermanentSyncError, runSync } from "./service";
import { SYNC_CHAIN, type SyncResource, type SyncTrigger } from "./types";

export const NIGHTLY_CHAIN: readonly SyncResource[] = ["classifiers", ...SYNC_CHAIN];

export type NightlyResult = { resource: SyncResource; ok: boolean; error?: string }[];

export async function runNightly(o: { trigger?: SyncTrigger; signal?: AbortSignal; jobId?: string } = {}): Promise<NightlyResult> {
  const out: NightlyResult = [];
  for (const [i, resource] of NIGHTLY_CHAIN.entries()) {
    if (o.signal?.aborted) break;
    try {
      await runSync(resource, { mode: "full", trigger: o.trigger ?? "cron", skipVersionCheck: i > 0, signal: o.signal, jobId: o.jobId });
      out.push({ resource, ok: true });
    } catch (e) {
      const code = isHemisError(e) ? e.code : e instanceof Error ? e.name : "error";
      out.push({ resource, ok: false, error: code });
      console.warn(JSON.stringify({ level: "warn", event: "sync.nightly_resource_failed", resource, code }));
      if (isPermanentSyncError(e) || code === "RATE_LIMITED") break;
    }
  }
  // D-76: barcha foydalanuvchi ↔ xodim bog'lanishlarini F.I.O. bo'yicha tekshirish (HEMIS so'rovisiz)
  try {
    const { verifyAllUserLinks } = await import("../auth/identity");
    const v = await verifyAllUserLinks();
    console.info(JSON.stringify({ level: "info", event: "auth.links_verified", ...v }));
  } catch (e) {
    console.warn(JSON.stringify({ level: "warn", event: "auth.links_verify_failed", code: e instanceof Error ? e.name : "error" }));
  }
  // D-125: xavf balli — tungi sinxrondan keyin, FAQAT lokal baza (HEMIS so'rovisiz). Xato sinxron natijasini buzmaydi.
  try {
    const { runRiskScoring } = await import("../risk/service");
    await runRiskScoring({ trigger: "nightly" });
  } catch (e) {
    console.warn(JSON.stringify({ level: "warn", event: "risk.score_failed", code: e instanceof Error ? e.name : "error" }));
  }
  console.info(JSON.stringify({ level: "info", event: "sync.nightly_done", ok: out.filter((r) => r.ok).length, failed: out.filter((r) => !r.ok).map((r) => r.resource) }));
  return out;
}
