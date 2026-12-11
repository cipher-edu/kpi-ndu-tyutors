import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Badge, Card, EmptyState, LinkTabs, PageHeader, StatCard, Table, controlClasses, cn, formatDateTime, type Column } from "@/components/ui";
import { ReviewForm } from "@/components/kpi/pages/ReviewForm";
import { entriesSummary } from "@/server/kpi/evidence-rules";
import { UrlDrawer } from "@/components/kpi/pages/UrlDrawer";
import { AutoRefresh } from "@/components/kpi/pages/AutoRefresh";
import { Forbidden, KpiNotConfigured, PeriodMeta, SUB_STATUS_TONE, href, one, type SP } from "@/components/kpi/pages/common";
import { hasPermission, requirePageUser } from "@/server/auth";
import { getReviewItem, reviewQueue, type QueueItemDto, type SlaState } from "@/server/kpi";
import { reviewTransitionAction } from "./actions";

export const metadata: Metadata = { title: "Tasdiqlash navbati" };
export const dynamic = "force-dynamic";

const SLA_TONE: Record<SlaState, "danger" | "warning" | "neutral"> = { overdue: "danger", today: "warning", normal: "neutral" };

/**
 * `/kpi/review` (KP §P6) — tekshiruvchi navbati: dalillarni olish, tasdiqlash (ball), qaytarish/rad (izoh majburiy).
 * Ko'rinadigan dalillar — mezon baholovchisi rolingizga mos va scope ichida; o'z dalilingiz yo'q.
 * Dekan — faqat `kpi.dean_precheck` yoqilsa (izoh/qaytarish). SLA — 3 ish kuni, server hisoblaydi. Avtomatik tasdiqlash yo'q.
 */
