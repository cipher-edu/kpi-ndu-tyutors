import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, Badge, Button, EmptyState, LinkTabs, PageHeader, StatCard, Table, cn, controlClasses, formatDateTime, formatScore, type Column } from "@/components/ui";
import { UrlDrawer } from "@/components/kpi/pages/UrlDrawer";
import { Flash } from "@/components/kpi-admin/Flash";
import { requirePageUser } from "@/server/auth";
import { appealQueue, getAppeal, type AppealItemDto } from "@/server/kpi";
import { decideAppealAction } from "./actions";

export const metadata: Metadata = { title: "E'tirozlar (yakuniy natija)" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) || undefined;
const field = cn(controlClasses, "w-full px-2.5 text-sm text-fg");

/**
 * `/kpi/appeals` (D-123) — yakuniy natijadan keyingi e'tirozlar: komissiya raisi ko'rib chiqadi (qanoatlantirish — yangi ball + sabab,
 * rad — sabab), muddat o'tsa ogohlantirish; arxiv. Superadmin — faqat o'qish. Boshqalar — 404.
 */
export default async function KpiAppealsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser(undefined, "/kpi/appeals");
  const sp = await searchParams;
  const tab = one(sp, "tab") === "archive" ? "archive" : "open";
  const q = one(sp, "q") ?? null;
  const data = await appealQueue(ctx, { tab, q });
  if (data.state === "forbidden") notFound();
  const id = one(sp, "id");
  const detail = id ? await getAppeal(ctx, id).catch(() => null) : null;
  const base = `/kpi/appeals${tab === "archive" ? "?tab=archive" : ""}`;
  const withId = (x: string) => `/kpi/appeals?${new URLSearchParams({ ...(tab === "archive" ? { tab } : {}), ...(q ? { q } : {}), id: x })}`;

  const cols: Column<AppealItemDto>[] = [
    {
      id: "t",
      header: "Tyutor",
      sticky: "start",
      minWidth: 200,
      cell: (r) => (
        <Link href={withId(r.id)} scroll={false} className="flex flex-col font-medium text-link hover:underline">
          {r.tutorName}
          <span className="text-2xs font-normal text-muted">{r.facultyName ?? "—"}</span>
        </Link>
      ),
    },
    { id: "p", header: "Davr", cell: (r) => <span className="text-xs">{r.periodName}</span> },
    {
      id: "c",
      header: "Mezon",
      minWidth: 220,
      cell: (r) => (
        <span className="flex flex-col">
          <span><span className="font-mono text-xs">{r.criterionCode}</span> {r.criterionName}</span>
          <span className="text-2xs text-muted">{r.part === "B" ? "Ish beruvchi" : "Nizom"} · maks. {formatScore(r.criterionMax)}</span>
        </span>
      ),
    },
    { id: "o", header: "Ball", align: "end", cell: (r) => <span className="te-num">{r.scoreAtFiling === null ? "—" : formatScore(r.scoreAtFiling)}{r.newScore !== null ? <b> → {formatScore(r.newScore)}</b> : null}</span> },
    { id: "f", header: "Fayl", align: "end", cell: (r) => <span className="te-num text-xs">{r.fileCount}</span> },
    ...(tab === "open"
      ? [
          {
            id: "sla",
            header: "Muddat",
            cell: (r: AppealItemDto) =>
              r.sla ? (
                <Badge size="sm" tone={r.sla.state === "overdue" ? "danger" : r.sla.state === "soon" ? "warning" : "neutral"} dot title={r.dueAt ? formatDateTime(r.dueAt) : undefined}>
                  {r.sla.label}
                </Badge>
              ) : (
                <span className="text-subtle">—</span>
              ),
          } as Column<AppealItemDto>,
        ]
      : [
          { id: "s", header: "Qaror", cell: (r: AppealItemDto) => <Badge size="sm" tone={r.status === "approved" ? "success" : "danger"}>{r.statusLabel}</Badge> } as Column<AppealItemDto>,
          { id: "d", header: "Sana", cell: (r: AppealItemDto) => <span className="text-xs">{formatDateTime(r.decidedAt)}{r.decidedBy ? ` · ${r.decidedBy}` : ""}</span> } as Column<AppealItemDto>,
        ]),
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="E'tirozlar (yakuniy natija)"
        description={`Tyutorlar yakuniy natija e'lon qilingandan ${data.settings.fileDays} kun ichida beradi; komissiya raisi ${data.settings.decideDays} kun ichida ko'rib chiqadi. Qanoatlantirilsa natija avtomatik qayta hisoblanadi va reyting snapshoti yangi versiya bo'ladi.`}
        tabs={
          <LinkTabs
            aria-label="E'tirozlar"
            value={tab}
            items={[
              { id: "open", label: "Ko'rib chiqish", href: "/kpi/appeals", count: data.counts.open || undefined },
              { id: "archive", label: "Arxiv", href: "/kpi/appeals?tab=archive", count: data.counts.archive || undefined },
            ]}
          />
        }
      />
      <Flash sp={sp} />
      {data.access === "read" ? <Alert tone="neutral">Faqat ko&apos;rish: qarorni komissiya raisi qabul qiladi.</Alert> : null}
      {tab === "open" && data.counts.overdue ? (
        <Alert tone="danger" title={`${data.counts.overdue} ta e'tiroz muddati o'tgan`}>Ko&apos;rib chiqish muddati ({data.settings.decideDays} kun) tugagan — imkon qadar tezroq qaror qabul qiling.</Alert>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Ko'rib chiqilmoqda" value={String(data.counts.open)} icon="inbox" tone="info" />
        <StatCard label="Muddati yaqin" value={String(data.counts.soon)} icon="alert" tone={data.counts.soon ? "warning" : "neutral"} />
        <StatCard label="Muddati o'tgan" value={String(data.counts.overdue)} icon="xCircle" tone={data.counts.overdue ? "danger" : "neutral"} />
      </div>
      <form method="get" className="flex flex-wrap items-end gap-2">
        {tab === "archive" ? <input type="hidden" name="tab" value="archive" /> : null}
        <label className="flex min-w-0 flex-col gap-1 text-xs text-muted">
          Qidirish (F.I.O., mezon, davr)
          <input name="q" defaultValue={q ?? ""} className={cn(field, "h-9 w-64 max-w-full")} />
        </label>
        <Button type="submit" size="sm" variant="secondary">Qidirish</Button>
      </form>
      <Table
        caption="E'tirozlar"
        columns={cols}
        rows={data.items}
        getRowId={(r) => r.id}
        rowTone={(r) => (r.sla?.state === "overdue" ? "danger" : r.sla?.state === "soon" ? "warning" : undefined)}
        empty={<EmptyState compact icon="inbox" title={tab === "open" ? "Ko'rib chiqiladigan e'tiroz yo'q" : "Arxiv bo'sh"} />}
      />

      {id ? (
        <UrlDrawer title={detail ? `E'tiroz · ${detail.criterion.code} · ${detail.tutorName}` : "Topilmadi"} closeHref={base} size="lg">
          {!detail ? (
            <EmptyState variant="error" title="E'tiroz topilmadi yoki sizda ko'rish huquqi yo'q." />
          ) : (
            <div className="flex flex-col gap-4" data-testid="appeal-detail">
              <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted">Davr</dt>
                <dd className="m-0">{detail.periodName}</dd>
                <dt className="text-muted">Mezon</dt>
                <dd className="m-0">
                  {detail.criterion.code} {detail.criterion.name} ({detail.criterion.part === "B" ? "Ish beruvchi" : "Nizom"}, maks. {formatScore(detail.criterion.maxScore)})
                </dd>
                <dt className="text-muted">Yakuniy ball</dt>
                <dd className="m-0 te-num">{detail.item?.scoreAtFiling === null || detail.item?.scoreAtFiling === undefined ? "—" : formatScore(detail.item.scoreAtFiling)}</dd>
                <dt className="text-muted">Yuborilgan</dt>
                <dd className="m-0">{formatDateTime(detail.appeal.submittedAt)}</dd>
                <dt className="text-muted">Muddat</dt>
                <dd className="m-0">
                  {formatDateTime(detail.appeal.dueAt)}
                  {detail.item?.sla ? <Badge size="sm" className="ml-2" tone={detail.item.sla.state === "overdue" ? "danger" : detail.item.sla.state === "soon" ? "warning" : "neutral"}>{detail.item.sla.label}</Badge> : null}
                </dd>
              </dl>
              <section aria-label="Sabab">
                <h3 className="m-0 mb-1 text-sm font-semibold text-fg">Tyutor sababi</h3>
                <p className="m-0 whitespace-pre-wrap rounded-md border border-line bg-sunken p-3 text-sm">{detail.appeal.note}</p>
              </section>
              {detail.appeal.items.some((i) => i.kind === "file" && i.fileId) ? (
                <section aria-label="Fayllar">
                  <h3 className="m-0 mb-1 text-sm font-semibold text-fg">Fayllar</h3>
                  <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
                    {detail.appeal.items
                      .filter((i) => i.kind === "file" && i.fileId)
                      .map((f) => (
                        <li key={f.id}>
                          <a href={`/api/v1/files/${f.fileId}`} className="text-link hover:underline">{f.fileName}</a>
                          {f.text ? <span className="text-xs text-muted"> — {f.text}</span> : null}
                        </li>
                      ))}
                  </ul>
                </section>
              ) : null}
              {detail.appeal.reviews.length ? (
                <Alert tone={detail.appeal.status === "approved" ? "success" : "warning"} title={`Qaror · ${detail.appeal.reviews[0].actorName ?? "Rais"} · ${formatDateTime(detail.appeal.reviews[0].decidedAt)}`}>
                  {detail.appeal.status === "approved" && detail.appeal.approvedScore !== null ? `Yangi ball: ${formatScore(detail.appeal.approvedScore)}. ` : ""}
                  {detail.appeal.reviews[0].comment}
                </Alert>
              ) : null}
              {detail.canDecide ? (
                <form action={decideAppealAction} className="flex flex-col gap-3 border-t border-line-subtle pt-3">
                  <input type="hidden" name="id" value={detail.appeal.id} />
                  <input type="hidden" name="version" value={detail.appeal.version} />
                  <input type="hidden" name="back" value={withId(detail.appeal.id)} />
                  <fieldset className="m-0 flex flex-wrap gap-4 border-0 p-0">
                    <legend className="mb-1 text-sm font-semibold text-fg">Qaror</legend>
                    <label className="inline-flex items-center gap-2 text-sm">
                      <input type="radio" name="decision" value="approve" required /> Qanoatlantirish (yangi ball)
                    </label>
                    <label className="inline-flex items-center gap-2 text-sm">
                      <input type="radio" name="decision" value="reject" /> Rad etish
                    </label>
                  </fieldset>
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    Yangi ball (qanoatlantirilsa; 0 … {formatScore(detail.criterion.maxScore)})
                    <input name="score" type="number" min={0} max={detail.criterion.maxScore} step="any" inputMode="decimal" className={cn(field, "h-9 w-40")} />
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    Sabab (majburiy, kamida 10 belgi) — tyutorga yuboriladi
                    <textarea name="comment" required minLength={10} maxLength={4000} rows={4} className={cn(field, "py-2")} />
                  </label>
                  <div>
                    <Button type="submit" variant="primary" iconLeft="check">Qarorni saqlash</Button>
                  </div>
                </form>
              ) : null}
            </div>
          )}
        </UrlDrawer>
      ) : null}
    </div>
  );
}
