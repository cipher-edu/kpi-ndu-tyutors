import { Badge, Icon, cn, formatDate, formatScore } from "@/components/ui";
import { KPI_TIER_VAR, kpiCategory } from "@/components/ui/kpi";
import { Progress } from "@/components/ui/Progress";
import type { CriterionDecision, CriterionResultDto, KpiScaleBand, ModifierResultDto, ThresholdResult } from "./types";

/*
 * "Tyutor KPI tahlili" paneli bo'laklari (UX §5.4, DESIGN §7.3). Hammasi Server Component (hook'siz) —
 * F2 drawer'i (client) ichida ham ishlaydi. Chegaralar koddan emas — model versiyasidan (`bands`).
 * F1 Sprint 1 da `KpiScaleBar`/`CriterionRow`/`BlockScoreCard`/`ThresholdList` ni ui/ ga chiqarsa — shu yerdan almashtiriladi.
 */

/** Baholovchi rol nomi (ARCHITECTURE §5.1). `rbac.ts` client bundle'ga tortilmasligi uchun lokal nusxa. */
export const EVALUATOR_LABEL: Record<string, string> = {
  commission: "Komissiya",
  commission_chair: "Komissiya raisi",
  leadership: "Rahbariyat",
  prevention_inspector: "Profilaktika inspektori",
  dean: "Dekan",
};

export const evaluatorLabel = (role: string | null) => (role ? (EVALUATOR_LABEL[role] ?? role) : "Avtomatik");

/* ───────────── Shkala chizig'i ───────────── */

export function KpiScaleBar({ bands, value, max = 100, forced }: { bands: KpiScaleBand[]; value: number | null; max?: number; forced?: boolean }) {
  const sorted = [...bands].sort((a, b) => a.min - b.min);
  const segs = sorted.map((b, i) => {
    const to = i < sorted.length - 1 ? sorted[i + 1].min : max;
    return { ...b, from: b.min, to, def: kpiCategory(b.code) };
  });
  const active = value == null ? null : [...segs].reverse().find((s) => value >= s.from) ?? null;
  const pos = value == null ? null : Math.min(100, Math.max(0, (value / max) * 100));
  const range = (s: (typeof segs)[number], i: number) =>
    i === 0 ? `<${formatScore(s.to).replace(/,00$/, "")}` : i === segs.length - 1 ? `${s.from}–${max}` : `${s.from}–${s.to - 1}`;

  return (
    <figure className="m-0">
      <figcaption className="sr-only">
        Toifa shkalasi: {segs.map((s, i) => `${s.label} ${range(s, i)}`).join("; ")}.
        {value != null ? ` Joriy ball ${formatScore(value)}${active ? ` — ${forced ? "majburan qoniqarsiz" : active.label}` : ""}.` : ""}
      </figcaption>
      <div aria-hidden className="relative pt-5">
        {pos != null ? (
          <span className="absolute top-0 -translate-x-1/2 text-fg" style={{ left: `${pos}%` }}>
            <svg width="12" height="10" viewBox="0 0 12 10"><path d="M0 0h12L6 10z" fill="currentColor" /></svg>
          </span>
        ) : null}
        <div className="flex gap-0.5">
          {segs.map((s) => (
            <div
              key={s.code}
              className={cn("h-2.5 first:rounded-l-full last:rounded-r-full", active?.code === s.code ? "" : "opacity-45")}
              style={{ width: `${((s.to - s.from) / max) * 100}%`, background: KPI_TIER_VAR[s.def.tier].solid }}
            />
          ))}
        </div>
        <div className="mt-1.5 flex gap-0.5 text-2xs leading-tight">
          {segs.map((s, i) => (
            <div key={s.code} className="min-w-0" style={{ width: `${((s.to - s.from) / max) * 100}%` }}>
              <span className={cn("block truncate", active?.code === s.code ? "font-semibold text-fg" : "text-muted")}>{s.label}</span>
              <span className="te-num block text-subtle">{range(s, i)}</span>
            </div>
          ))}
        </div>
      </div>
    </figure>
  );
}

/* ───────────── Hisob zanjiri ───────────── */

const MOD_LABEL: Record<string, string> = {
  load_coef: "yuklama koeffitsienti",
  over_norm: "me'yordan ortiq",
  student_winner: "talaba g'olib",
  cap: "chegara",
  false_data: "soxta ma'lumot",
};

function modStep(m: ModifierResultDto): string {
  const name = MOD_LABEL[m.code] ?? m.code;
  if (m.kind === "cap") return `cap ${formatScore(m.value).replace(/,00$/, "")}`;
  if (m.kind === "add") return `${m.value >= 0 ? "+" : "−"}${formatScore(Math.abs(m.value))} ${name}`;
  return `×${m.value.toFixed(2)} ${name}`;
}

