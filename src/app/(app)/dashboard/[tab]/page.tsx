import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { hasPermission, requirePageUser } from "@/server/auth";
import { courseOptions, dashboardFrame, DASHBOARD_TABS, fetchOverview, fetchRating, fetchRisk, fetchSocial, fetchTutorKpi, type DashboardTab } from "@/components/dashboard/data.server";
import { DashboardView, TAB_LABEL } from "@/components/dashboard/DashboardView";
import { RatingTab, RiskTab, SocialTab, TutorKpiTab } from "@/components/dashboard/DashboardTabs";
import { OverviewTab } from "@/components/dashboard/Overview";
import { ContractDebtSection } from "@/components/dashboard/ContractDebtSection";
import { LivingCompletionCard } from "@/components/students/LivingCompletionCard";
import type { SearchParams } from "@/components/tutors/list";

type Props = { params: Promise<{ tab: string }>; searchParams: Promise<SearchParams> };

export const dynamic = "force-dynamic";

const isTab = (t: string): t is DashboardTab => (DASHBOARD_TABS as readonly string[]).includes(t);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tab } = await params;
  return { title: isTab(tab) ? `Boshqaruv paneli · ${TAB_LABEL[tab]}` : "Boshqaruv paneli" };
}

/**
 * `/dashboard/[tab]` (dashboard-monitoring §3) — 5 tab, har biri B3 real servisidan (D-62d). Noma'lum tab → "Umumiy";
 * tyutor (ruxsat `dashboard.read` yo'q) → `/me`.
 */
export default async function DashboardPage({ params, searchParams }: Props) {
  const { tab } = await params;
  if (!isTab(tab)) redirect("/dashboard/overview");
  const ctx = await requirePageUser(undefined, `/dashboard/${tab}`);
  if (!hasPermission(ctx, "dashboard.read")) redirect("/me");
  const sp = await searchParams;
  const [frame, courses] = await Promise.all([dashboardFrame(ctx, sp), courseOptions()]);
  const path = `/dashboard/${tab}`;
  const common = { frame, sp, basePath: "/dashboard", courses };
  const { canSync } = frame;

  switch (tab) {
    case "rating":
      return <DashboardView tab={tab} res={await fetchRating(ctx, sp)} {...common} render={(d) => <RatingTab d={d} sp={sp} path={path} canSync={canSync} />} />;
    case "risk":
      return <DashboardView tab={tab} res={await fetchRisk(ctx, sp)} {...common} render={(d) => <RiskTab d={d} sp={sp} path={path} canSync={canSync} />} />;
    case "social":
      return <DashboardView tab={tab} res={await fetchSocial(ctx, sp)} {...common} render={(d) => <SocialTab d={d} canSync={canSync} />} />;
    case "tutor-kpi":
      return <DashboardView tab={tab} res={await fetchTutorKpi(ctx, sp)} {...common} render={(d) => <TutorKpiTab d={d} canSync={canSync} />} />;
    default:
      return (
        <DashboardView
          tab={tab}
          res={await fetchOverview(ctx, sp)}
          {...common}
          render={(d) => (
            <>
              <OverviewTab o={d} canSync={canSync} />
              {/* D-130: kontrakt qarzdorligi — jami, fakultet / kurs kesimi, matritsa */}
              <ContractDebtSection ctx={ctx} sp={sp} facultyId={frame.filters.faculty} course={frame.filters.course} canSync={canSync} />
              {/* D-125: yashash ma'lumoti to'ldirilganligi (fakultet bo'yicha) */}
              <LivingCompletionCard actor={ctx} facultyId={typeof sp.faculty === "string" ? sp.faculty : null} />
            </>
          )}
        />
      );
  }
}
