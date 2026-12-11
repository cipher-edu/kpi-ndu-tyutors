import Link from "next/link";
import { Card, formatNumber, formatPercent } from "@/components/ui";
import type { Actor } from "@/server/http/service";
import { livingCompletionByFaculty } from "@/server/living";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * D-125: yashash ma'lumoti to'ldirilganligi (ERP: yashash turi + joyida GPS nuqtasi) — fakultet bo'yicha foiz.
 * Rahbariyat paneli va dashboard "Umumiy" tabi uchun kichik karta. Scope — `students.read` (dekan — o'z fakulteti).
 */
export async function LivingCompletionCard({ actor, facultyId }: { actor: Actor; facultyId?: string | null }) {
  const d = await livingCompletionByFaculty(actor, facultyId && UUID.test(facultyId) ? facultyId : null).catch(() => null);
  if (!d || !d.total) return null;
  const rows = [...d.rows].sort((a, b) => a.pct - b.pct || b.total - a.total);
  return (
    <Card
      title="Yashash ma'lumoti to'ldirilganligi"
      subtitle={`${formatNumber(d.complete)} / ${formatNumber(d.total)} talaba · ${formatPercent(d.pct)} — ERP'da yashash turi va joyida olingan GPS nuqtasi`}
      headingLevel={2}
      actions={
        <Link href="/students?living=missing" className="text-sm font-medium text-primary hover:underline">
          To&apos;ldirilmaganlar
        </Link>
      }
    >
      <ul className="flex flex-col divide-y divide-line-subtle" data-testid="living-completion">
        {rows.map((r) => (
          <li key={r.facultyId ?? "none"} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2 text-sm">
            <span className="flex min-w-0 flex-col gap-1">
              <span className="truncate text-fg">{r.facultyName}</span>
              <span className="relative h-1.5 rounded-full bg-sunken" aria-hidden>
                <span className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${Math.min(100, r.pct)}%` }} />
              </span>
            </span>
            <span className="te-num whitespace-nowrap text-right">
              <span className="font-semibold text-fg">{formatPercent(r.pct)}</span>
              <span className="block text-2xs text-muted">
                {formatNumber(r.complete)} / {formatNumber(r.total)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