export function CalcChain({
  rawA,
  A,
  B,
  total,
  weights,
  modifiers,
}: {
  rawA: number;
  A: number;
  B: number | null;
  total: number;
  weights: { wA: number; wB: number };
  modifiers: ModifierResultDto[];
}) {
  const applied = modifiers.filter((m) => m.applied);
  const skipped = modifiers.filter((m) => !m.applied);
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <ol className="m-0 flex list-none flex-wrap items-center gap-x-1.5 gap-y-1 p-0" aria-label="Hisob zanjiri">
        <li className="te-num">
          xom A <strong className="font-semibold">{formatScore(rawA)}</strong>
        </li>
        {applied.map((m) => (
          <li key={m.code} className="te-num inline-flex items-center gap-1.5" title={m.explanation}>
            <Icon name="chevronRight" size={14} className="text-subtle" aria-hidden />
            <span className="text-muted">{modStep(m)}</span>
            <Icon name="chevronRight" size={14} className="text-subtle" aria-hidden />
            <span className="font-medium">{formatScore(m.after)}</span>
          </li>
        ))}
        <li className="te-num inline-flex items-center gap-1.5">
          <span aria-hidden className="text-subtle">=</span>
          A <strong className="font-semibold">{formatScore(A)}</strong>
        </li>
        <li className="te-num text-muted">
          {B == null
            ? `(B yo'q → Jami ${formatScore(total)})`
            : `· Jami = A×${weights.wA.toFixed(2)} + B ${formatScore(B)}×${weights.wB.toFixed(2)} = ${formatScore(total)}`}
        </li>
      </ol>
      {skipped.length ? (
        <p className="m-0 text-xs text-subtle">Qo&apos;llanmagan: {skipped.map((m) => m.explanation).join(" · ")}</p>
      ) : null}
    </div>
  );
}

/* ───────────── Chegaraviy talablar ───────────── */

export function ThresholdList({ items }: { items: ThresholdResult[] }) {
  if (!items.length) return <p className="m-0 text-sm text-muted">Bu modelda chegaraviy talab yo&apos;q.</p>;
  const sorted = [...items].sort((a, b) => Number(a.passed) - Number(b.passed));
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm">
      {sorted.map((t) => (
        <li key={t.code} className={cn("flex items-start gap-2", t.passed ? "text-fg" : "font-medium text-danger-fg")}>
          <Icon name={t.passed ? "checkCircle" : "xCircle"} size={16} className={cn("mt-0.5 shrink-0", t.passed ? "text-success" : "text-danger")} aria-hidden />
          <span>
            <span className="sr-only">{t.passed ? "Bajarilgan: " : "Buzilgan: "}</span>
            {t.explanation}
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ───────────── Mezon qatori ───────────── */

function SourceBadge({ c, decision }: { c: CriterionResultDto; decision?: CriterionDecision }) {
  if (c.status === "pending" || c.points === null)
    return (
      <Badge tone="warning" size="sm" icon="calendar">
        Kutilmoqda
      </Badge>
    );
  if (c.status === "missing" || c.source === "none")
    return (
      <Badge tone="neutral" size="sm" icon="circleDashed">
        Ma&apos;lumot yo&apos;q
      </Badge>
    );
  if (c.source === "override")
    return (
      <Badge tone="violet" size="sm" icon="edit">
        Qo&apos;lda tuzatilgan{decision ? ` · ${decision.by}` : ""}
      </Badge>
    );
  if (c.source === "approved")
    return (
      <Badge tone="success" size="sm" icon="check">
        Tasdiqlangan{decision ? ` · ${decision.by}, ${formatDate(decision.at)}` : ""}
      </Badge>
    );
  return (
    <Badge tone="neutral" size="sm" icon="refresh">
      Avtomatik
    </Badge>
  );
}

export function CriterionRow({ c, decision }: { c: CriterionResultDto; decision?: CriterionDecision }) {
  const scoreText = c.points === null ? `—/${formatScore(c.max)}` : `${formatScore(c.points)}/${formatScore(c.max)}`;
  return (
    <li className="grid grid-cols-1 gap-x-4 gap-y-1 border-t border-line-subtle py-3 first:border-t-0 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_auto]">
      <div className="flex min-w-0 items-baseline gap-2">
        <span className="te-num shrink-0 text-xs text-subtle">{c.code}</span>
        <span className="min-w-0 text-sm font-medium text-fg">{c.name.uz}</span>
      </div>
      <div className="flex min-w-0 items-center gap-3">
        <Progress
          kind="meter"
          className="flex-1"
          size="sm"
          value={c.points}
          max={c.max}
          tone={c.points === null ? "neutral" : "primary"}
          aria-label={`${c.code} ${c.name.uz}`}
          valueText={`${scoreText} ball`}
        />
        <span className="te-num w-20 shrink-0 text-right text-sm font-semibold text-fg">{scoreText}</span>
      </div>
      <div className="md:justify-self-end">
        <SourceBadge c={c} decision={decision} />
      </div>
      <p className="m-0 text-xs text-muted md:col-span-3">{c.explanation}</p>
    </li>
  );
}
