import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Badge, Card, EmptyState, LinkTabs, PageHeader, StatCard, Table, controlClasses, cn, formatDateTime, formatNumber, formatScore, type Column } from "@/components/ui";
import { CategoryBadge, Forbidden, KpiNotConfigured, PeriodMeta, href, one, type SP } from "@/components/kpi/pages/common";
import { hasPermission, requirePageUser } from "@/server/auth";
import { getRating, RATING_MIN_FOR_STATS, type ResultRowDto } from "@/server/kpi";

export const metadata: Metadata = { title: "Reyting" };
export const dynamic = "force-dynamic";

type Row = ResultRowDto & { facultyRank: number | null };

/**
 * `/kpi/rating` (KP §P10) — deterministik reyting: `Jami DESC, A DESC, xom A DESC, F.I.O.` (server; UI qayta tartiblamaydi).
 * Teng uchlik → bir xil o'rin "N=" (standart musobaqa: 1, 2, 3=, 3=, 5). Baholanmaganlar reytingga kirmaydi.
 * n < 10 bo'lsa o'rtacha/median ko'rsatilmaydi (kichik tanlov). Fakultet filtri — o'rin universitet bo'yicha qoladi.
 */
export default async function RatingPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser(undefined, "/kpi/rating");
  const sp = await searchParams;
  const s = one(sp, "scope");
  const faculty = one(sp, "faculty") ?? null;
  const q = one(sp, "q") ?? null;
  const data = await getRating(ctx, { periodId: one(sp, "periodId"), scope: s === "A" || s === "B" ? s : "total", facultyId: faculty, q });

  if (data.state === "forbidden") {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Reyting" />
        <Forbidden />
      </div>
    );
  }
  if (data.state === "feature_off") {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Reyting" />
        <EmptyState variant="disabled" title="Bu funksiya hozircha o'chirilgan" description="Reyting tyutorlarga ko'rsatilmaydi (rating.visible_to_tutors)." />
      </div>
    );
  }
  if (data.state === "not_configured") {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Reyting" meta={<PeriodMeta periods={data.periods} period={data.period} basePath="/kpi/rating" />} />
        <KpiNotConfigured reason={data.reason} message={data.message} canManage={{ models: hasPermission(ctx, "kpi.models.manage"), periods: hasPermission(ctx, "kpi.periods.manage") }} />
      </div>
    );
  }

  const { period, rows, scope, stats, n } = data;
  const keep = { periodId: period.id, scope: scope === "total" ? undefined : scope, faculty: faculty ?? undefined, q: q ?? undefined };
  const staff = hasPermission(ctx, "kpi.read") && !ctx.grants.every((g) => g.role === "tutor");
  const totalDist = data.distribution.reduce((a, d) => a + d.count, 0);
  const sel = cn(controlClasses, "h-9 px-2.5 text-sm text-fg");

  const cols: Column<Row>[] = [
    {
      id: "rank",
      header: "O'rin",
      align: "end",
      cell: (r) => (
        <span className="te-num font-semibold" title={r.tied ? "Teng ball: Jami → A → xom A bo'yicha ham teng — bir xil o'rin" : undefined}>
          {r.rank !== null && r.rank <= 3 ? <span aria-hidden>{["🥇", "🥈", "🥉"][r.rank - 1]} </span> : null}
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
          {staff ? (
            <Link href={href("/kpi/results", { periodId: period.id, tutor: r.tutorId })} className="truncate font-medium text-fg hover:text-primary hover:underline">
              {r.fullName}
            </Link>
          ) : (
            <span className={cn("truncate font-medium", r.tutorId === data.myTutorId ? "text-primary" : "text-fg")}>{r.fullName}</span>
          )}
          {faculty && r.facultyRank ? <span className="text-2xs text-muted">fakultet ichida #{r.facultyRank}</span> : null}
        </div>
      ),
    },
    { id: "fac", header: "Fakultet", minWidth: 180, cell: (r) => r.facultyName ?? <span className="text-subtle">—</span> },
    { id: "st", header: "Talabalar", align: "end", cell: (r) => <span className="te-num">{r.studentCount ?? "—"}</span> },
    { id: "a", header: "A", align: "end", cell: (r) => <span className={cn("te-num", scope === "A" && "font-semibold")}>{formatScore(r.A)}</span> },
    ...(data.hasB
      ? [
          { id: "b", header: "B", align: "end", cell: (r: Row) => <span className={cn("te-num", scope === "B" && "font-semibold")}>{formatScore(r.B)}</span> } as Column<Row>,
          { id: "t", header: "Jami", align: "end", cell: (r: Row) => <span className={cn("te-num", scope === "total" && "font-semibold")}>{formatScore(r.total)}</span> } as Column<Row>,
        ]
      : []),
    { id: "cat", header: "Toifa", cell: (r) => <CategoryBadge code={r.categoryCode} label={r.categoryLabel} forced={r.categoryForced} /> },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Reyting"
        description="Tartib server tomonidan qulflangan: Jami → A → xom A; teng ballarda bir xil o'rin (“=”). Baholanmagan tyutorlar reytingga kirmaydi."
        meta={
          <span className="flex flex-wrap items-center gap-2">
            <PeriodMeta periods={data.periods} period={period} basePath="/kpi/rating" keep={{ scope: keep.scope }} />
            <Badge tone={data.final ? "success" : "warning"} size="sm">
              {data.final ? "Yakuniy" : "Oraliq reyting"}
            </Badge>
            {data.asOf ? <span className="text-xs text-muted">Hisob: {formatDateTime(data.asOf)}</span> : null}
          </span>
        }
        tabs={
          <LinkTabs
            aria-label="Reyting turi"
            value={scope}
            variant="pill"
            items={[
              { id: "total", label: "Jami", href: href("/kpi/rating", { ...keep, scope: undefined }) },
              { id: "A", label: "A-blok", href: href("/kpi/rating", { ...keep, scope: "A" }) },
              ...(data.hasB ? [{ id: "B", label: "B-blok", href: href("/kpi/rating", { ...keep, scope: "B" }) }] : []),
            ]}
          />
        }
      />

      {!data.final && rows.length ? <Alert tone="warning">Oraliq reyting — davr yopilmagan, ballar o&apos;zgarishi mumkin.</Alert> : null}

      {rows.length === 0 && data.notEvaluatedCount === 0 && !faculty && !q ? (
        <EmptyState title="Reyting hali yo'q" description="Reyting KPI natijalari hisoblangandan keyin paydo bo'ladi (“KPI natijalari” → “Qayta hisoblash”)." />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <StatCard
              label={`O'rtacha (${scope === "total" ? "Jami" : scope})`}
              value={stats ? formatScore(stats.mean) : "—"}
              unit={stats ? undefined : `n = ${n} < ${RATING_MIN_FOR_STATS}`}
              icon="barChart"
              tone="primary"
            />
            <StatCard label="Median" value={stats ? formatScore(stats.median) : "—"} unit={stats ? undefined : "kichik tanlov"} icon="activity" tone="violet" />
            <StatCard label="Reytingda / baholanmagan" value={`${formatNumber(n)} / ${formatNumber(data.notEvaluatedCount)}`} icon="users" tone="neutral" />
          </div>
          {totalDist > 0 ? (
            <Card title="Toifalar taqsimoti" padding="sm">
              <div className="flex h-4 w-full overflow-hidden rounded-full bg-sunken" role="img" aria-label={data.distribution.map((d) => `${d.label}: ${d.count}`).join(", ")}>
                {data.distribution
                  .filter((d) => d.count > 0)
                  .map((d) => (
                    <span
                      key={d.code}
                      title={`${d.label}: ${d.count}`}
                      style={{ width: `${(d.count / totalDist) * 100}%` }}
                      className={cn(
                        "h-full",
                        d.code === "excellent" || d.code === "high" ? "bg-success" : d.code === "good" || d.code === "effective" ? "bg-primary" : d.code === "satisfactory" ? "bg-warning" : d.code === "unsatisfactory" ? "bg-danger" : "bg-line-strong",
                      )}
                    />
                  ))}
              </div>
              <ul className="m-0 mt-3 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-muted">
                {data.distribution.map((d) => (
                  <li key={d.code}>
                    {d.label}: <b className="te-num text-fg">{d.count}</b> ({Math.round((d.count / totalDist) * 100)}%)
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <form method="get" role="search" aria-label="Reytingni filtrlash" className="flex flex-wrap items-end gap-3 rounded-card border border-line bg-surface p-4">
            <input type="hidden" name="periodId" value={period.id} />
            {scope !== "total" ? <input type="hidden" name="scope" value={scope} /> : null}
            <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs text-muted">
              Qidiruv (F.I.O.)
              <input name="q" defaultValue={q ?? ""} className={sel} />
            </label>
            {staff ? (
              <label className="flex flex-col gap-1 text-xs text-muted">
                Fakultet (o&apos;rin universitet bo&apos;yicha qoladi)
                <select name="faculty" defaultValue={faculty ?? ""} className={sel}>
                  <option value="">Hammasi</option>
                  {data.faculties.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <button type="submit" className={cn(controlClasses, "h-9 px-3 text-sm font-medium text-fg hover:bg-hover")}>
              Qo&apos;llash
            </button>
          </form>

          {rows.length ? (
            <Card padding="none">
              <Table columns={cols} rows={rows} getRowId={(r) => r.tutorId} caption="Tyutorlar reytingi" activeRowId={data.myTutorId ?? undefined} />
            </Card>
          ) : (
            <EmptyState variant="no-results" title="Filtrlarga mos natija yo'q" retryHref={href("/kpi/rating", { periodId: period.id })} />
          )}
          {data.notEvaluatedCount ? <p className="m-0 text-xs text-muted">Baholanmagan tyutorlar reytingga kirmaydi ({data.notEvaluatedCount}).</p> : null}
        </>
      )}
    </div>
  );
}
