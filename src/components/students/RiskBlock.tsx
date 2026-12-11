import Link from "next/link";
import { Badge, formatDateTime } from "@/components/ui";
import { RISK_FACTOR_LABEL, studentRisk, type RiskFactorKey, type RiskLevel } from "@/server/risk";

/* D-125: talaba kartasida xavf balli (0–100), zona va omillar tushuntirishi. */
export const RISK_ZONE: Record<RiskLevel, { label: string; tone: "success" | "warning" | "danger" }> = {
  stable: { label: "Yashil", tone: "success" },
  medium: { label: "Sariq", tone: "warning" },
  high: { label: "Qizil", tone: "danger" },
};

export function RiskBadge({ score, level, critical }: { score: number; level: RiskLevel; critical?: boolean }) {
  const z = RISK_ZONE[level] ?? RISK_ZONE.stable;
  return (
    <Badge tone={z.tone} size="sm" dot title={`Xavf balli ${score} / 100 · ${z.label} zona${critical ? " · kritik" : ""}`}>
      <span className="te-num">{score}</span>
      {critical ? " · kritik" : ""}
    </Badge>
  );
}

export async function RiskBlock({ studentId, canConfigure }: { studentId: string; canConfigure: boolean }) {
  const r = await studentRisk(studentId);
  return (
    <section className="rounded-card border border-line bg-surface p-5" aria-labelledby="sec-risk" data-testid="risk-block">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 id="sec-risk" className="text-base font-semibold text-fg">Erta ogohlantirish: xavf balli</h2>
        {r ? <RiskBadge score={r.score} level={r.level} critical={r.critical} /> : null}
        {canConfigure ? (
          <Link href="/settings/risk-model" className="ml-auto text-xs font-medium text-primary hover:underline">
            Xavf modeli sozlamalari
          </Link>
        ) : null}
      </div>
      {!r ? (
        <p className="text-sm text-muted">Hali hisoblanmagan — xavf balli har kuni tungi sinxrondan keyin hisoblanadi.</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-muted">
            <span className="te-num text-2xl font-semibold text-fg">{r.score}</span> / 100 · {RISK_ZONE[r.level]?.label ?? r.level} zona · hisoblangan: {formatDateTime(r.computedAt)}
          </p>
          <ul className="flex flex-col divide-y divide-line-subtle" data-testid="risk-factors">
            {[...r.factors]
              .sort((a, b) => b.points - a.points)
              .map((f) => (
                <li key={f.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2">
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="text-sm font-medium text-fg">{RISK_FACTOR_LABEL[f.key as RiskFactorKey] ?? f.key}</span>
                    <span className="text-xs text-muted">{f.note}</span>
                    <span className="relative h-1.5 rounded-full bg-sunken" aria-hidden>
                      <span className={f.share >= 0.67 ? "absolute inset-y-0 left-0 rounded-full bg-danger" : f.share >= 0.34 ? "absolute inset-y-0 left-0 rounded-full bg-warning" : "absolute inset-y-0 left-0 rounded-full bg-success"} style={{ width: `${Math.round(f.share * 100)}%` }} />
                    </span>
                  </span>
                  <span className="te-num whitespace-nowrap text-right text-sm">
                    <span className={f.points > 0 ? "font-semibold text-fg" : "text-muted"}>+{f.points}</span>
                    <span className="block text-2xs text-subtle">og&apos;irlik {f.weight}</span>
                  </span>
                </li>
              ))}
          </ul>
        </>
      )}
    </section>
  );
}
