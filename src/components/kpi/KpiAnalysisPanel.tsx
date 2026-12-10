import { Alert, Avatar, Badge, ButtonLink, Button, EmptyState, Icon, Skeleton, SkeletonCard, StatusPill, cn, formatScore } from "@/components/ui";
import { KpiRing } from "@/components/ui/KpiRing";
import { kpiCategory } from "@/components/ui/kpi";
import { CalcChain, CriterionRow, KpiScaleBar, ThresholdList, evaluatorLabel } from "./parts";
import type { KpiPanelContext, KpiResultDto, KpiViewer } from "./types";

/*
 * "Tyutor KPI tahlili" (UX §5.4, D-35). Model-agnostik: bloklar/mezonlar/shkala natijadan va model versiyasidan chiziladi.
 * Server Component (hook'siz) — `/kpi/results` drawer'i, F2 `/dashboard/tutor-kpi` va tyutorning `/kpi/my?tab=result` sahifasi bir xil komponentni ishlatadi.
 * Holatlar: `KpiAnalysisPanelSkeleton` (yuklanmoqda), `KpiAnalysisEmpty` (natija yo'q), `KpiAnalysisError` (xato), panel (ma'lumot).
 */

export type KpiAnalysisPanelProps = {
  result: KpiResultDto;
  context: KpiPanelContext;
  viewer?: KpiViewer;
  /** Panel sarlavhasi (h2) — drawer ichida drawer o'z sarlavhasini beradi, shunda `false`. */
  showTitle?: boolean;
  className?: string;
};

