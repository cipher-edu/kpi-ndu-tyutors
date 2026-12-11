import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Badge, Card, EmptyState, LinkTabs, PageHeader, Progress, StatCard, Table, formatDate, formatDateTime, formatScore, type Column } from "@/components/ui";
import { KpiAnalysisPanel } from "@/components/kpi/KpiAnalysisPanel";
import { EvidenceForm } from "@/components/kpi/pages/EvidenceForm";
import { entriesSummary } from "@/server/kpi/evidence-rules";
import { DisputeForm } from "@/components/kpi/pages/DisputeForm";
import { AppealForm } from "@/components/kpi/pages/AppealForm";
import { UrlDrawer } from "@/components/kpi/pages/UrlDrawer";
import { CategoryBadge, Forbidden, KIND_LABEL, KpiNotConfigured, PeriodMeta, SUB_STATUS_TONE, href, one, type SP } from "@/components/kpi/pages/common";
import { hasPermission, requirePageUser } from "@/server/auth";
import { getEvidenceFileLimits, getMyKpi, getPanelData, maxEntriesForCriterion, metricHasSource, myAppeals, myHistory, normTargetText, type MyCriterionDto } from "@/server/kpi";
import { fileDisputeAction, saveAppealDraftAction, saveDraftAction, submitAppealAction, tutorTransitionAction } from "./actions";

export const metadata: Metadata = { title: "Mening KPI" };
export const dynamic = "force-dynamic";

const TABS = ["evidence", "result", "history"] as const;
type Tab = (typeof TABS)[number];

/**
 * `/kpi/my` (KP §P5) — tyutorning o'z KPI'si: A-blok (vazirlik nizomi, 100 ball) va B-blok (ish beruvchi) mezonlari,
 * dalil yuklash va holati, natija (dvigatel), tarix. Faqat real ma'lumot (D-62): davr/model yo'q → "Sozlanmagan".
 */