export default async function ReviewPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser(undefined, "/kpi/review");
  const sp = await searchParams;
  const tab = one(sp, "tab") === "done" ? "done" : "queue";
  const mine = one(sp, "mine") !== "0";
  const slaRaw = one(sp, "sla");
  const sla = slaRaw === "overdue" || slaRaw === "today" || slaRaw === "normal" ? (slaRaw as SlaState) : null;
  const q = one(sp, "q") ?? null;
  const subId = one(sp, "submission");
  const data = await reviewQueue(ctx, { periodId: one(sp, "periodId"), tab, mine, sla, q });

  if (data.state === "forbidden") {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Tasdiqlash navbati" description="Komissiya a'zolari, rais, rahbariyat va profilaktika inspektori uchun." />
        <Forbidden
          text={
            ctx.grants.some((g) => g.role === "dean")
              ? "Dekan oldindan tekshiruvi funksiyasi hozircha o'chirilgan (Sozlamalar → Funksiyalar)."
              : "Dalillarni baholash huquqi faqat komissiya a'zolari, komissiya raisi, rahbariyat (656-son buyruq, 3-blok) va profilaktika inspektorida bor."
          }
        />
        {hasPermission(ctx, "kpi.flags.propose") || hasPermission(ctx, "kpi.flags.confirm") ? (
          <p className="m-0 text-center text-sm text-muted">
            Modifikator flagini taklif qilish mumkin:{" "}
            <Link href="/kpi/review/flags" className="font-medium text-link hover:underline">
              Modifikator flaglari →
            </Link>
          </p>
        ) : null}
      </div>
    );
  }
  if (data.state === "not_configured") {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Tasdiqlash navbati" meta={<PeriodMeta periods={data.periods} period={data.period} basePath="/kpi/review" />} />
        <KpiNotConfigured reason={data.reason} message={data.message} canManage={{ models: hasPermission(ctx, "kpi.models.manage"), periods: hasPermission(ctx, "kpi.periods.manage") }} />
      </div>
    );
  }

  const { period, items, counts } = data;
  const keep = { periodId: period.id, tab: tab === "done" ? "done" : undefined, mine: mine ? undefined : "0", sla: sla ?? undefined, q: q ?? undefined };
  const closed = period.status === "closed" || period.status === "archived";
  const detail = subId ? await getReviewItem(ctx, subId).catch(() => null) : null;

  const cols: Column<QueueItemDto>[] = [
    {
      id: "sla",
      header: "SLA",
      cell: (i) =>
        i.sla ? (
          <Badge tone={SLA_TONE[i.sla]} size="sm" title="Avtomatik tasdiqlash yo'q — muddat o'tsa ham dalil navbatda qoladi">
            {i.slaLabel}
          </Badge>
        ) : (
          <span className="text-subtle">—</span>
        ),
    },
    {
      id: "tutor",
      header: "Tyutor",
      minWidth: 220,
      sticky: "start",
      cell: (i) => (
        <div className="flex min-w-0 flex-col">
          <Link href={href("/kpi/review", { ...keep, submission: i.id })} scroll={false} className="font-medium text-fg hover:text-primary hover:underline">
            {i.tutorName}
          </Link>
          <span className="truncate text-2xs text-muted">{i.facultyName ?? "—"}</span>
        </div>
      ),
    },
    {
      id: "crit",
      header: "Mezon",
      minWidth: 220,
      cell: (i) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate">
            <span className="font-mono text-xs">{i.criterionCode}</span> {i.criterionName}
          </span>
          <span className="flex items-center gap-1.5 text-2xs text-muted">
            {i.type === "dispute" ? (
              <Badge tone="warning" size="sm" title="Tyutor e'tirozi (nizom §14): qanoatlantirish — yangi ball + izoh, rad — izoh">
                E&apos;tiroz
              </Badge>
            ) : null}
            {i.part === "B" ? "B-blok" : "A-blok"} · {i.blockCode}
          </span>
        </span>
      ),
    },
    { id: "offer", header: "Taklif", align: "end", cell: (i) => (i.quantity !== null ? <span className="te-num">{i.quantity} ta</span> : i.claimedValue !== null ? <span className="te-num">{i.claimedValue}</span> : <span className="text-subtle">—</span>) },
    // D-129: dalil sanog'i yozuvlar bo'yicha (yozuv · fayl).
    { id: "files", header: "Yozuv / fayl", align: "end", cell: (i) => <span className="te-num whitespace-nowrap" title={entriesSummary(i.entryCount, i.fileCount)}>{i.entryCount ? `${i.entryCount} / ${i.fileCount}` : `— / ${i.fileCount}`}</span> },
    { id: "att", header: "Urinish", align: "end", cell: (i) => <span className="te-num">{i.attempt}</span> },
    { id: "sub", header: "Yuborilgan", cell: (i) => <span className="te-num text-xs">{formatDateTime(i.submittedAt)}</span> },
    { id: "st", header: "Holat", cell: (i) => <Badge tone={SUB_STATUS_TONE[i.status] ?? "neutral"} size="sm" dot>{i.statusLabel}</Badge> },
    { id: "rev", header: "Baholovchi", cell: (i) => (i.reviewerName ? <span className="text-xs">{i.mine ? "Men" : i.reviewerName}</span> : <span className="text-subtle">—</span>) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Tasdiqlash navbati"
        description="Dalilni oling, ko'rib chiqing va ball qo'ying yoki izoh bilan qaytaring. Muddat — topshirilgandan keyin 3 ish kuni (18:00)."
        meta={
          <span className="flex flex-wrap items-center gap-3">
            <PeriodMeta periods={data.periods} period={period} basePath="/kpi/review" />
            <AutoRefresh paused={!!subId} />
          </span>
        }
        actions={
          hasPermission(ctx, "kpi.flags.propose") || hasPermission(ctx, "kpi.flags.confirm") ? (
            <Link href={href("/kpi/review/flags", { periodId: period.id })} className="text-sm font-medium text-link hover:underline">
              Modifikator flaglari →
            </Link>
          ) : undefined
        }
        tabs={
          <LinkTabs
            aria-label="Navbat bo'limlari"
            value={tab}
            items={[
              { id: "queue", label: "Navbat", href: href("/kpi/review", { periodId: period.id }), count: counts.queue },
              { id: "done", label: "Yakunlangan", href: href("/kpi/review", { periodId: period.id, tab: "done" }), count: counts.done },
            ]}
          />
        }
      />
      {data.deanPrecheck ? <Alert tone="info">Dekan oldindan tekshiruvi yoqilgan: siz fakultetingiz dalillariga izoh qoldirasiz yoki qaytarasiz, ball qo&apos;ymaysiz.</Alert> : null}
      {closed ? <Alert tone="neutral">Davr yopilgan — navbat faqat o&apos;qish rejimida.</Alert> : null}

      {tab === "queue" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Muddati o'tgan" value={String(counts.overdue)} icon="alert" tone="danger" href={href("/kpi/review", { ...keep, sla: "overdue" })} />
          <StatCard label="Bugun/ertaga tugaydi" value={String(counts.today)} icon="calendar" tone="warning" href={href("/kpi/review", { ...keep, sla: "today" })} />
          <StatCard label="Normal" value={String(counts.normal)} icon="clipboardCheck" tone="neutral" href={href("/kpi/review", { ...keep, sla: "normal" })} />
          <StatCard label="Menda (olingan)" value={String(counts.mine)} icon="userCheck" tone="violet" />
        </div>
      ) : null}

      <form method="get" role="search" aria-label="Navbatni filtrlash" className="flex flex-wrap items-end gap-3 rounded-card border border-line bg-surface p-4">
        <input type="hidden" name="periodId" value={period.id} />
        {tab === "done" ? <input type="hidden" name="tab" value="done" /> : null}
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs text-muted">
          Qidiruv (tyutor F.I.O., mezon)
          <input name="q" defaultValue={q ?? ""} className={cn(controlClasses, "h-9 px-2.5 text-sm text-fg")} />
        </label>
        {tab === "queue" ? (
          <>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Ko&apos;rinish
              <select name="mine" defaultValue={mine ? "1" : "0"} className={cn(controlClasses, "h-9 px-2.5 text-sm text-fg")}>
                <option value="1">Menga tegishli va bo&apos;sh</option>
                <option value="0">Hammasi (olinganlar ham)</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              SLA
              <select name="sla" defaultValue={sla ?? ""} className={cn(controlClasses, "h-9 px-2.5 text-sm text-fg")}>
                <option value="">Hammasi</option>
                <option value="overdue">Muddati o&apos;tgan</option>
                <option value="today">Bugun/ertaga</option>
                <option value="normal">Normal</option>
              </select>
            </label>
          </>
        ) : null}
        <button type="submit" className={cn(controlClasses, "h-9 px-3 text-sm font-medium text-fg hover:bg-hover")}>
          Qo&apos;llash
        </button>
        {q || sla || !mine ? (
          <Link href={href("/kpi/review", { periodId: period.id, tab: tab === "done" ? "done" : undefined })} className="text-sm text-link hover:underline">
            Tozalash
          </Link>
        ) : null}
      </form>

      {items.length === 0 ? (
        counts.all === 0 ? (
          <EmptyState title="Navbat bo'sh" description={period.status === "open" ? "Tyutorlar hali dalil topshirmagan (yoki ular sizning baholash blokingizga tegishli emas)." : "Bu davrda baholanadigan dalil yo'q."} />
        ) : tab === "queue" && mine && counts.queue > 0 ? (
          <EmptyState
            variant="no-results"
            title="Sizga tegishli dalil yo'q"
            description={`Umumiy navbatda ${counts.queue} ta dalil bor.`}
            action={
              <Link href={href("/kpi/review", { periodId: period.id, mine: "0" })} className="text-sm font-medium text-link hover:underline">
                Hammasini ko&apos;rish
              </Link>
            }
          />
        ) : tab === "queue" && counts.queue === 0 ? (
          <EmptyState title="Navbatda dalil qolmadi" description="Barcha topshirilgan dalillar ko'rib chiqilgan." />
        ) : (
          <EmptyState variant="no-results" title="Filtrlarga mos natija yo'q" retryHref={href("/kpi/review", { periodId: period.id, tab: tab === "done" ? "done" : undefined })} />
        )
      ) : (
        <Card padding="none">
          <Table columns={cols} rows={items} getRowId={(i) => i.id} caption="Dalillar navbati" activeRowId={subId} rowTone={(i) => (i.sla === "overdue" ? "danger" : undefined)} />
        </Card>
      )}

      {subId ? (
        <UrlDrawer
          size="lg"
          title={detail ? `${detail.criterion.code} · ${detail.criterion.name}` : "Topilmadi"}
          description={detail ? `${detail.tutor.fullName}${detail.tutor.facultyName ? ` · ${detail.tutor.facultyName}` : ""}` : undefined}
          closeHref={href("/kpi/review", keep)}
        >
          {detail ? (
            <ReviewForm
              submission={detail.submission}
              criterion={{ code: detail.criterion.code, name: detail.criterion.name, kind: detail.criterion.kind, maxScore: detail.criterion.maxScore, config: detail.criterion.config, description: detail.criterion.description }}
              access={detail.access}
              mine={detail.mine}
              closed={detail.periodStatus === "closed" || detail.periodStatus === "archived"}
              action={reviewTransitionAction}
              norm={detail.norm}
            />
          ) : (
            <EmptyState variant="error" title="Sahifa topilmadi yoki sizda ko'rish huquqi yo'q." />
          )}
        </UrlDrawer>
      ) : null}
    </div>
  );
}
