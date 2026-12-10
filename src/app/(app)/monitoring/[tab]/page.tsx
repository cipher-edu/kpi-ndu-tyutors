import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hasPermission, requirePageUser } from "@/server/auth";
import { fetchMonitoring, MONITORING_TAB_LABEL, MONITORING_TABS, type MonitoringTab } from "@/components/monitoring/data.server";
import { MonitoringView } from "@/components/monitoring/MonitoringView";
import type { SearchParams } from "@/components/tutors/list";

type Props = { params: Promise<{ tab: string }>; searchParams: Promise<SearchParams> };

export const dynamic = "force-dynamic";

const isTab = (t: string): t is MonitoringTab => (MONITORING_TABS as readonly string[]).includes(t);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tab } = await params;
  return { title: isTab(tab) ? `Monitoring · ${MONITORING_TAB_LABEL[tab]}` : "Monitoring" };
}

/**
 * `/monitoring/[tab]` (dashboard-monitoring §4): 9 tab, tyutor kesimida — B3 `getMonitoringTab` (lokal baza, D-62d).
 * Noma'lum tab → "Talabalar"; `monitoring.read` yo'q (tyutor) → `/me`.
 */
export default async function MonitoringPage({ params, searchParams }: Props) {
  const { tab } = await params;
  if (!isTab(tab)) redirect("/monitoring/students");
  const ctx = await requirePageUser(undefined, `/monitoring/${tab}`);
  if (!hasPermission(ctx, "monitoring.read")) redirect("/me");
  const sp = await searchParams;
  const res = await fetchMonitoring(ctx, tab, sp);
  return <MonitoringView tab={tab} res={res} sp={sp} canSync={hasPermission(ctx, "sync.run")} />;
}