export default async function MyKpiPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser(undefined, "/kpi/my");
  if (!hasPermission(ctx, "kpi.evidence.manage_own")) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Mening KPI" description="Tyutorning o'z KPI dalillari va natijasi." />
        <Forbidden text="Bu sahifa faqat tyutorlar uchun. Tyutorlar natijalarini ko'rish — “KPI natijalari” bo'limida." />
      </div>
    );
  }
  const sp = await searchParams;
  const tab: Tab = (TABS as readonly string[]).includes(one(sp, "tab") ?? "") ? (one(sp, "tab") as Tab) : "evidence";
  const filter = one(sp, "filter") === "action" ? "action" : null;
  const critParam = one(sp, "criterion");
  const disputeParam = one(sp, "dispute");
  const appealParam = one(sp, "appeal");
  const submissionParam = one(sp, "submission");
  const data = await getMyKpi(ctx, one(sp, "periodId"));

  if (data.state === "not_tutor") {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Mening KPI" />
        <EmptyState title="Tyutor profili bog'lanmagan" description="Hisobingiz HEMIS'dagi tyutor yozuviga bog'lanmagan. HEMIS orqali bir marta kiring yoki administratorga murojaat qiling." />
      </div>
    );
  }
  if (data.state === "not_configured") {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Mening KPI" meta={<PeriodMeta periods={data.periods} period={data.period} basePath="/kpi/my" />} />
        <KpiNotConfigured reason={data.reason} message={data.message} canManage={{ models: hasPermission(ctx, "kpi.models.manage"), periods: hasPermission(ctx, "kpi.periods.manage") }} />
      </div>
    );
  }

  const { period, criteria, counts } = data;
  const base = { periodId: period.id, tab: tab === "evidence" ? undefined : tab };
  const panel = await getPanelData(ctx, period.id, data.tutorId).catch(() => null);
  // D-123: ish beruvchi (B) mezonlari natijasi — `bCriteria` (kodlar A bilan kesishmaydi).
  const scoreOf = new Map([...(panel?.result.criteria ?? []), ...(panel?.result.bCriteria ?? [])].map((c) => [c.code, c]));
  const final = period.status === "closed" || period.status === "archived";
  const aw = data.appealWindow;
  const hasNorms = criteria.some((c) => c.norm);
  const editableBase = data.uploadEnabled && (period.status === "open" || period.status === "review");
  const disputeOpen = period.status === "open" || period.status === "review";
  const actionNeeded = (c: MyCriterionDto) => c.needsEvidence && (!c.submission || c.submission.status === "draft" || c.submission.status === "returned");
  const rows = filter === "action" ? criteria.filter(actionNeeded) : criteria;
  const deadline = period.submitDeadline ? new Date(period.submitDeadline) : null;
  const daysLeft = deadline ? Math.ceil((deadline.getTime() - Date.now()) / 86_400_000) : null;

  const cols: Column<MyCriterionDto>[] = [
    { id: "code", header: "Kod", cell: (c) => <span className="font-mono text-xs">{c.code}</span> },
    {
      id: "name",
      header: "Mezon",
      minWidth: 280,
      cell: (c) => (
        <div className="flex min-w-0 flex-col">
          <span className="font-medium text-fg">{c.name}</span>
          {c.description ? <span className="truncate text-2xs text-muted" title={c.description}>{c.description}</span> : null}
        </div>
      ),
    },
    { id: "max", header: "Max", align: "end", cell: (c) => <span className="te-num">{formatScore(c.maxScore)}</span> },
    { id: "kind", header: "Turi", cell: (c) => <span className="text-xs text-muted">{KIND_LABEL[c.kind] ?? c.kind}</span> },
    {
      id: "status",
      header: "Holat",
      cell: (c) => {
        if (!c.needsEvidence) {
          const r = scoreOf.get(c.code);
          const metric = c.kind === "auto_metric" ? String((c.config as { metric?: string }).metric ?? "") : null;
          if (metric !== null && !metricHasSource(metric) && (!r || r.status === "missing")) {
            return (
              <Badge tone="neutral" size="sm" icon="circleDashed" title={`“${metric}” ko'rsatkichi tizimda hali hisoblanmaydi (HEMIS/ERP manbasi ulanmagan) — 0 ball emas, manba yo'q`}>
                Manba yo&apos;q
              </Badge>
            );
          }
          return <span className="text-xs text-muted" title={r?.explanation}>{r ? (r.status === "missing" ? "∅ Ma'lumot yo'q" : "Hisoblangan") : "Avtomatik hisoblanadi"}</span>;
        }
        if (!c.submission) return <Badge tone="neutral" size="sm">To&apos;ldirilmagan</Badge>;
        const ent = c.submission.entries;
        return (
          <span className="flex flex-col items-start gap-0.5">
            <Badge tone={SUB_STATUS_TONE[c.submission.status] ?? "neutral"} size="sm" dot>
              {c.submission.statusLabel}
              {c.submission.attempt > 1 ? ` · ${c.submission.attempt}-urinish` : ""}
            </Badge>
            {/* D-129: dalil sanog'i — yozuvlar / fayllar */}
            {ent.length ? <span className="te-num text-2xs text-muted">{entriesSummary(ent.length, ent.reduce((n, e) => n + e.files.length, 0))}</span> : null}
          </span>
        );
      },
    },
    {
      id: "score",
      header: "Ball",
      align: "end",
      cell: (c) => {
        const r = scoreOf.get(c.code);
        if (r && r.points !== null && r.status === "ok") return <span className="te-num font-semibold">{formatScore(r.points)}</span>;
        return <span className="text-subtle">—</span>;
      },
    },
    ...(hasNorms
      ? [
          {
            id: "norm",
            header: "Norma",
            minWidth: 150,
            cell: (c: MyCriterionDto) => {
              if (!c.norm) return <span className="text-subtle">—</span>;
              const actual = scoreOf.get(c.code)?.norm?.actual ?? (c.kind === "manual_scale" ? (c.submission?.claimedValue ?? null) : (c.submission?.quantity ?? null));
              return (
                <span className="text-xs" title={c.norm.note ?? undefined}>
                  kerak <b className="te-num text-fg">{normTargetText(c.norm)}</b> · bajarildi <b className="te-num text-fg">{actual === null ? "—" : `${formatScore(actual)}${c.norm.unit === "pct" ? "%" : ""}`}</b>
                </span>
              );
            },
          } as Column<MyCriterionDto>,
        ]
      : []),
    {
      id: "due",
      header: "Muddat",
      cell: (c) => (c.submission?.dueAt && (c.submission.status === "submitted" || c.submission.status === "in_review") ? <span className="te-num text-xs">{formatDateTime(c.submission.dueAt)} gacha</span> : <span className="text-subtle">—</span>),
    },
    {
      id: "disp",
      header: "E'tiroz",
      cell: (c) => {
        // D-123: yakuniy natijadan keyin — e'tiroz (rais ko'rib chiqadi).
        if (c.appeal) {
          const st = c.appeal.status;
          return (
            <Link href={href("/kpi/my", { ...base, filter, appeal: c.id })} scroll={false}>
              <Badge size="sm" tone={st === "approved" ? "success" : st === "rejected" ? "danger" : st === "draft" ? "neutral" : "info"} dot>
                {st === "approved" ? "Qanoatlantirildi" : st === "rejected" ? "Rad etildi" : st === "draft" ? "Qoralama" : "Ko'rilmoqda"}
              </Badge>
            </Link>
          );
        }
        if (final) {
          const r = scoreOf.get(c.code);
          if (!r || aw.state !== "open" || c.kind === "survey") return <span className="text-subtle">—</span>;
          return (
            <Link href={href("/kpi/my", { ...base, filter, appeal: c.id })} scroll={false} className="text-xs font-medium text-link hover:underline">
              E&apos;tiroz berish
            </Link>
          );
        }
        if (c.dispute) {
          const st = c.dispute.status;
          return (
            <Link href={href("/kpi/my", { ...base, filter, dispute: c.id })} scroll={false}>
              <Badge size="sm" tone={st === "approved" ? "success" : st === "rejected" ? "danger" : "info"} dot>
                {st === "approved" ? "Qanoatlantirildi" : st === "rejected" ? "Rad etildi" : "Ko'rilmoqda"}
              </Badge>
            </Link>
          );
        }
        const r = scoreOf.get(c.code);
        if (!r || r.status === "pending" || !disputeOpen) return <span className="text-subtle">—</span>;
        return (
          <Link href={href("/kpi/my", { ...base, filter, dispute: c.id })} scroll={false} className="text-xs font-medium text-link hover:underline">
            E&apos;tiroz bildirish
          </Link>
        );
      },
    },
    {
      id: "act",
      header: "Amal",
      cell: (c) =>
        c.needsEvidence ? (
          <Link href={href("/kpi/my", { ...base, filter, criterion: c.id })} scroll={false} className="text-sm font-medium text-link hover:underline">
            {!c.submission ? "To'ldirish" : c.submission.status === "returned" ? "Tuzatish" : c.submission.status === "draft" ? "Davom ettirish" : "Ko'rish"}
          </Link>
        ) : (
          <span className="text-subtle">—</span>
        ),
    },
  ];

  const blocks = [...new Set(rows.map((c) => `${c.part}|${c.blockCode}|${c.blockName}`))];
  const drawerCrit = critParam ? criteria.find((c) => c.id === critParam) : undefined;
  // Bildirishnoma havolasi `?submission=<id>` — dalil, e'tiroz yoki yakuniy e'tirozga mos oyna.
  const bySub = submissionParam ? criteria.find((c) => c.submission?.id === submissionParam || c.dispute?.id === submissionParam || c.appeal?.id === submissionParam) : undefined;
  const drawerCritFinal = drawerCrit ?? (bySub && bySub.submission?.id === submissionParam ? bySub : undefined);
  const disputeCrit = disputeParam ? criteria.find((c) => c.id === disputeParam) : bySub && bySub.dispute?.id === submissionParam ? bySub : undefined;
  const appealCrit = appealParam ? criteria.find((c) => c.id === appealParam) : bySub && bySub.appeal?.id === submissionParam ? bySub : undefined;
  // D-131: yozuvlar chegarasi (perCriterion → mezon config → umumiy → 10; quantity_capped — kamida cap/perUnit) va fayl chegaralari.
  const maxEntries = drawerCritFinal?.needsEvidence ? await maxEntriesForCriterion(drawerCritFinal) : 10;
  const fileLimits = drawerCritFinal || appealCrit ? await getEvidenceFileLimits() : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Mening KPI"
        description="Har chorak yakunida har bir mezon bo'yicha dalil topshiring; komissiya 3 ish kuni ichida ko'rib chiqadi."
        meta={<PeriodMeta periods={data.periods} period={period} basePath="/kpi/my" keep={{ tab: base.tab }} />}
        tabs={
          <LinkTabs
            aria-label="Mening KPI bo'limlari"
            value={tab}
            items={[
              { id: "evidence", label: "Dalillar", href: href("/kpi/my", { periodId: period.id }), count: counts.returned || undefined },
              { id: "result", label: "Natijam", href: href("/kpi/my", { periodId: period.id, tab: "result" }) },
              { id: "history", label: "Tarix", href: href("/kpi/my", { periodId: period.id, tab: "history" }) },
            ]}
          />
        }
      />

      {counts.returned > 0 ? (
        <Alert tone="warning" title={`${counts.returned} ta dalil qaytarildi`} action={<Link href={href("/kpi/my", { periodId: period.id, filter: "action" })} className="text-sm font-medium underline">Ko&apos;rish</Link>}>
          Baholovchi izohini o&apos;qib, tuzatib qayta topshiring.
        </Alert>
      ) : period.status === "review" ? (
        <Alert tone="warning">Topshirish muddati tugadi{deadline ? ` (${formatDate(deadline)})` : ""}. Faqat qaytarilgan dalillarni tuzatish mumkin.</Alert>
      ) : period.status === "closed" || period.status === "archived" ? (
        <Alert tone="neutral">
          Davr yopilgan{period.closedAt ? ` (${formatDate(period.closedAt)})` : ""}. Natijalar yakuniy.
          {aw.state === "open" ? ` Rozi bo'lmasangiz, ${aw.until ? formatDateTime(aw.until) : ""} gacha mezon bo'yicha e'tiroz berishingiz mumkin (“E'tiroz” ustuni).` : ""}
        </Alert>
      ) : !data.uploadEnabled ? (
        <Alert tone="neutral">Dalil yuklash vaqtincha o&apos;chirilgan.</Alert>
      ) : data.participant && !data.participant.included ? (
        <Alert tone="warning">Siz {period.name} KPI qatnashuvchilari ro&apos;yxatida emassiz. Sabab: {data.participant.reason ?? "ko'rsatilmagan"}. Savol bo&apos;lsa — Yoshlar bilan ishlash bo&apos;limi.</Alert>
      ) : null}

      {tab === "evidence" ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Dalil topshirilgan mezonlar" value={`${counts.done} / ${counts.evidence}`} icon="clipboardCheck" tone={counts.evidence && counts.done === counts.evidence ? "success" : "primary"} />
            <StatCard label="Baholash kutilmoqda" value={String(counts.submitted)} icon="inbox" tone="info" />
            <StatCard label="Qaytarilgan" value={String(counts.returned)} icon="alert" tone={counts.returned ? "warning" : "neutral"} href={href("/kpi/my", { periodId: period.id, filter: "action" })} />
            <StatCard
              label={panel ? (panel.context.resultStatus === "final" ? "Nizom (yakuniy)" : "Nizom (oraliq)") : "Nizom"}
              value={panel ? formatScore(panel.result.A) : "—"}
              unit={panel ? "/ 100" : undefined}
              icon="star"
              tone="violet"
              split={period.bVersionId && panel ? [{ label: "Ish beruvchi", value: panel.result.B === null ? "—" : `${formatScore(panel.result.B)} / 100` }] : undefined}
            />
          </div>
          <Card padding="sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-[220px] flex-1">
                <Progress value={counts.evidence ? (counts.done / counts.evidence) * 100 : 0} label={`${counts.done}/${counts.evidence} mezon`} />
              </div>
              {daysLeft !== null && period.status === "open" ? (
                <Badge tone={daysLeft <= 1 ? "danger" : daysLeft <= 3 ? "warning" : "neutral"}>
                  {daysLeft > 0 ? `Topshirishga ${daysLeft} kun (${formatDateTime(deadline)})` : "Topshirish muddati bugun"}
                </Badge>
              ) : null}
              <span className="flex gap-2 text-sm">
                <Link href={href("/kpi/my", { periodId: period.id })} className={filter ? "text-link hover:underline" : "font-semibold text-fg"} aria-current={!filter ? "true" : undefined}>
                  Hammasi
                </Link>
                <span className="text-subtle">·</span>
                <Link href={href("/kpi/my", { periodId: period.id, filter: "action" })} className={filter ? "font-semibold text-fg" : "text-link hover:underline"} aria-current={filter ? "true" : undefined}>
                  Harakat kerak ({criteria.filter(actionNeeded).length})
                </Link>
              </span>
            </div>
          </Card>
          {rows.length === 0 ? (
            <EmptyState variant="no-results" title="Harakat talab qiladigan mezon yo'q" description="Barcha dalillar topshirilgan yoki baholanmoqda." />
          ) : (
            blocks.map((b) => {
              const [part, code, name] = b.split("|");
              const list = rows.filter((c) => c.part === part && c.blockCode === code);
              return (
                <Card key={b} title={`${part === "B" ? "Ish beruvchi mezonlari" : "Vazirlik nizomi"} · ${code}. ${name}`} padding="none">
                  <Table columns={cols} rows={list} getRowId={(c) => c.id} caption={`${code} bloki mezonlari`} />
                </Card>
              );
            })
          )}
          {appealCrit ? (
            <UrlDrawer title={`E'tiroz (yakuniy natija) · ${appealCrit.code} · ${appealCrit.name}`} closeHref={href("/kpi/my", { ...base, filter })}>
              <AppealForm
                periodId={period.id}
                criterion={{ id: appealCrit.id, code: appealCrit.code, name: appealCrit.name, maxScore: appealCrit.maxScore }}
                currentScore={scoreOf.get(appealCrit.code)?.points ?? null}
                appeal={appealCrit.appeal}
                window={aw}
                decideDays={data.appealSettings.decideDays}
                saveAction={saveAppealDraftAction}
                submitAction={submitAppealAction}
                fileLimits={fileLimits}
              />
            </UrlDrawer>
          ) : drawerCritFinal ? (
            <UrlDrawer title={`${drawerCritFinal.code} · ${drawerCritFinal.name}`} closeHref={href("/kpi/my", { ...base, filter })}>
              {drawerCritFinal.needsEvidence ? (
                <EvidenceForm
                  periodId={period.id}
                  periodRange={{ from: period.startsOn, to: period.endsOn }}
                  criterion={{ id: drawerCritFinal.id, code: drawerCritFinal.code, name: drawerCritFinal.name, description: drawerCritFinal.description, kind: drawerCritFinal.kind, maxScore: drawerCritFinal.maxScore, config: drawerCritFinal.config, blockName: drawerCritFinal.blockName }}
                  submission={drawerCritFinal.submission}
                  editable={editableBase && !(data.participant && !data.participant.included)}
                  readOnlyReason={!editableBase ? "Hozir dalilni o'zgartirib bo'lmaydi (davr holati yoki yuklash o'chirilgan)." : null}
                  saveAction={saveDraftAction}
                  transitionAction={tutorTransitionAction}
                  norm={drawerCritFinal.norm ? { target: normTargetText(drawerCritFinal.norm), unit: drawerCritFinal.norm.unit } : null}
                  maxEntries={maxEntries}
                  fileLimits={fileLimits}
                />
              ) : (
                <p className="text-sm text-muted">Bu mezon avtomatik hisoblanadi — dalil talab qilinmaydi.</p>
              )}
            </UrlDrawer>
          ) : disputeCrit ? (
            <UrlDrawer title={`E'tiroz · ${disputeCrit.code} · ${disputeCrit.name}`} closeHref={href("/kpi/my", { ...base, filter })}>
              <DisputeForm
                periodId={period.id}
                criterion={{ id: disputeCrit.id, code: disputeCrit.code, name: disputeCrit.name, maxScore: disputeCrit.maxScore }}
                currentScore={scoreOf.get(disputeCrit.code)?.points ?? null}
                dispute={disputeCrit.dispute}
                canFile={disputeOpen && !!scoreOf.get(disputeCrit.code) && scoreOf.get(disputeCrit.code)?.status !== "pending"}
                readOnlyReason={!disputeOpen ? "Davr yopilgan — e'tiroz bildirib bo'lmaydi." : !scoreOf.get(disputeCrit.code) ? "Mezon hali baholanmagan — e'tiroz natija hisoblangandan keyin bildiriladi." : null}
                action={fileDisputeAction}
              />
            </UrlDrawer>
          ) : critParam || disputeParam || appealParam || submissionParam ? (
            <UrlDrawer title="Topilmadi" closeHref={href("/kpi/my", { ...base, filter })}>
              <EmptyState variant="error" title="Sahifa topilmadi yoki sizda ko'rish huquqi yo'q." />
            </UrlDrawer>
          ) : null}
        </>
      ) : tab === "result" ? (
        panel ? (
          <Card padding="md">
            <KpiAnalysisPanel result={panel.result} context={panel.context} viewer="tutor" />
          </Card>
        ) : (
          <EmptyState title="Natija hali hisoblanmagan" description="Natija komissiya dalilni tasdiqlagach yoki administrator qayta hisoblagach paydo bo'ladi. Avtomatik mezonlar HEMIS sinxronidan keyin hisoblanadi." />
        )
      ) : (
        <>
          <HistoryTab ctxPromise={myHistory(ctx)} />
          <AppealsHistory rowsPromise={myAppeals(ctx)} />
        </>
      )}
    </div>
  );
}

