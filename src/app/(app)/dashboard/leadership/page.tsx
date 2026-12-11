import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { leadershipAccess } from "@/server/leadership/access";
import { getLeadershipDashboard } from "@/server/leadership/service";
import { lastSync, PAGE_SOURCES } from "@/components/dashboard/freshness.server";
import { load } from "@/components/dashboard/load.server";
import { LeadershipView } from "@/components/leadership/LeadershipView";
import { LoadError } from "@/components/tutors/LoadError";
import { LivingCompletionCard } from "@/components/students/LivingCompletionCard";

export const metadata: Metadata = { title: "Rahbariyat paneli" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => {
  const v = sp[k];
  return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
};

/**
 * `/dashboard/leadership` (D-122): rektor/rahbariyat va superadmin — butun universitet; dekan — faqat o'z fakulteti.
 * Boshqa rollar → 404 (§5.2: ruxsatsiz sahifa mavjudligi oshkor qilinmaydi).
 */
export default async function LeadershipPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser(undefined, "/dashboard/leadership");
  if (leadershipAccess(ctx.grants).kind === "none") notFound();
  const sp = await searchParams;
  const res = await load(() => getLeadershipDashboard(ctx, { year: one(sp, "year"), quarter: one(sp, "quarter"), faculty: one(sp, "faculty") }), lastSync(PAGE_SOURCES.dashboard));
  if (!res.ok) return <LoadError error={res.error} retryHref="/dashboard/leadership" />;
  return (
    <div className="flex flex-col gap-6">
      <LeadershipView d={res.data} asOf={res.asOf} />
      {/* D-125: yashash ma'lumoti to'ldirilganligi (fakultet bo'yicha) */}
      <LivingCompletionCard actor={ctx} facultyId={one(sp, "faculty")} />
    </div>
  );
}
