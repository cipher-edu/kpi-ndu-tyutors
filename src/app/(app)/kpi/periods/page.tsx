import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, Badge, Button, ButtonLink, EmptyState, PageHeader, Table, type Column } from "@/components/ui";
import { hasPermission, requirePageUser } from "@/server/auth";
import { listPeriodsAdmin, listPublishedVersions, listWeightSets, yearPeriods, type PeriodRow } from "@/server/kpi/manage";
import { Flash } from "@/components/kpi-admin/Flash";
import { Field, Section, fmtDate, fmtDateTime, inputCls } from "@/components/kpi-admin/form";
import { PERIOD_STATUS } from "@/components/kpi-admin/period-status";
import { createPeriodAction } from "./actions";

export const metadata: Metadata = { title: "KPI davrlari" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;

const COLS: Column<PeriodRow>[] = [
  {
    id: "name",
    header: "Nomi",
    minWidth: 220,
    cell: (p) => (
      <div className="flex flex-col">
        <Link href={`/kpi/periods/${p.id}`} className="font-medium text-fg hover:text-primary hover:underline">{p.name}</Link>
        {p.parentName ? <span className="text-2xs text-subtle">{p.parentName}</span> : null}
      </div>
    ),
  },
  { id: "kind", header: "Turi", cell: (p) => (p.kind === "year" ? "Yil" : "Chorak") },
  { id: "dates", header: "Boshlanish – Tugash", cell: (p) => <span className="whitespace-nowrap">{fmtDate(p.startsOn)} – {fmtDate(p.endsOn)}</span> },
  { id: "deadline", header: "Topshirish muddati", cell: (p) => <span className="whitespace-nowrap">{fmtDateTime(p.submitDeadline)}</span> },
  { id: "ab", header: "A / B versiya", minWidth: 200, cell: (p) => (<div className="flex flex-col text-xs"><span>{p.aLabel ?? "—"}</span><span className="text-subtle">{p.bLabel ?? "B yo'q"}</span></div>) },
  { id: "w", header: "Og'irliklar", cell: (p) => (p.weights ? `${p.weights.wA.toFixed(2)} / ${p.weights.wB.toFixed(2)}` : <span className="text-subtle">1.00 / 0.00</span>) },
  { id: "parts", header: "Qatnashuvchilar", align: "end", cell: (p) => (p.status === "draft" ? <span className="text-subtle">ochilganda</span> : p.participants) },
  { id: "rev", header: "Ko'rib chiqilgan dalillar", align: "end", cell: (p) => (p.submissions.total ? `${p.submissions.reviewed}/${p.submissions.total} · ${Math.round((p.submissions.reviewed / p.submissions.total) * 100)}%` : <span className="text-subtle">—</span>) },
  { id: "status", header: "Holat", cell: (p) => <Badge tone={PERIOD_STATUS[p.status].tone}>{PERIOD_STATUS[p.status].label}</Badge> },
];

/** Gantt-chiziq: davrlar o'quv yili bo'ylab, bugun — vertikal chiziq (KP P4). */
function Timeline({ periods }: { periods: PeriodRow[] }) {
  if (!periods.length) return null;
  const min = Math.min(...periods.map((p) => Date.parse(p.startsOn)));
  const max = Math.max(...periods.map((p) => Date.parse(p.endsOn)));
  const span = Math.max(max - min, 86_400_000);
  const pos = (d: number) => `${((d - min) / span) * 100}%`;
  const today = Date.now();
  const rows = [...periods].sort((a, b) => (a.kind === b.kind ? a.startsOn.localeCompare(b.startsOn) : a.kind === "year" ? -1 : 1));
  return (
    <div className="relative flex flex-col gap-1.5 rounded-card border border-line bg-surface p-4" aria-label="Davrlar vaqt chizig'i">
      {rows.map((p) => (
        <div key={p.id} className="relative h-6">
          <div
            className="absolute flex h-6 items-center overflow-hidden rounded px-2 text-2xs font-medium text-fg"
            style={{ left: pos(Date.parse(p.startsOn)), width: `max(${((Date.parse(p.endsOn) - Date.parse(p.startsOn)) / span) * 100}%, 2rem)`, background: `var(--te-${PERIOD_STATUS[p.status].bar})` }}
            title={`${p.name}: ${fmtDate(p.startsOn)}–${fmtDate(p.endsOn)} · ${PERIOD_STATUS[p.status].label}`}
          >
            <span className="truncate">{p.name}</span>
          </div>
        </div>
      ))}
      {today >= min && today <= max ? <div className="pointer-events-none absolute inset-y-2 w-px bg-danger" style={{ left: `calc(1rem + (100% - 2rem) * ${(today - min) / span})` }} title="Bugun" /> : null}
    </div>
  );
}

/** `/kpi/periods` — davrlar ro'yxati va yangi davr (KP P4). */
export default async function KpiPeriodsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser(undefined, "/kpi/periods");
  if (!hasPermission(ctx, "kpi.periods.manage") && !hasPermission(ctx, "kpi.periods.close")) notFound();
  const canManage = hasPermission(ctx, "kpi.periods.manage");
  const sp = await searchParams;
  const [periods, aVersions, bVersions, weights, years] = await Promise.all([listPeriodsAdmin(), listPublishedVersions("A"), listPublishedVersions("B"), listWeightSets(), yearPeriods()]);
  const noModel = aVersions.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Davrlar"
        description="Qaysi davr hozir qaysi bosqichda va yopishga nima to'sqinlik qilyapti."
        actions={canManage && periods.length ? <ButtonLink href="#new" variant="primary" iconLeft="plus">Yangi davr</ButtonLink> : null}
      />
      <Flash sp={sp} />

      {periods.length === 0 ? (
        <EmptyState
          icon="calendar"
          title="Hali KPI davri yaratilmagan"
          description={noModel ? "Avval A-blok modelini yaratib nashr qiling — davr nashr qilingan model versiyasi bilan ochiladi." : "Birinchi davrni yarating — masalan '2026-2027 o'quv yili, 2-chorak'."}
          action={noModel ? <ButtonLink href="/kpi/models" variant="primary">Modellarga o&apos;tish</ButtonLink> : canManage ? <ButtonLink href="#new" variant="primary" iconLeft="plus">Yaratish</ButtonLink> : null}
        />
      ) : (
        <>
          <Timeline periods={periods} />
          <Table caption="KPI davrlari" columns={COLS} rows={periods} getRowId={(p) => p.id} />
        </>
      )}

      {canManage ? (
        <Section title="Yangi davr" description="Sanalar teskari yoki bir xil turdagi davr bilan ustma-ust bo'lmaydi. Ochilgach versiya va og'irliklar o'zgarmaydi." id="new">
          {noModel ? (
            <Alert tone="warning" title="Sozlanmagan: A-blok modeli">Nashr qilingan A-blok versiyasi yo&apos;q. <Link href="/kpi/models" className="underline">Modellar</Link> sahifasida yarating va nashr qiling.</Alert>
          ) : (
            <form action={createPeriodAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Nomi" className="sm:col-span-2">
                <input name="name" required maxLength={120} placeholder="2026-2027 o'quv yili, 2-chorak" className={inputCls} />
              </Field>
              <Field label="Turi">
                <select name="kind" defaultValue="quarter" className={inputCls}>
                  <option value="quarter">Chorak</option>
                  <option value="year">O&apos;quv yili</option>
                </select>
              </Field>
              <Field label="Ota davr (chorak uchun yil)">
                <select name="parentId" defaultValue="" className={inputCls}>
                  <option value="">—</option>
                  {years.map((y) => (
                    <option key={y.id} value={y.id}>{y.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Boshlanish">
                <input name="startsOn" type="date" required className={inputCls} />
              </Field>
              <Field label="Tugash">
                <input name="endsOn" type="date" required className={inputCls} />
              </Field>
              <Field label="Topshirish muddati" hint="kun oxiri 18:00 (Toshkent); ≥ tugash">
                <input name="submitDeadline" type="date" required className={inputCls} />
              </Field>
              <div />
              <Field label="A-blok versiyasi (nashr qilingan)" className="sm:col-span-2">
                <select name="aVersionId" required className={inputCls} defaultValue={aVersions.find((v) => v.modelActive)?.id ?? aVersions[0]?.id}>
                  {aVersions.map((v) => (
                    <option key={v.id} value={v.id}>{v.label}{v.modelActive ? " — faol" : ""}</option>
                  ))}
                </select>
              </Field>
              <Field label="B-blok versiyasi (ixtiyoriy)">
                <select name="bVersionId" defaultValue="" className={inputCls}>
                  <option value="">B-blok yo&apos;q (umumiy = A)</option>
                  {bVersions.map((v) => (
                    <option key={v.id} value={v.id}>{v.label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Og'irliklar (wA/wB)" hint={weights.length ? "B tanlansa majburiy" : "To'plam yo'q — Modellar → Og'irliklar"}>
                <select name="weightSetId" defaultValue="" className={inputCls}>
                  <option value="">—</option>
                  {weights.map((w) => (
                    <option key={w.id} value={w.id}>{w.name} · {w.wA.toFixed(2)}/{w.wB.toFixed(2)} (№ {w.docNumber})</option>
                  ))}
                </select>
              </Field>
              <div className="sm:col-span-2 lg:col-span-4">
                <Button type="submit" variant="primary" iconLeft="plus">Davr yaratish</Button>
              </div>
            </form>
          )}
        </Section>
      ) : null}
    </div>
  );
}