async function HistoryTab({ ctxPromise }: { ctxPromise: ReturnType<typeof myHistory> }) {
  const rows = await ctxPromise;
  if (!rows.length) return <EmptyState title="Tarix yo'q" description="Oldingi davrlarda hisoblangan natijalaringiz shu yerda ko'rinadi." />;
  type R = (typeof rows)[number];
  const cols: Column<R>[] = [
    { id: "p", header: "Davr", cell: (r) => <Link href={href("/kpi/my", { periodId: r.periodId, tab: "result" })} className="font-medium text-link hover:underline">{r.periodName}</Link> },
    { id: "m", header: "Model", cell: (r) => <span className="font-mono text-xs">{r.modelCode}</span> },
    { id: "a", header: "A", align: "end", cell: (r) => <span className="te-num font-semibold">{formatScore(r.A)}</span> },
    { id: "b", header: "B", align: "end", cell: (r) => <span className="te-num">{formatScore(r.B)}</span> },
    { id: "t", header: "Jami", align: "end", cell: (r) => <span className="te-num">{formatScore(r.total)}</span> },
    { id: "c", header: "Toifa", cell: (r) => <CategoryBadge code={r.categoryCode} forced={r.categoryForced} /> },
    { id: "s", header: "Holat", cell: (r) => <Badge size="sm" tone={r.status === "final" ? "success" : "warning"}>{r.status === "final" ? "Yakuniy" : "Oraliq"}</Badge> },
  ];
  return (
    <Card padding="none">
      <Table columns={cols} rows={rows} getRowId={(r) => r.periodId} caption="KPI tarixi" />
    </Card>
  );
}

