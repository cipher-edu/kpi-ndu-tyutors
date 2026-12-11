import type { Metadata } from "next";
import Link from "next/link";
import { requirePageUser } from "@/server/auth";
import { tutorRoutePlan } from "@/server/visits";
import { EmptyState, formatNumber, PageHeader } from "@/components/ui";
import { RoutePlanner } from "@/components/visits/RoutePlanner";
import { OfflineQueuePanel } from "@/components/visits/offline/OfflineQueuePanel";

export const metadata: Metadata = { title: "Bugungi marshrut" };
export const dynamic = "force-dynamic";

/**
 * `/visits/route` (D-126) — tyutor: joriy chorakda tashrif normasi bajarilmagan talabalar, xaritada (kalitsiz Yandex vidjeti),
 * yaqin manzillar (≤ 50 m / bir xil manzil) bitta xonadon tashrifi, tartib — joriy GPS'dan eng yaqin qo'shni. Ruxsat `visits.create`.
 */
export default async function RoutePage() {
  const ctx = await requirePageUser("visits.create", "/visits/route");
  const back = (
    <Link href="/visits" className="text-sm font-medium text-link hover:underline">
      ← Tashriflarim
    </Link>
  );
  if (!ctx.tutorId) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Bugungi marshrut" meta={back} />
        <EmptyState variant="forbidden" title="Tyutor profili topilmadi" description="Marshrut faqat tyutor profiliga bog'langan akkaunt uchun." />
      </div>
    );
  }
  const plan = await tutorRoutePlan(ctx);
  const desc = !plan.quarter
    ? "Joriy chorak topilmadi."
    : plan.mode === "norm"
      ? `${plan.quarter.name}: tashrif normasi hali bajarilmagan talabalar (faqat qabul qilingan tashriflar hisoblanadi).`
      : `${plan.quarter.name}: talabalarga tashrif normasi belgilanmagan — chorakda qabul qilingan tashrifi yo'q talabalar ko'rsatilmoqda.`;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Bugungi marshrut" description={desc} meta={back} />
      <OfflineQueuePanel userId={ctx.userId} />
      {plan.total === 0 ? (
        <EmptyState title="Bugun borilishi kerak bo'lgan talaba yo'q" description={plan.quarter ? "Joriy chorakdagi barcha talabalaringiz uchun norma bajarilgan." : "Chorak (KPI davri) belgilanmagan — administratorga murojaat qiling."} />
      ) : (
        <>
          <p className="m-0 text-sm text-muted" data-testid="route-total">
            Jami {formatNumber(plan.total)} talaba · {formatNumber(plan.stops.length + plan.noGeo.length)} ta joy
          </p>
          <RoutePlanner stops={plan.stops} noGeo={plan.noGeo} householdMax={plan.householdMax} />
        </>
      )}
    </div>
  );
}
