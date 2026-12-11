import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { loadHemisRequests, loadSyncOverview } from "@/components/settings/api.server";
import { HEMIS_WINDOWS, SYNC_TABS, SyncView, type SyncTab } from "@/components/settings/SyncView";
import { hasPermission, requirePageUser } from "@/server/auth";
import { resolveConflictAction } from "./actions";

export const metadata: Metadata = { title: "Sinxronlash va ma'lumot sifati" };
export const dynamic = "force-dynamic";

/** `/settings/sync` — real `sync_runs`/`sync_errors`/`hemis_request_log` (docs/pages §7). HEMIS chaqirilmaydi. */
export default async function SyncPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePageUser("sync.run", "/settings/sync");
  const sp = await searchParams;
  const tab: SyncTab = SYNC_TABS.find((t) => t === sp.tab) ?? "resources";
  const minutes = HEMIS_WINDOWS.find((m) => String(m) === sp.minutes) ?? 60;
  const canReadHemis = hasPermission(session, "integrations.read");
  const [overview, hemis] = await Promise.all([
    loadSyncOverview(session),
    canReadHemis
      ? loadHemisRequests(session, minutes)
      : Promise.resolve({ ok: false as const, status: 403, message: "HEMIS so'rovlari statistikasini ko'rish uchun ruxsat yo'q." }),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Sinxronlash va ma'lumot sifati" description="HEMIS'dan ma'lumot yuklash holati, xatolar, tarix, konfliktlar va so'rovlar limiti." />
      <SyncView tab={tab} basePath="/settings/sync" overview={overview} hemis={hemis} minutes={minutes} canRun={hasPermission(session, "sync.run")} resolveAction={resolveConflictAction} msg={typeof sp.msg === "string" ? sp.msg : undefined} />
    </div>
  );
}
