import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Badge, ButtonLink, Card, EmptyState, LinkTabs, PageHeader, StatCard, Table, controlClasses, cn, formatDateTime, formatScore, type Column } from "@/components/ui";
import { KpiAnalysisPanel } from "@/components/kpi/KpiAnalysisPanel";
import { RecalcButton } from "@/components/kpi/pages/RecalcButton";
import { UrlDrawer } from "@/components/kpi/pages/UrlDrawer";
import { tutorNormProgressForPeriod } from "@/server/visits";
import { NormProgress } from "@/components/visits/NormProgress";
import { CategoryBadge, Forbidden, KpiNotConfigured, PeriodMeta, href, one, type SP } from "@/components/kpi/pages/common";
import { hasPermission, requirePageUser } from "@/server/auth";
import { PERIOD_STATUS } from "@/components/kpi-admin/period-status";
import type { KpiPeriodStatus } from "@/db/schema/kpi";
import { cellView, getPanelData, listResults, matrixCriteria, type MatrixCriterion, type ResultRowDto } from "@/server/kpi";
import { recalcAction } from "./actions";

export const metadata: Metadata = { title: "KPI natijalari" };
export const dynamic = "force-dynamic";

/**
 * `/kpi/results` (KP §P7) — davr bo'yicha tyutorlar natijalari: bloklar, A (vazirlik nizomi), B (ish beruvchi), Jami, toifa,
 * to'liqlik (∅ ma'lumot yo'q / ⏳ kutilmoqda), holat. Tartib — reyting (server, §0.8). Qator → "Tyutor KPI tahlili" drawer'i.
 */