export function KpiAnalysisPanel({ result, context, viewer = "staff", showTitle = true, className }: KpiAnalysisPanelProps) {
  const { tutor, period, model } = context;
  const cat = kpiCategory(result.category.code);
  const forced = result.category.forced;
  const notEvaluated = result.category.code === "not_evaluated";
  const failed = result.thresholds.filter((t) => !t.passed);
  const pending = result.completeness === "pending" || result.category.code === null;
  const flags = viewer === "tutor" ? context.flags.filter((f) => f.status === "confirmed") : context.flags.filter((f) => f.status !== "revoked");
  const headingId = `kpi-panel-${tutor.id}`;

  return (
    <article aria-labelledby={headingId} className={cn("flex flex-col gap-5", className)}>
      {/* Sarlavha */}
      <header className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Avatar name={tutor.fullName} size="lg" />
          <div className="min-w-0">
            {showTitle ? <p className="m-0 text-xs font-medium uppercase tracking-wide text-subtle">Tyutor KPI tahlili</p> : null}
            <h2 id={headingId} className="m-0 text-lg font-semibold text-fg">
              {tutor.fullName}
            </h2>
            <p className="m-0 text-sm text-muted">{tutor.faculty}</p>
            <ul className="m-0 mt-2 flex list-none flex-wrap gap-1.5 p-0" aria-label="Tyutor ma'lumotlari">
              <li><Badge size="sm">{tutor.position}</Badge></li>
              {tutor.tenureYears != null ? <li><Badge size="sm">Staj {tutor.tenureYears} yil</Badge></li> : null}
              <li><Badge size="sm">{tutor.studentCount} talaba</Badge></li>
              <li>
                <Badge size="sm" tone={tutor.loadCoef !== 1 ? "warning" : "neutral"}>
                  koef ×{tutor.loadCoef.toFixed(2)}
                </Badge>
              </li>
              {tutor.ratingPlace != null ? <li><Badge size="sm" tone="primary" icon="star">Reyting #{tutor.ratingPlace}</Badge></li> : null}
            </ul>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 text-sm text-muted md:justify-end">
          <span>{period.label}</span>
          <span aria-hidden>·</span>
          <span>
            {model.label} v{model.versionNo}
          </span>
          <StatusPill domain="result" status={result.completeness === "pending" ? "provisional" : context.resultStatus} />
        </div>
      </header>

      {/* KPI aylanasi + toifa + shkala */}
      <section aria-label="Umumiy natija" className="grid gap-5 rounded-card border border-line bg-surface p-4 md:grid-cols-[auto_minmax(0,1fr)] md:p-5">
        <div className="flex flex-col items-center gap-2">
          <KpiRing
            size="lg"
            value={notEvaluated ? null : result.A}
            category={pending ? null : result.category.code}
            forced={forced}
            label={notEvaluated ? "Baholanmagan" : pending ? "Oraliq" : undefined}
          />
          {result.overflow > 0 ? (
            <span className="te-num text-xs text-subtle" title="Cap (100) dan ortiq qism — reytingga kirmaydi">
              +{formatScore(result.overflow)} chegaradan ortiq
            </span>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="te-num text-sm text-muted">
              A <strong className="text-base font-semibold text-fg">{notEvaluated ? "—" : formatScore(result.A)}</strong>
            </span>
            {result.B != null ? (
              <>
                <span className="te-num text-sm text-muted">
                  B <strong className="text-base font-semibold text-fg">{formatScore(result.B)}</strong>
                </span>
                <span className="te-num text-sm text-muted">
                  Jami <strong className="text-base font-semibold text-fg">{formatScore(result.total)}</strong>
                </span>
              </>
            ) : null}
            {pending ? (
              <Badge tone="warning" icon="calendar">Oraliq — ma&apos;lumot to&apos;liq emas, toifa berilmagan</Badge>
            ) : forced ? (
              <Badge tone="danger" icon="lock">Qoniqarsiz (chegaraviy talab)</Badge>
            ) : (
              <Badge tone={TIER_TONE[cat.tier]} icon={cat.icon}>{result.category.label?.uz ?? cat.label}</Badge>
            )}
            {result.category.bonusCapPercent != null && !forced ? (
              <span className="text-xs text-subtle">ustama chegarasi ≤ {result.category.bonusCapPercent}%</span>
            ) : null}
          </div>
          {forced && failed.length ? (
            <Alert tone="danger" icon="lock" title="Qoniqarsiz — chegaraviy talab buzildi">
              {failed.map((t) => t.explanation).join("; ")}. Ball o&apos;zgarmaydi va ko&apos;rsatiladi.
            </Alert>
          ) : null}
          {notEvaluated ? (
            <Alert tone="neutral" icon="circleDashed" title="Baholanmagan">
              Bu davrda birorta ham dalil yoki avtomatik ko&apos;rsatkich yo&apos;q — toifa berilmaydi.
            </Alert>
          ) : null}
          <KpiScaleBar bands={context.scales} value={notEvaluated ? null : result.A} forced={forced} />
          <div>
            <h3 className="m-0 mb-1.5 text-xs font-medium uppercase tracking-wide text-subtle">Hisob zanjiri</h3>
            <CalcChain rawA={result.rawA} A={result.A} B={result.B} total={result.total} weights={result.weights} modifiers={result.modifiers} />
          </div>
        </div>
      </section>

      {result.warnings.length ? (
        <Alert tone="warning" title="Ogohlantirishlar">
          <ul className="m-0 list-disc pl-5">
            {result.warnings.map((w) => <li key={w}>{w}</li>)}
          </ul>
        </Alert>
      ) : null}

      {/* Chegaraviy talablar va flaglar */}
      <div className="grid gap-4 md:grid-cols-2">
        <section aria-labelledby={`${headingId}-th`} className="rounded-card border border-line bg-surface p-4">
          <h3 id={`${headingId}-th`} className="m-0 mb-2 text-sm font-semibold text-fg">Chegaraviy talablar</h3>
          <ThresholdList items={result.thresholds} />
        </section>
        <section aria-labelledby={`${headingId}-fl`} className="rounded-card border border-line bg-surface p-4">
          <h3 id={`${headingId}-fl`} className="m-0 mb-2 text-sm font-semibold text-fg">Flaglar</h3>
          {flags.length ? (
            <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
              {flags.map((f) => (
                <li key={f.id} className="flex items-start gap-2">
                  <StatusPill domain="flag" status={f.status} size="sm" />
                  <span className="min-w-0">
                    {f.note}
                    {f.status === "proposed" ? <span className="block text-xs text-subtle">Natijaga hali ta&apos;sir qilmaydi</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-muted">Flag yo&apos;q.</p>
          )}
        </section>
      </div>

      {/* Bloklar */}
      <div className="flex flex-col gap-3">
        {result.blocks.map((b) => {
          const items = result.criteria.filter((c) => c.blockCode === b.code);
          const auto = b.evaluatorRole === null;
          return (
            <details key={b.code} open className="group rounded-card border border-line bg-surface">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-card px-4 py-3 hover:bg-hover [&::-webkit-details-marker]:hidden">
                <Icon name="chevronRight" size={16} className="shrink-0 text-subtle transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
                <h3 className="m-0 min-w-0 flex-1 text-sm font-semibold text-fg">
                  {b.code}. {b.name.uz}
                </h3>
                <Badge size="sm" tone={auto ? "neutral" : "violet"} icon={auto ? "refresh" : "userCheck"}>
                  {auto ? "Avtomatik" : `Baholovchi: ${evaluatorLabel(b.evaluatorRole)}`}
                </Badge>
                <span className="te-num text-sm font-semibold text-fg">
                  {formatScore(b.points)} <span className="font-normal text-muted">/ {formatScore(b.max)}</span>
                </span>
              </summary>
              <ul className="m-0 list-none border-t border-line-subtle px-4 pb-1 pt-0">
                {items.map((c) => <CriterionRow key={c.code} c={c} decision={context.decisions[c.code]} />)}
              </ul>
            </details>
          );
        })}
      </div>

      {/* Amallar */}
      <footer className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={viewer === "tutor" ? "/kpi/my" : `/kpi/review?tutor=${encodeURIComponent(tutor.id)}&periodId=${encodeURIComponent(period.id)}`} size="sm" iconLeft="fileText">
            Dalillar ro&apos;yxati
          </ButtonLink>
          <Button size="sm" iconLeft="download" disabled title="PDF eksport — Sprint 3 (export.pdf)">
            PDF
          </Button>
          {viewer === "staff" ? (
            <Button size="sm" variant="ghost" iconLeft="alert" disabled title="Flag taklif qilish — Sprint 2">
              Flag taklif qilish
            </Button>
          ) : null}
        </div>
        <p className="te-num m-0 text-xs text-subtle">
          Dvigatel {result.engineVersion} · hash {result.inputHash.slice(0, 8)}
        </p>
      </footer>
    </article>
  );
}

const TIER_TONE = { top: "success", good: "info", mid: "warning", low: "danger", none: "neutral" } as const;

export function KpiAnalysisPanelSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-5">
      <span className="sr-only">Yuklanmoqda…</span>
      <div className="flex items-center gap-3">
        <Skeleton width={56} height={56} radius="9999px" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton width="40%" height={18} />
          <Skeleton width="25%" height={14} />
        </div>
      </div>
      <div className="flex items-center gap-5 rounded-card border border-line p-5">
        <Skeleton width={140} height={140} radius="9999px" />
        <div className="flex flex-1 flex-col gap-3">
          <Skeleton width="60%" height={16} />
          <Skeleton height={10} />
          <Skeleton width="80%" height={14} />
        </div>
      </div>
      {Array.from({ length: 5 }, (_, i) => <SkeletonCard key={i} />)}
    </div>
  );
}

/** Natija yo'q — sababi bilan (`loadKpiResult().message`); soxta ball ko'rsatilmaydi. */
export function KpiAnalysisEmpty({ periodLabel, reason }: { periodLabel?: string; reason?: string }) {
  return (
    <EmptyState
      icon="barChart"
      title="Bu davr uchun natija hisoblanmagan"
      description={reason ?? (periodLabel ? `${periodLabel}: natija davr ochilgandan va birinchi qayta hisobdan keyin paydo bo'ladi.` : undefined)}
    />
  );
}

export function KpiAnalysisError({ requestId, retryHref }: { requestId?: string; retryHref?: string }) {
  return <EmptyState variant="error" requestId={requestId} retryHref={retryHref} />;
}
