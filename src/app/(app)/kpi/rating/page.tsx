import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Badge, Card, EmptyState, LinkTabs, PageHeader, StatCard, Table, controlClasses, cn, formatDateTime, formatNumber, formatScore, type Column } from "@/components/ui";
import { CategoryBadge, Forbidden, KpiNotConfigured, PeriodMeta, href, one, type SP } from "@/components/kpi/pages/common";
import { hasPermission, requirePageUser } from "@/server/auth";
import { getRating, RATING_MIN_FOR_STATS, ratingHistory, type ResultRowDto } from "@/server/kpi";
import type { RatingSnapshotRow } from "@/db/schema/rating";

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
  if (one(sp, "tab") === "history") return <HistoryView ctx={ctx} snapshotId={one(sp, "snapshot") ?? null} />;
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
        <EmptyState variant="disabled" title="Bu funksiya hozircha o'chirilgan" description="Reyting hozircha tyutorlarga ochilmagan. Administrator uni yoqqach, shu sahifada ko'rinadi." />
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
  // D-123: "Umumiy" — faqat davrga og'irliklar to'plami (ichki buyruq) biriktirilgan bo'lsa; aks holda Nizom va Ish beruvchi alohida.
  const hasTotal = !!period.weightSetId;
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
    { id: "a", header: "Nizom (100)", align: "end", cell: (r) => <span className={cn("te-num", scope !== "B" && "font-semibold")}>{formatScore(r.A)}</span> },
    ...(data.hasB ? [{ id: "b", header: "Ish beruvchi (100)", align: "end", cell: (r: Row) => <span className={cn("te-num", scope === "B" && "font-semibold")}>{r.B === null ? "—" : formatScore(r.B)}</span> } as Column<Row>] : []),
    ...(data.hasB && hasTotal ? [{ id: "t", header: "Umumiy", align: "end", cell: (r: Row) => <span className={cn("te-num", scope === "total" && "font-semibold")}>{formatScore(r.total)}</span> } as Column<Row>] : []),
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
        actions={
          <Link href="/kpi/rating?tab=history" className="text-sm font-medium text-link hover:underline">
            Tarix (yopilgan davrlar) →
          </Link>
        }
        tabs={
          <LinkTabs
            aria-label="Reyting turi"
            value={scope === "total" && !(data.hasB && hasTotal) ? "A" : scope}
            variant="pill"
            items={[
              { id: "A", label: "Nizom (100)", href: href("/kpi/rating", { ...keep, scope: "A" }) },
              ...(data.hasB ? [{ id: "B", label: "Ish beruvchi (100)", href: href("/kpi/rating", { ...keep, scope: "B" }) }] : []),
              ...(data.hasB && hasTotal ? [{ id: "total", label: "Umumiy", href: href("/kpi/rating", { ...keep, scope: undefined }) }] : []),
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
              label={`O'rtacha (${scope === "B" ? "Ish beruvchi" : scope === "A" || !hasTotal ? "Nizom" : "Umumiy"})`}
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

/** Qotirilgan reytinglar (davr yopilganda `kpi_rating_snapshots`). */
async function HistoryView({ ctx, snapshotId }: { ctx: Parameters<typeof ratingHistory>[0]; snapshotId: string | null }) {
  const h = await ratingHistory(ctx, { snapshotId }).catch(() => null);
  const header = (
    <PageHeader
      title="Reyting tarixi"
      description="Davr yopilganda reyting qotiriladi (o'rin, ball, toifa, F.I.O.) va keyin o'zgarmaydi. Davr qayta ochilib yopilsa — yangi nusxa."
      actions={
        <Link href="/kpi/rating" className="text-sm font-medium text-link hover:underline">
          ← Joriy reyting
        </Link>
      }
    />
  );
  if (!h) return <div className="flex flex-col gap-6">{header}<EmptyState variant="error" title="Sahifa topilmadi yoki sizda ko'rish huquqi yo'q." /></div>;
  if (h.state === "forbidden") return <div className="flex flex-col gap-6">{header}<Forbidden /></div>;
  if (h.state === "feature_off")
    return (
      <div className="flex flex-col gap-6">
        {header}
        <EmptyState variant="disabled" title="Bu funksiya hozircha o'chirilgan" description="Reyting hozircha tyutorlarga ochilmagan. Administrator uni yoqqach, shu sahifada ko'rinadi." />
      </div>
    );
  if (!h.snapshots.length)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <EmptyState title="Qotirilgan reyting yo'q" description="Hali birorta KPI davri yopilmagan. Davr yopilganda (KPI davrlari → Davrni yopish) reyting shu yerda saqlanadi." />
      </div>
    );
  const sel = h.selected;
  const cols: Column<RatingSnapshotRow>[] = [
    { id: "rank", header: "O'rin", align: "end", cell: (r) => <span className="te-num font-semibold">{r.rankLabel}</span> },
    { id: "t", header: "Tyutor", sticky: "start", minWidth: 240, cell: (r) => <span className={cn("font-medium", r.tutorId === h.myTutorId ? "text-primary" : "text-fg")}>{r.fullName}</span> },
    { id: "f", header: "Fakultet", minWidth: 180, cell: (r) => r.facultyName ?? <span className="text-subtle">—</span> },
    { id: "a", header: "Nizom (100)", align: "end", cell: (r) => <span className="te-num">{formatScore(r.A)}</span> },
    { id: "b", header: "Ish beruvchi (100)", align: "end", cell: (r) => <span className="te-num">{r.B === null ? "—" : formatScore(r.B)}</span> },
    { id: "j", header: "Umumiy", align: "end", cell: (r) => <span className="te-num font-semibold">{formatScore(r.total)}</span> },
    { id: "c", header: "Toifa", cell: (r) => <CategoryBadge code={r.categoryCode} label={r.categoryLabel} forced={r.categoryForced} /> },
  ];
  return (
    <div className="flex flex-col gap-6">
      {header}
      <Card title="Qotirilgan nusxalar" padding="sm">
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
          {h.snapshots.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-2">
              <Link href={`/kpi/rating?tab=history&snapshot=${x.id}`} className={cn("hover:underline", sel?.id === x.id ? "font-semibold text-fg" : "text-link")} aria-current={sel?.id === x.id ? "true" : undefined}>
                {x.periodName}
                {x.seq > 1 ? ` · ${x.seq}-nusxa` : ""}
              </Link>
              <span className="text-xs text-muted">
                {formatDateTime(x.takenAt)} · {x.takenByName ?? "—"} · reytingda {x.n}, baholanmagan {x.notEvaluated}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      {sel ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="O'rtacha (Jami)" value={sel.stats ? formatScore(sel.stats.mean) : "—"} unit={sel.stats ? undefined : `n < ${RATING_MIN_FOR_STATS}`} icon="barChart" tone="primary" />
            <StatCard label="Median" value={sel.stats ? formatScore(sel.stats.median) : "—"} icon="activity" tone="violet" />
            <StatCard label="Reytingda / baholanmagan" value={`${sel.n} / ${sel.notEvaluated}`} icon="users" tone="neutral" />
          </div>
          {sel.rows.length ? (
            <Card padding="none">
              <Table columns={cols} rows={sel.rows} getRowId={(r) => r.tutorId} caption={`${sel.periodName} — qotirilgan reyting`} activeRowId={h.myTutorId ?? undefined} />
            </Card>
          ) : (
            <EmptyState variant="no-results" title="Sizning ko'rish doirangizda qator yo'q" />
          )}
        </>
      ) : null}
    </div>
  );
}