export default async function ResultsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser(undefined, "/kpi/results");
  const sp = await searchParams;
  if (!hasPermission(ctx, "kpi.read") || (ctx.tutorId && ctx.grants.every((g) => g.role === "tutor"))) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="KPI natijalari" />
        <Forbidden text={ctx.tutorId ? "Tyutor o'z natijasini “Mening KPI” bo'limida ko'radi." : undefined} />
      </div>
    );
  }
  const faculty = one(sp, "faculty") ?? null;
  const category = one(sp, "category") ?? null;
  const forced = one(sp, "forced") === "1";
  const q = one(sp, "q") ?? null;
  const tutorParam = one(sp, "tutor");
  const view = one(sp, "view") === "matrix" ? "matrix" : "table";
  const data = await listResults(ctx, { periodId: one(sp, "periodId"), facultyId: faculty, category, forced, q });
  if (data.state === "forbidden") return <Forbidden />;
  if (data.state === "not_configured") {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="KPI natijalari" meta={<PeriodMeta periods={data.periods} period={data.period} basePath="/kpi/results" />} />
        <KpiNotConfigured reason={data.reason} message={data.message} canManage={{ models: hasPermission(ctx, "kpi.models.manage"), periods: hasPermission(ctx, "kpi.periods.manage") }} />
      </div>
    );
  }
  const { period, rows, notEvaluated, blocks, categories } = data;
  const filters = { periodId: period.id, faculty: faculty ?? undefined, category: category ?? undefined, forced: forced ? "1" : undefined, q: q ?? undefined };
  const keep = { ...filters, view: view === "matrix" ? "matrix" : undefined };
  const mcrit: MatrixCriterion[] = view === "matrix" ? await matrixCriteria(period.aVersionId, period.bVersionId) : [];
  const all = [...rows, ...notEvaluated];
  const computed = all.length;
  const meanA = rows.length ? Math.round((rows.reduce((s, r) => s + r.A, 0) / rows.length) * 100) / 100 : null;
  const forcedCount = all.filter((r) => r.categoryForced).length;
  const panel = tutorParam ? await getPanelData(ctx, period.id, tutorParam).catch(() => undefined) : undefined;
  const sel = cn(controlClasses, "h-9 px-2.5 text-sm text-fg");
  // D-120: drawer — talaba kesimida "bajarildi x/norma" (faqat panel ochilsa, ya'ni ko'rish huquqi tasdiqlangan).
  const normRemaining = one(sp, "norm") === "remaining";
  const norm = panel && tutorParam ? await tutorNormProgressForPeriod(tutorParam, period.id).catch(() => null) : null;

  const cols: Column<ResultRowDto>[] = [
    {
      id: "rank",
      header: "#",
      align: "end",
      cell: (r) => (
        <span className="te-num font-medium" title={r.tied ? "Teng ball: Jami → A → xom A bo'yicha ham teng — bir xil o'rin" : undefined}>
          {r.rankLabel}
        </span>
      ),
    },
    {
      id: "tutor",
      header: "Tyutor",
      sticky: "start",
      minWidth: 240,
      cell: (r) => (
        <div className="flex min-w-0 flex-col">
          <Link href={href("/kpi/results", { ...keep, tutor: r.tutorId })} scroll={false} className="truncate font-medium text-fg hover:text-primary hover:underline">
            {r.fullName}
          </Link>
          <span className="truncate text-2xs text-muted">{r.facultyName ?? "—"}</span>
        </div>
      ),
    },
    {
      id: "students",
      header: "Talabalar",
      align: "end",
      cell: (r) => (
        <span className="te-num">
          {r.studentCount ?? "—"}
          {r.loadCoef && r.loadCoef !== 1 ? <span className={cn("ml-1 text-xs", r.loadCoef < 1 ? "text-warning-fg" : "text-success-fg")}>×{r.loadCoef}</span> : null}
        </span>
      ),
    },
    ...blocks.map(
      (b): Column<ResultRowDto> => ({
        id: `b-${b.code}`,
        header: <span title={b.name}>{b.code}</span>,
        align: "end",
        cell: (r) => {
          const x = r.blocks.find((y) => y.code === b.code);
          return (
            <span className="te-num text-xs">
              {formatScore(x?.points ?? 0)}
              <span className="text-subtle">/{formatScore(b.max)}</span>
            </span>
          );
        },
      }),
    ),
    {
      id: "a",
      header: "Nizom (100)",
      align: "end",
      cell: (r) => (
        <span className="te-num font-semibold">
          {formatScore(r.A)}
          {r.overflow > 0 ? <span className="ml-1 text-2xs text-muted" title="Chegaradan ortiq qism">+{formatScore(r.overflow)}</span> : null}
        </span>
      ),
    },
    ...(data.hasB
      ? [
          { id: "b", header: "Ish beruvchi (100)", align: "end", cell: (r: ResultRowDto) => <span className="te-num">{r.B === null ? "—" : formatScore(r.B)}</span> } as Column<ResultRowDto>,
          ...(data.period.weightSetId ? [{ id: "total", header: "Umumiy", align: "end", cell: (r: ResultRowDto) => <span className="te-num font-semibold">{formatScore(r.total)}</span> } as Column<ResultRowDto>] : []),
        ]
      : []),
    { id: "cat", header: "Toifa", cell: (r) => <CategoryBadge code={r.categoryCode} label={r.categoryLabel} forced={r.categoryForced} /> },
    {
      id: "complete",
      header: "To'liqlik",
      cell: (r) =>
        r.missing || r.pending ? (
          <span className="flex gap-2 text-xs">
            {r.missing ? <span title="Ma'lumot yo'q — 0 ball (siyosat: missing = zero)">∅ {r.missing}</span> : null}
            {r.pending ? <span title="Baholash kutilmoqda">⏳ {r.pending}</span> : null}
          </span>
        ) : (
          <span className="text-xs text-success-fg">To&apos;liq</span>
        ),
    },
    { id: "st", header: "Holat", cell: (r) => <Badge size="sm" tone={r.status === "final" ? "success" : "warning"}>{r.status === "final" ? "Yakuniy" : "Oraliq"}</Badge> },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="KPI natijalari"
        description="Nizom (100) — vazirlik nizomi bo'yicha baho (toifa faqat shu bo'yicha); Ish beruvchi (100) — ichki buyruq bilan qabul qilingan alohida mezonlar; Umumiy — og'irliklar to'plami biriktirilgan bo'lsa. Tartib: Umumiy → Nizom → xom ball."
        meta={
          <span className="flex flex-wrap items-center gap-2">
            <PeriodMeta periods={data.periods} period={period} basePath="/kpi/results" />
            <span className="text-xs text-muted">Hisob: {data.asOf ? formatDateTime(data.asOf) : "hali bajarilmagan"}</span>
          </span>
        }
        actions={
          <span className="flex flex-wrap items-center gap-2">
            {computed > 0 ? (
              <>
                <ButtonLink href={href("/api/v1/kpi/results/export", { ...filters, format: "xlsx" })} variant="secondary" iconLeft="download" size="sm" prefetch={false}>
                  XLSX
                </ButtonLink>
                <ButtonLink href={href("/api/v1/kpi/results/export", { ...filters, format: "csv" })} variant="ghost" iconLeft="download" size="sm" prefetch={false}>
                  CSV
                </ButtonLink>
              </>
            ) : null}
            {data.canRecalc ? <RecalcButton periodId={period.id} participants={data.participants.count} action={recalcAction} /> : null}
          </span>
        }
        tabs={
          <LinkTabs
            aria-label="Natijalar ko'rinishi"
            value={view}
            items={[
              { id: "table", label: "Bloklar", href: href("/kpi/results", filters) },
              { id: "matrix", label: "Mezonlar matritsasi", href: href("/kpi/results", { ...filters, view: "matrix" }) },
            ]}
          />
        }
      />

      {!data.participants.frozen ? (
        <Alert tone="info">Qatnashuvchilar ro&apos;yxati davr ochilganda qotirilmagan — hisobda joriy faol KPI ishtirokchisi tyutorlar ({data.participants.count}) olinadi.</Alert>
      ) : null}

      {computed === 0 && !q && !faculty && !category && !forced ? (
        <EmptyState
          title="Bu davr uchun KPI hisoblanmagan"
          description={`Davr holati: ${(PERIOD_STATUS[period.status as KpiPeriodStatus]?.label ?? period.status).toLowerCase()}. ${data.canRecalc ? "“Qayta hisoblash” tugmasi bilan natijalarni real ma'lumotdan hisoblang." : "Natijalar administrator hisoblagach paydo bo'ladi."}`}
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard label="Hisoblangan / qatnashuvchilar" value={`${computed} / ${data.participants.count}`} icon="users" tone={computed === data.participants.count ? "success" : "warning"} />
            <StatCard label="O'rtacha A" value={rows.length >= 10 && meanA !== null ? formatScore(meanA) : "—"} unit={rows.length >= 10 ? undefined : "n < 10"} icon="star" tone="primary" />
            <StatCard label="Chegaraviy buzilishlar" value={String(forcedCount)} icon="lock" tone="danger" href={href("/kpi/results", { periodId: period.id, forced: "1" })} />
            <StatCard label="Baholanmagan" value={String(notEvaluated.length)} icon="circleDashed" tone="neutral" href={href("/kpi/results", { periodId: period.id, category: "not_evaluated" })} />
            <StatCard label="Ochiq dalillar" value={String(data.openSubmissions)} icon="inbox" tone="info" href={href("/kpi/review", { periodId: period.id })} />
          </div>

          <form method="get" role="search" aria-label="Natijalarni filtrlash" className="grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-5">
            <input type="hidden" name="periodId" value={period.id} />
            {view === "matrix" ? <input type="hidden" name="view" value="matrix" /> : null}
            <label className="flex flex-col gap-1 text-xs text-muted lg:col-span-2">
              Qidiruv (F.I.O.)
              <input name="q" defaultValue={q ?? ""} className={sel} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Fakultet
              <select name="faculty" defaultValue={faculty ?? ""} className={sel}>
                <option value="">Hammasi</option>
                {data.faculties.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Toifa
              <select name="category" defaultValue={category ?? ""} className={sel}>
                <option value="">Hammasi</option>
                {categories.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
                <option value="not_evaluated">Baholanmagan</option>
              </select>
            </label>
            <div className="flex items-end gap-3">
              <label className="flex items-center gap-2 text-xs text-muted">
                <input type="checkbox" name="forced" value="1" defaultChecked={forced} /> Faqat chegaraviy buzilishlar
              </label>
              <button type="submit" className={cn(controlClasses, "h-9 px-3 text-sm font-medium text-fg hover:bg-hover")}>
                Qo&apos;llash
              </button>
            </div>
          </form>

          {rows.length + notEvaluated.length === 0 ? (
            <EmptyState variant="no-results" title="Filtrlarga mos natija yo'q" retryHref={href("/kpi/results", { periodId: period.id })} />
          ) : (
            <>
              {view === "matrix" ? (
                <MatrixTable rows={[...rows, ...notEvaluated]} crit={mcrit} tutorHref={(id) => href("/kpi/results", { ...keep, tutor: id })} activeId={tutorParam} />
              ) : rows.length ? (
                <Card padding="none">
                  <Table columns={cols} rows={rows} getRowId={(r) => r.tutorId} caption="KPI natijalari (reyting tartibida)" activeRowId={tutorParam} rowTone={(r) => (r.categoryForced ? "danger" : undefined)} />
                </Card>
              ) : null}
              {view !== "matrix" && notEvaluated.length ? (
                <Card title={`Baholanmagan (${notEvaluated.length})`} subtitle="A = 0 yoki ma'lumot yo'q — reytingga kirmaydi" padding="none">
                  <Table columns={cols.filter((c) => c.id !== "rank")} rows={notEvaluated} getRowId={(r) => r.tutorId} caption="Baholanmagan tyutorlar" activeRowId={tutorParam} />
                </Card>
              ) : null}
            </>
          )}
          <p className="m-0 text-2xs text-subtle">
            Dvigatel {data.engineVersion}
            {data.modelHash ? ` · model ${data.modelHash.slice(0, 8)}` : ""} · hisob {data.asOf ? formatDateTime(data.asOf) : "—"}
          </p>
        </>
      )}

      {tutorParam ? (
        <UrlDrawer size="lg" title="Tyutor KPI tahlili" closeHref={href("/kpi/results", keep)}>
          {panel ? (
            <>
              <KpiAnalysisPanel result={panel.result} context={panel.context} viewer="staff" showTitle={false} />
              {norm ? (
                <section className="mt-6 flex flex-col gap-3" aria-labelledby="sec-norm">
                  <h3 id="sec-norm" className="m-0 text-sm font-semibold text-fg">Tashrif normasi (V.c) — talabalar kesimida</h3>
                  <NormProgress data={norm} onlyRemaining={normRemaining} remainingHref={href("/kpi/results", { ...keep, tutor: tutorParam, norm: "remaining" })} allHref={href("/kpi/results", { ...keep, tutor: tutorParam })} />
                </section>
              ) : null}
            </>
          ) : panel === null ? (
            <EmptyState title="Natija hali hisoblanmagan" description="Bu tyutor uchun tanlangan davrda natija yo'q." />
          ) : (
            <EmptyState variant="error" title="Sahifa topilmadi yoki sizda ko'rish huquqi yo'q." />
          )}
        </UrlDrawer>
      ) : null}
    </div>
  );
}

const CELL_CLS: Record<string, string> = { ok: "", override: "font-semibold text-primary", missing: "text-subtle", pending: "text-warning-fg", no_source: "italic text-subtle" };
const CELL_TXT: Record<string, string> = { missing: "∅", pending: "⏳", no_source: "manba yo'q" };

/** Tyutor × mezon matritsasi (reyting tartibida, keyin baholanmaganlar). Katak: ball | ∅ ma'lumot yo'q | ⏳ kutilmoqda | manba yo'q. */
function MatrixTable({ rows, crit, tutorHref, activeId }: { rows: ResultRowDto[]; crit: MatrixCriterion[]; tutorHref: (id: string) => string; activeId?: string }) {
  const noSource = crit.filter((c) => c.noSource);
  const cols: Column<ResultRowDto>[] = [
    { id: "rank", header: "#", align: "end", cell: (r) => <span className="te-num">{r.rank === null ? "—" : r.rankLabel}</span> },
    {
      id: "tutor",
      header: "Tyutor",
      sticky: "start",
      minWidth: 220,
      cell: (r) => (
        <Link href={tutorHref(r.tutorId)} scroll={false} className="truncate font-medium text-fg hover:text-primary hover:underline">
          {r.fullName}
        </Link>
      ),
    },
    ...crit.map(
      (c): Column<ResultRowDto> => ({
        id: `c-${c.code}`,
        header: (
          <span title={`${c.name} (max ${c.max})${c.noSource ? " — manba yo'q" : ""}`} className={c.noSource ? "italic text-subtle" : undefined}>
            {c.code}
          </span>
        ),
        align: "end",
        cell: (r) => {
          const v = cellView(r, c);
          return (
            <span className={cn("te-num text-xs", CELL_CLS[v.state])} title={v.state === "override" ? "E'tiroz bo'yicha komissiya qo'ygan ball" : v.text}>
              {v.points !== null ? formatScore(v.points) : CELL_TXT[v.state] ?? v.text}
              {v.state === "override" ? "*" : ""}
            </span>
          );
        },
      }),
    ),
    { id: "a", header: "Nizom (100)", align: "end", cell: (r) => <span className="te-num font-semibold">{formatScore(r.A)}</span> },
    { id: "cat", header: "Toifa", cell: (r) => <CategoryBadge code={r.categoryCode} label={r.categoryLabel} forced={r.categoryForced} /> },
  ];
  return (
    <>
      {noSource.length ? (
        <Alert tone="neutral" title={`Manba yo'q: ${noSource.map((c) => c.code).join(", ")}`}>
          Bu avtomatik ko&apos;rsatkichlar ({noSource.map((c) => c.metric).join(", ")}) tizimda hali hisoblanmaydi — 0 ball soxta qiymat emas, manba ulanmaguncha
          “ma&apos;lumot yo&apos;q” sifatida qoladi.
        </Alert>
      ) : null}
      <Card padding="none">
        <Table columns={cols} rows={rows} getRowId={(r) => r.tutorId} caption="Mezonlar matritsasi (tyutor × mezon)" activeRowId={activeId} />
      </Card>
      <p className="m-0 text-2xs text-subtle">Belgilar: ∅ — ma&apos;lumot yo&apos;q (0 ball), ⏳ — dalil baholanmoqda, “manba yo&apos;q” — ko&apos;rsatkich tizimda hisoblanmaydi, * — e&apos;tiroz bo&apos;yicha override.</p>
    </>
  );
}
