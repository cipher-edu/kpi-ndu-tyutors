import type { Metadata } from "next";
import { Alert, Badge, Button, ButtonLink, EmptyState, PageHeader, StatCard, StatGrid, Table, cn, type Column } from "@/components/ui";
import { hasPermission, requirePageUser } from "@/server/auth";
import { resolveScope } from "@/server/rbac";
import { defaultIncentivePeriodId, loadIncentives, noBonus, periodOptions, type IncentiveRow } from "@/server/kpi/manage";
import { UUID_RE, todayTashkent } from "@/server/kpi/manage/common";
import { Flash } from "@/components/kpi-admin/Flash";
import { Back, Field, Section, fmtDate, inputCls } from "@/components/kpi-admin/form";
import { ConfirmButton } from "@/components/kpi-admin/ConfirmButton";
import { approveAction, fillAction, saveRuleAction, setPercentAction } from "./actions";

export const metadata: Metadata = { title: "Rag'batlantirish" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const pct = (v: number | null) => (v === null ? "—" : `${String(v).replace(".", ",")}%`);

/** `/kpi/incentives?period=<id>` — toifa bo'yicha ustama (501-ilova2 §8): qoida, taklif, buyruq bilan tasdiq (KP P11). */
export default async function IncentivesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser("kpi.incentives.read", "/kpi/incentives");
  const canManage = hasPermission(ctx, "kpi.incentives.manage");
  const sp = await searchParams;
  const [periods, defaultId] = await Promise.all([periodOptions(), defaultIncentivePeriodId()]);
  const periodId = typeof sp.period === "string" && UUID_RE.test(sp.period) && periods.some((p) => p.id === sp.period) ? sp.period : (defaultId ?? periods[0]?.id);
  const view = periodId ? await loadIncentives(periodId) : null;
  const back = periodId ? `/kpi/incentives?period=${periodId}` : "/kpi/incentives";

  const scope = resolveScope(ctx, "kpi.incentives.read");
  const visible = (r: IncentiveRow) =>
    scope.kind === "all" || (scope.kind === "limited" && ((r.facultyId !== null && scope.facultyIds.includes(r.facultyId)) || (scope.self && r.tutorId === ctx.tutorId)));
  const rows = (view?.rows ?? []).filter(visible);
  const closed = view?.period.status === "closed" || view?.period.status === "archived";
  const editable = canManage && closed;
  const proposed = rows.filter((r) => r.incentive?.status === "proposed").length;
  const approved = rows.filter((r) => r.incentive?.status === "approved").length;

  const cols: Column<IncentiveRow>[] = [
    { id: "rank", header: "O'rin", align: "end", width: 64, cell: (r) => (r.rank === null ? "—" : `${r.rank}${r.tied ? "=" : ""}`) },
    { id: "n", header: "Tyutor", minWidth: 220, cell: (r) => <span className="text-fg">{r.fullName}</span> },
    { id: "f", header: "Fakultet", cell: (r) => r.faculty ?? "—" },
    { id: "a", header: "A ball", align: "end", cell: (r) => r.scoreA.toFixed(1) },
    { id: "c", header: "Toifa", cell: (r) => <span className="flex items-center gap-1">{r.categoryName}{r.forced ? <Badge tone="danger" title="Soxta ma'lumot — toifa majburan">majburiy</Badge> : null}</span> },
    { id: "cap", header: "Chegara", align: "end", cell: (r) => (r.capPct === null ? <span className="text-subtle" title="656: ichki qaror">ichki</span> : pct(r.capPct)) },
    {
      id: "p",
      header: "Ustama",
      minWidth: 180,
      cell: (r) => {
        if (noBonus(r.categoryCode, r.capPct)) return <span className="text-subtle">ustama yo&apos;q</span>;
        if (r.incentive?.status === "approved") return <span className="font-semibold text-fg">{pct(r.incentive.percent)}</span>;
        if (!editable) return pct(r.incentive?.percent ?? null);
        return (
          <form action={setPercentAction} className="flex items-center gap-1">
            <input type="hidden" name="periodId" value={periodId} />
            <input type="hidden" name="tutorId" value={r.tutorId} />
            <Back value={back} />
            <input name="percent" type="number" min={0} max={r.capPct ?? 100} step={0.5} defaultValue={r.incentive?.percent ?? ""} aria-label={`${r.fullName} ustama foizi`} className={cn(inputCls, "h-8 w-20")} />
            <Button type="submit" size="xs" variant="ghost">Saqlash</Button>
          </form>
        );
      },
    },
    {
      id: "s",
      header: "Holat",
      cell: (r) =>
        r.incentive?.status === "approved" ? (
          <span className="flex flex-col"><Badge tone="success">Tasdiqlangan</Badge><span className="text-2xs text-subtle">№ {r.incentive.orderNo} · {fmtDate(r.incentive.orderDate)}</span></span>
        ) : r.incentive ? (
          <span className="flex flex-col"><Badge tone="warning">Taklif</Badge><span className="text-2xs text-subtle">{r.incentive.proposedBy ?? ""}</span></span>
        ) : (
          <span className="text-subtle">—</span>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Rag'batlantirish"
        description="Toifa bo'yicha ustama: A'lo ≤ 100%, Yaxshi ≤ 50%, Qoniqarli ≤ 25%, Qoniqarsiz — 0. Ustama faqat A-blok toifasidan; tasdiq — buyruq raqami bilan."
        actions={
          periods.length ? (
            <form className="flex items-end gap-2" action="/kpi/incentives">
              <Field label="Davr">
                <select name="period" defaultValue={periodId} className={inputCls}>
                  {periods.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </Field>
              <Button type="submit" variant="secondary">Ko&apos;rsatish</Button>
            </form>
          ) : null
        }
      />
      <Flash sp={sp} />

      {!periods.length ? (
        <EmptyState icon="gift" title="Hali KPI davri yo'q" description="Ustama yopilgan davr natijalari asosida belgilanadi." action={hasPermission(ctx, "kpi.periods.manage") ? <ButtonLink href="/kpi/periods" variant="primary">Davr yaratish</ButtonLink> : null} />
      ) : !view ? (
        <EmptyState icon="gift" title="Davr topilmadi" />
      ) : view.rows.length === 0 ? (
        <EmptyState icon="gift" title="Natijalar hisoblanmagan" description={`"${view.period.name}" davri uchun KPI natijalari hali yo'q. Natijalar komissiya baholaridan keyin hisoblanadi.`} action={<ButtonLink href="/kpi/results" variant="secondary">Natijalar</ButtonLink>} />
      ) : (
        <>
          {!closed ? <Alert tone="warning" title="Davr hali yopilmagan">Natijalar oraliq — ustama faqat davr yopilgandan keyin belgilanadi va tasdiqlanadi.</Alert> : null}
          <StatGrid>
            {view.scales
              .filter((s) => s.code !== "not_evaluated")
              .map((s) => (
                <StatCard key={s.code} label={s.name} value={String(rows.filter((r) => r.categoryCode === s.code).length)} icon="users" split={[{ label: "chegara", value: s.capPct === null ? "ichki" : pct(s.capPct) }, { label: "qoida", value: pct(view.rules[s.code] ?? null) }]} />
              ))}
          </StatGrid>

          {editable ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <Section title="Toifa qoidalari" description="Toifa bo'yicha standart foiz (≤ chegara, qadam 0.5). 'To'ldirish' mavjud takliflarni o'zgartirmaydi." id="rules">
                <div className="flex flex-col gap-2">
                  {view.scales
                    .filter((s) => !noBonus(s.code, s.capPct))
                    .map((s) => (
                      <form key={s.code} action={saveRuleAction} className="flex items-end gap-2">
                        <input type="hidden" name="periodId" value={periodId} />
                        <input type="hidden" name="categoryCode" value={s.code} />
                        <Back value={back} />
                        <Field label={`${s.name} (≤ ${pct(s.capPct)})`} className="flex-1">
                          <input name="percent" type="number" min={0} max={s.capPct ?? 100} step={0.5} defaultValue={view.rules[s.code] ?? ""} required className={inputCls} />
                        </Field>
                        <Button type="submit" size="sm" variant="secondary">Saqlash</Button>
                      </form>
                    ))}
                  {view.scales.every((s) => noBonus(s.code, s.capPct)) ? <p className="text-xs text-muted">Bu model toifalarida ustama chegarasi belgilanmagan (ichki qaror). Foizni har tyutorga alohida kiriting.</p> : null}
                  <form action={fillAction}>
                    <input type="hidden" name="periodId" value={periodId} />
                    <Back value={back} />
                    <Button type="submit" variant="primary" disabled={!Object.keys(view.rules).length}>Toifa bo&apos;yicha to&apos;ldirish</Button>
                  </form>
                </div>
              </Section>
              <Section title="Tasdiqlash (buyruq)" description="Taklif qilgan shaxs o'zi tasdiqlay olmaydi. Tasdiqlangan ustama o'zgarmaydi." id="approve">
                <p className="text-sm text-fg">Taklif: <b>{proposed}</b> · Tasdiqlangan: <b>{approved}</b></p>
                <form action={approveAction} className="grid gap-3 sm:grid-cols-3 sm:items-end">
                  <input type="hidden" name="periodId" value={periodId} />
                  <Back value={back} />
                  <Field label="Buyruq №">
                    <input name="orderNo" required maxLength={40} className={inputCls} />
                  </Field>
                  <Field label="Buyruq sanasi">
                    <input name="orderDate" type="date" required max={todayTashkent()} className={inputCls} />
                  </Field>
                  <ConfirmButton confirm={`${proposed} ta taklif buyruq bilan tasdiqlansinmi? Keyin o'zgartirib bo'lmaydi.`} variant="primary" disabled={!proposed}>Barchasini tasdiqlash</ConfirmButton>
                </form>
              </Section>
            </div>
          ) : null}

          <Table
            caption="Ustamalar"
            columns={cols}
            rows={rows}
            getRowId={(r) => r.tutorId}
            density="compact"
            empty={<EmptyState compact title="Sizning hududingizda natija yo'q" />}
          />
        </>
      )}
    </div>
  );
}