/** D-123: tyutorning yakuniy natijadan keyingi e'tirozlari tarixi (arxiv). */
async function AppealsHistory({ rowsPromise }: { rowsPromise: ReturnType<typeof myAppeals> }) {
  const rows = await rowsPromise;
  if (!rows.length) return null;
  type R = (typeof rows)[number];
  const cols: Column<R>[] = [
    { id: "p", header: "Davr", cell: (r) => r.periodName },
    { id: "c", header: "Mezon", minWidth: 220, cell: (r) => (<span><span className="font-mono text-xs">{r.criterionCode}</span> {r.criterionName}</span>) },
    { id: "s", header: "Holat", cell: (r) => <Badge size="sm" tone={r.status === "approved" ? "success" : r.status === "rejected" ? "danger" : r.status === "draft" ? "neutral" : "info"}>{r.statusLabel}</Badge> },
    { id: "o", header: "Avvalgi ball", align: "end", cell: (r) => <span className="te-num">{r.scoreAtFiling === null ? "—" : formatScore(r.scoreAtFiling)}</span> },
    { id: "n", header: "Yangi ball", align: "end", cell: (r) => <span className="te-num font-semibold">{r.newScore === null ? "—" : formatScore(r.newScore)}</span> },
    { id: "d", header: "Sana", cell: (r) => <span className="text-xs">{formatDateTime(r.decidedAt ?? r.submittedAt)}</span> },
    { id: "r", header: "Qaror sababi", minWidth: 220, cell: (r) => <span className="text-xs text-muted">{r.reason ?? "—"}</span> },
  ];
  return (
    <Card title="E'tirozlarim" padding="none">
      <Table columns={cols} rows={rows} getRowId={(r) => r.id} caption="E'tirozlar tarixi" />
    </Card>
  );
}
