import Link from "next/link";
import { Card, formatDateTime, formatNumber } from "@/components/ui";
import { tutorLivingCounts } from "@/server/living";
import { tutorRiskyStudents } from "@/server/risk";
import { RiskBadge } from "./RiskBlock";

/**
 * D-125: tyutor sahifasi (`/tutors/[id]`, `/me`) — "Xavfli talabalar" (qizil/sariq, ball bo'yicha) va yashash ma'lumoti
 * to'ldirilmagan talabalar soni. Ruxsat — chaqiruvchi sahifa (tyutor scope'i).
 */
export async function TutorRiskPanel({ tutorId, filterByTutor = true }: { tutorId: string; filterByTutor?: boolean }) {
  const studentsHref = (q: Record<string, string>) => `/students?${new URLSearchParams({ ...(filterByTutor ? { tutorId } : {}), ...q })}`;
  const [risk, living] = await Promise.all([tutorRiskyStudents(tutorId, 10), tutorLivingCounts(tutorId)]);
  if (!living.total) return null;
  return (
    <div className="grid gap-4 lg:grid-cols-3" data-testid="tutor-risk-panel">
      <Card
        title="Xavfli talabalar"
        headingLevel={2}
        className="lg:col-span-2"
        subtitle={risk.computedAt ? `Qizil: ${formatNumber(risk.high)} · sariq: ${formatNumber(risk.medium)} · hisoblangan ${formatDateTime(risk.computedAt)}` : "Xavf balli hali hisoblanmagan (tungi sinxrondan keyin)"}
        actions={
          risk.high + risk.medium ? (
            <Link href={studentsHref({ risk: "red", sort: "risk_desc" })} className="text-sm font-medium text-primary hover:underline">
              Hammasi
            </Link>
          ) : null
        }
      >
        {risk.items.length ? (
          <ul className="flex flex-col divide-y divide-line-subtle" data-testid="risky-students">
            {risk.items.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <RiskBadge score={r.score} level={r.level} critical={r.critical} />
                <Link href={`/students/${r.id}`} className="font-medium text-fg hover:text-primary hover:underline">
                  {r.fullName}
                </Link>
                <span className="text-xs text-muted">{r.groupName ?? ""}</span>
                {r.top ? <span className="w-full truncate text-xs text-muted sm:ml-auto sm:w-auto sm:max-w-[50%]" title={r.top}>{r.top}</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-2 text-sm text-muted">{risk.computedAt ? "Qizil yoki sariq zonadagi talaba yo'q." : "Hisoblangach shu yerda ko'rinadi."}</p>
        )}
      </Card>
      <Card title="Yashash ma'lumoti" headingLevel={2}>
        <div className="flex flex-col gap-2" data-testid="living-missing">
          <p className="te-num text-2xl font-semibold text-fg">
            {formatNumber(living.missing)} <span className="text-base font-medium text-muted">/ {formatNumber(living.total)}</span>
          </p>
          <p className="text-sm text-muted">talabada yashash turi yoki xarita nuqtasi (joyida GPS) kiritilmagan.</p>
          {living.missing ? (
            <Link href={studentsHref({ living: "missing" })} className="text-sm font-medium text-primary hover:underline">
              To&apos;ldirilmaganlar ro&apos;yxati ▸
            </Link>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
