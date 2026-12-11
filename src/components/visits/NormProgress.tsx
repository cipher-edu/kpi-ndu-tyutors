import Link from "next/link";
import type { TutorNormProgress } from "@/server/visits";
import { Badge, formatNumber, formatPercent } from "@/components/ui";

/*
 * D-120: tyutor talabalari kesimida tashrif normasi bajarilishi — "bajarildi x/norma" (faqat qabul qilingan tashriflar),
 * "Qolganlar" filtri (`?<param>=remaining`). Server Component.
 */
export function NormProgress({ data, remainingHref, allHref, onlyRemaining, limit = 300 }: { data: TutorNormProgress; remainingHref: string; allHref: string; onlyRemaining: boolean; limit?: number }) {
  const { totals, quarters } = data;
  const multi = quarters.length > 1;
  const qName = new Map(quarters.map((q, i) => [q.id, `${i + 1}`]));
  const rows = data.rows.filter((r) => r.norm > 0 && (!onlyRemaining || r.counted < r.norm));
  if (!quarters.length) return <p className="m-0 text-sm text-muted">Bu davrda KPI choraklari yo&apos;q — normalar choraklarga bog&apos;lanadi.</p>;
  return (
    <div className="flex flex-col gap-3" data-testid="norm-progress">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-medium text-fg">{totals.pct == null ? "Bajarilish: — (Σ norma = 0)" : `Bajarilish: ${formatPercent(totals.pct)} — ${formatNumber(totals.num)}/${formatNumber(totals.den)} tashrif`}</span>
        <Badge tone="success" size="sm">{`Bajarildi: ${formatNumber(totals.done)}`}</Badge>
        <Badge tone={totals.remaining ? "warning" : "neutral"} size="sm">{`Qolgan: ${formatNumber(totals.remaining)}`}</Badge>
        <span className="text-xs text-muted">{`${quarters.map((q) => q.name).join(", ")} · to'liq ball ≥ ${data.settings.fullThresholdPct}%`}</span>
      </div>
      <nav aria-label="Norma filtri" className="flex gap-3 text-sm">
        {onlyRemaining ? <Link href={allHref} className="text-link hover:underline">Hammasi</Link> : <span className="font-medium text-fg">Hammasi</span>}
        {onlyRemaining ? <span className="font-medium text-fg">Qolganlar</span> : <Link href={remainingHref} className="text-link hover:underline">{`Qolganlar (${formatNumber(totals.remaining)})`}</Link>}
      </nav>
      {rows.length ? (
        <div className="relative overflow-x-auto rounded-card border border-line bg-surface">
          <table className="w-full min-w-[520px] border-collapse text-sm">
            <caption className="sr-only">Talabalar bo&apos;yicha tashrif normasi</caption>
            <thead>
              <tr className="bg-surface-2 text-left text-xs text-muted">
                <th scope="col" className="px-3 py-2 font-medium">Talaba</th>
                {multi ? <th scope="col" className="px-3 py-2 font-medium">Chorak</th> : null}
                <th scope="col" className="px-3 py-2 font-medium">Kategoriya</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Bajarildi / norma</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Kutilmoqda</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map((r) => (
                <tr key={`${r.studentId}:${r.periodId}`} className="border-t border-line-subtle">
                  <td className="px-3 py-2">
                    <Link href={`/students/${r.studentId}`} className="text-fg hover:text-primary hover:underline">{r.fullName}</Link>
                    {r.groupName ? <span className="block text-2xs text-subtle">{r.groupName}</span> : null}
                  </td>
                  {multi ? <td className="px-3 py-2 text-muted">{qName.get(r.periodId) ?? "—"}</td> : null}
                  <td className="px-3 py-2 text-muted">
                    {r.categoryName ?? "—"}
                    {r.offline ? <span className="block text-2xs text-subtle">faqat joyida</span> : null}
                  </td>
                  <td className={`te-num px-3 py-2 text-right ${r.counted >= r.norm ? "text-success-fg" : "font-medium text-warning-fg"}`}>{`${r.counted}/${r.norm}`}</td>
                  <td className="te-num px-3 py-2 text-right text-muted">{r.pending || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="m-0 text-sm text-muted">{onlyRemaining ? "Barcha normalar bajarilgan." : "Normasi bor talaba yo'q (Sozlamalar → Tashrif normalari)."}</p>
      )}
      {rows.length > limit ? <p className="m-0 text-xs text-muted">{`Birinchi ${limit} ta ko'rsatildi (jami ${formatNumber(rows.length)}).`}</p> : null}
    </div>
  );
}
