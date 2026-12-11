import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, Badge, Button, ButtonLink, EmptyState, LinkTabs, PageHeader, StatCard, StatGrid, Table, cn, type Column } from "@/components/ui";
import { hasPermission, requirePageUser } from "@/server/auth";
import { allowedActions, closeChecklist, getPeriodRow, listModels, listParticipants, listWeightSets, openChecklist, periodJournal, PERIOD_ACTIONS, type CheckItem, type ParticipantRow, type PeriodEvent } from "@/server/kpi/manage";
import { UUID_RE } from "@/server/kpi/manage/common";
import { Flash } from "@/components/kpi-admin/Flash";
import { Back, Field, Section, fmtDate, fmtDateTime, inputCls } from "@/components/kpi-admin/form";
import { ConfirmButton } from "@/components/kpi-admin/ConfirmButton";
import { PERIOD_STATUS, PERIOD_STEPS } from "@/components/kpi-admin/period-status";
import { deletePeriodAction, setPeriodEmployerAction, transitionPeriodAction } from "../actions";

export const metadata: Metadata = { title: "KPI davri" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;

const CONSEQ: Record<string, string> = {
  open: "Qatnashuvchilar ro'yxati va talabalar soni qotiriladi. Davr ochilgach versiya va og'irliklarni o'zgartirib bo'lmaydi.",
  to_review: "Topshirish yopiladi: faqat qaytarilgan dalillarni tuzatish va ko'rib chiqish mumkin.",
  close: "Natijalar yakuniy bo'ladi va reyting qotiriladi. Bu amalni faqat superadmin bekor qila oladi.",
  archive: "Davr arxivga o'tadi (faqat o'qish).",
  reopen: "Davr 'Ko'rib chiqish' holatiga qaytadi, natijalar yana oraliq bo'ladi. Sabab jurnalga yoziladi.",
};

function Checklist({ items }: { items: CheckItem[] }) {
  return (
    <ul className="flex flex-col gap-1.5 text-sm">
      {items.map((i) => (
        <li key={i.key} className="flex items-start gap-2">
          <span aria-hidden className={cn("mt-0.5 inline-block w-4 text-center font-bold", i.ok ? "text-success-fg" : i.level === "block" ? "text-danger-fg" : "text-warning-fg")}>{i.ok ? "✓" : i.level === "block" ? "✗" : "!"}</span>
          <span className={cn(i.ok ? "text-fg" : i.level === "block" ? "text-danger-fg" : "text-warning-fg")}>
            {i.text}
            <span className="sr-only">{i.ok ? " (bajarilgan)" : i.level === "block" ? " (to'sqinlik qiladi)" : " (ogohlantirish)"}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const P_COLS: Column<ParticipantRow>[] = [
  { id: "name", header: "Tyutor", minWidth: 240, cell: (p) => <Link href={`/tutors/${p.tutorId}`} className="text-fg hover:text-primary hover:underline">{p.fullName}</Link> },
  { id: "fac", header: "Fakultet", minWidth: 200, cell: (p) => p.faculty ?? <span className="text-subtle">—</span> },
  { id: "st", header: "Talabalar (qotirilgan)", align: "end", cell: (p) => <span className={cn(p.studentCount > p.normMax && "font-semibold text-danger-fg")}>{p.studentCount}</span> },
  { id: "cur", header: "Joriy", align: "end", cell: (p) => (p.currentStudents !== p.studentCount ? <span className="text-warning-fg">{p.currentStudents} (Δ {p.currentStudents - p.studentCount > 0 ? "+" : ""}{p.currentStudents - p.studentCount}) ⚠</span> : p.currentStudents) },
  { id: "g", header: "Guruhlar", align: "end", cell: (p) => p.groups },
  { id: "norm", header: "Me'yor", cell: (p) => `${p.normMin}–${p.normMax}` },
  { id: "flag", header: "Yuklama", cell: (p) => (p.studentCount > p.normMax ? <Badge tone="danger">Me&apos;yordan ortiq</Badge> : p.studentCount < p.normMin ? <Badge tone="warning">Me&apos;yordan kam</Badge> : <Badge tone="success">Me&apos;yorda</Badge>) },
  { id: "reason", header: "Izoh", cell: (p) => p.reason ?? <span className="text-subtle">—</span> },
];

const ACTION_LABEL: Record<string, string> = { "kpi.period.create": "Yaratildi", "kpi.period.open": "Ochildi", "kpi.period.to_review": "Ko'rib chiqishga o'tkazildi", "kpi.period.close": "Yopildi", "kpi.period.archive": "Arxivlandi", "kpi.period.reopen": "Qayta ochildi", "kpi.period.delete": "O'chirildi" };
const J_COLS: Column<PeriodEvent>[] = [
  { id: "at", header: "Vaqt", cell: (e) => <span className="whitespace-nowrap">{fmtDateTime(e.at)}</span> },
  { id: "a", header: "Amal", cell: (e) => ACTION_LABEL[e.action] ?? e.action },
  { id: "who", header: "Kim", cell: (e) => e.actor ?? "—" },
  { id: "note", header: "Izoh / sabab", cell: (e) => e.note ?? <span className="text-subtle">—</span> },
];

/** `/kpi/periods/[id]?tab=overview|participants|log` — davr bosqichi, tekshiruvlar, o'tishlar (KP P4). */
export default async function KpiPeriodPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const ctx = await requirePageUser(undefined, "/kpi/periods");
  if (!hasPermission(ctx, "kpi.periods.manage") && !hasPermission(ctx, "kpi.periods.close")) notFound();
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const sp = await searchParams;
  const p = await getPeriodRow(id);
  if (!p) notFound();
  const tab = sp.tab === "participants" || sp.tab === "log" ? sp.tab : "overview";
  const back = `/kpi/periods/${id}${tab !== "overview" ? `?tab=${tab}` : ""}`;
  const actions = allowedActions(ctx, p.status);
  const canEmployer = tab === "overview" && (p.status === "draft" || p.status === "open") && hasPermission(ctx, "kpi.periods.manage");
  const [open, close, parts, journal, models, wsets] = await Promise.all([
    p.status === "draft" ? openChecklist(p) : null,
    p.status === "review" ? closeChecklist(p) : null,
    tab === "participants" ? listParticipants(id, p.status) : Promise.resolve([] as ParticipantRow[]),
    tab === "log" ? periodJournal(id) : Promise.resolve([] as PeriodEvent[]),
    canEmployer ? listModels() : Promise.resolve([]),
    canEmployer ? listWeightSets() : Promise.resolve([]),
  ]);
  const bVersions = models.filter((m) => m.part === "B").flatMap((m) => m.versions.filter((v) => v.status === "published").map((v) => ({ id: v.id, label: `${m.name} · v${v.versionNo} (№ ${v.approvalDocNumber ?? "—"})` })));
  const checklist = open?.items ?? close ?? null;
  const blocked = checklist?.some((i) => i.level === "block" && !i.ok) ?? false;
  const needConfirm = checklist?.some((i) => i.level === "confirm" && !i.ok) ?? false;
  const stepIdx = PERIOD_STEPS.indexOf(p.status);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={p.name}
        description={`${p.kind === "year" ? "O'quv yili" : "Chorak"} · ${fmtDate(p.startsOn)} – ${fmtDate(p.endsOn)} · topshirish muddati ${fmtDateTime(p.submitDeadline)}`}
        meta={<Badge tone={PERIOD_STATUS[p.status].tone}>{PERIOD_STATUS[p.status].label}</Badge>}
        actions={<ButtonLink href="/kpi/periods" variant="ghost" iconLeft="chevronLeft">Davrlar</ButtonLink>}
        tabs={
          <LinkTabs
            aria-label="Davr bo'limlari"
            value={tab}
            items={[
              { id: "overview", label: "Umumiy", href: `/kpi/periods/${id}` },
              { id: "participants", label: "Qatnashuvchilar", href: `/kpi/periods/${id}?tab=participants`, count: p.status === "draft" ? undefined : p.participants },
              { id: "log", label: "Jurnal", href: `/kpi/periods/${id}?tab=log` },
            ]}
          />
        }
      />
      <Flash sp={sp} />

      {tab === "overview" ? (
        <>
          <ol className="flex flex-wrap gap-2" aria-label="Davr bosqichlari">
            {PERIOD_STEPS.map((s, i) => (
              <li key={s} aria-current={s === p.status ? "step" : undefined} className={cn("flex items-center gap-2 rounded-full border px-3 py-1 text-xs", s === p.status ? "border-primary bg-primary-soft font-semibold text-fg" : i < stepIdx ? "border-line text-muted" : "border-line-subtle text-subtle")}>
                <span className="te-num">{i + 1}</span> {PERIOD_STATUS[s].label}
              </li>
            ))}
          </ol>

          <StatGrid>
            <StatCard label="Qatnashuvchilar" value={p.status === "draft" ? "—" : String(p.participants)} icon="users" />
            <StatCard label="Topshirilgan dalillar" value={String(p.submissions.total)} icon="fileText" />
            <StatCard label="Ko'rib chiqilgan" value={p.submissions.total ? `${Math.round((p.submissions.reviewed / p.submissions.total) * 100)}%` : "—"} icon="clipboardCheck" />
            <StatCard label="Nizom modeli" value={<span className="text-base">{p.aLabel ?? "—"}</span>} icon="layers" split={[{ label: "Ish beruvchi", value: p.bLabel ?? "yo'q" }, { label: "Umumiy wA/wB", value: p.weights ? `${p.weights.wA}/${p.weights.wB}` : "—" }]} />
          </StatGrid>

          {canEmployer ? (
            <Section title="Ish beruvchi mezonlari" description="Nizomdan alohida 100 ballik natija. “Umumiy” ball — ixtiyoriy: og'irliklar to'plami (ichki buyruq bilan) tanlansa hisoblanadi." id="employer">
              <form action={setPeriodEmployerAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <input type="hidden" name="periodId" value={p.id} />
                <Back value={back} />
                <Field label="Ish beruvchi modeli versiyasi" hint={bVersions.length ? "faqat nashr qilingan versiyalar" : "nashr qilingan ish beruvchi modeli yo'q (KPI → Modellar)"}>
                  <select name="bVersionId" defaultValue={p.bVersionId ?? ""} className={inputCls}>
                    <option value="">— ishlatilmaydi —</option>
                    {bVersions.map((v) => (
                      <option key={v.id} value={v.id}>{v.label}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Umumiy ball og'irliklari (ixtiyoriy)" hint="bo'sh — Umumiy hisoblanmaydi (natijalar alohida)">
                  <select name="weightSetId" defaultValue={p.weightSetId ?? ""} className={inputCls}>
                    <option value="">— yo&apos;q —</option>
                    {wsets.map((w) => (
                      <option key={w.id} value={w.id}>{`${w.name}: ${w.wA.toFixed(2)} / ${w.wB.toFixed(2)} (№ ${w.docNumber})`}</option>
                    ))}
                  </select>
                </Field>
                <div className="flex items-end">
                  <Button type="submit" variant="secondary">Saqlash</Button>
                </div>
              </form>
            </Section>
          ) : null}

          {p.status === "closed" ? <Alert tone="info">Davr yopilgan ({fmtDateTime(p.closedAt)}). Natijalar yakuniy — o&apos;zgartirish mumkin emas.</Alert> : null}

          {actions.length ? (
            <Section title={checklist ? (p.status === "draft" ? "Ochish tekshiruvi" : "Yopish tekshiruvi") : "Keyingi bosqich"} id="next">
              {checklist ? <Checklist items={checklist} /> : null}
              {open?.overloaded.length ? (
                <details className="rounded-md border border-line-subtle p-3 text-xs">
                  <summary className="cursor-pointer font-medium text-fg">Yuklama me&apos;yordan ortiq tyutorlar ({open.overloaded.length})</summary>
                  <ul className="mt-2 flex flex-col gap-0.5 text-muted">
                    {open.overloaded.map((o) => (
                      <li key={o.tutorId}>{o.fullName}: {o.studentCount} talaba / {o.groups} guruh (me&apos;yor {o.normMin}–{o.normMax})</li>
                    ))}
                  </ul>
                </details>
              ) : null}
              <div className="flex flex-col gap-3">
                {actions.map((a) => (
                  <form key={a} action={transitionPeriodAction} className="flex flex-col gap-2 rounded-md border border-line-subtle p-3">
                    <input type="hidden" name="periodId" value={p.id} />
                    <input type="hidden" name="action" value={a} />
                    <Back value={back} />
                    <p className="text-xs text-muted">{CONSEQ[a]}</p>
                    {needConfirm && (a === "open" || a === "close") ? (
                      <label className="flex items-center gap-2 text-sm text-fg">
                        <input type="checkbox" name="confirm" value="1" required /> {a === "open" ? "Yuklama anomaliyalarini ko'rib chiqdim, ro'yxat to'g'ri" : "Ko'rib chiqilmagan dalillar ball olmasligini tasdiqlayman"}
                      </label>
                    ) : null}
                    {a === "reopen" ? (
                      <Field label="Sabab (majburiy, kamida 20 belgi)">
                        <textarea name="comment" required minLength={20} maxLength={500} rows={2} className={cn(inputCls, "h-auto py-2")} />
                      </Field>
                    ) : null}
                    <div>
                      <ConfirmButton confirm={`${PERIOD_ACTIONS[a].label}? ${CONSEQ[a]}`} variant={a === "close" || a === "reopen" ? "danger" : "primary"} disabled={(a === "open" || a === "close") && blocked}>
                        {PERIOD_ACTIONS[a].label}
                      </ConfirmButton>
                    </div>
                  </form>
                ))}
              </div>
            </Section>
          ) : null}

          {p.status === "draft" && hasPermission(ctx, "kpi.periods.manage") ? (
            <form action={deletePeriodAction}>
              <input type="hidden" name="periodId" value={p.id} />
              <ConfirmButton confirm="Qoralama davr o'chirilsinmi?" variant="danger-ghost" size="sm" iconLeft="trash">Qoralamani o&apos;chirish</ConfirmButton>
            </form>
          ) : null}
        </>
      ) : null}

      {tab === "participants" ? (
        <>
          {p.status === "draft" ? <Alert tone="info">Davr hali ochilmagan — quyida joriy nomzodlar (faol, KPI ishtirokchisi, biriktirilgan talaba/guruhi bor tyutorlar). Ochilganda shu holat qotiriladi.</Alert> : null}
          <Table
            caption="Qatnashuvchilar"
            columns={P_COLS}
            rows={parts}
            getRowId={(r) => r.tutorId}
            density="compact"
            rowTone={(r) => (r.studentCount > r.normMax ? "danger" : undefined)}
            empty={<EmptyState compact icon="users" title="Qatnashuvchi yo'q" description="Sinxronlanmagan: tyutor ↔ guruh bog'lanishi (HEMIS) — Sozlamalar → Sinxron." action={<ButtonLink href="/settings/sync" size="sm">Sinxron holati</ButtonLink>} />}
          />
        </>
      ) : null}

      {tab === "log" ? <Table caption="Davr jurnali" columns={J_COLS} rows={journal} getRowId={(e) => e.at + e.action} density="compact" empty={<EmptyState compact title="Jurnal bo'sh" />} /> : null}
    </div>
  );
}
