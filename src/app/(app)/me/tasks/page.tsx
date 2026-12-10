import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { hasPermission, requirePageUser } from "@/server/auth";
import { NotSynced } from "@/components/dashboard/NotSynced";
import { DataMeta } from "@/components/dashboard/PageBits";
import { LoadError } from "@/components/tutors/LoadError";
import { fetchMySummary } from "@/components/tutors/me.server";
import { MeTabs } from "../MeTabs";

export const metadata: Metadata = { title: "Vazifalar" };
export const dynamic = "force-dynamic";

/** `/me/tasks`: HEMIS System Task (Tutor API T3, `tutor_tasks`) — soxta ro'yxat yo'q; manba yo'q → "Sinxronlanmagan: <sabab>". */
export default async function MyTasksPage() {
  const ctx = await requirePageUser(undefined, "/me/tasks");
  const res = await fetchMySummary(ctx);
  const header = <PageHeader title="Vazifalar" meta={res.ok ? <DataMeta asOf={res.asOf} /> : undefined} tabs={<MeTabs value="tasks" />} />;
  if (!res.ok) return <div className="flex flex-col gap-6">{header}<LoadError error={res.error} retryHref="/me/tasks" /></div>;
  return (
    <div className="flex flex-col gap-6">
      {header}
      <div className="rounded-card border border-line bg-surface">
        <NotSynced reason={res.data?.tasks.reason ?? "tutor_api_not_connected"} canSync={hasPermission(ctx, "sync.run")} compact={false} />
      </div>
    </div>
  );
}
