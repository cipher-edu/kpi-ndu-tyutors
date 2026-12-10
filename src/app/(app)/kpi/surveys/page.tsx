import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Badge, Button, ButtonLink, EmptyState, PageHeader, Table, type Column } from "@/components/ui";
import { requirePageUser } from "@/server/auth";
import { listSurveys, periodOptions, surveyKey, type SurveyRow } from "@/server/kpi/manage";
import { Flash } from "@/components/kpi-admin/Flash";
import { Field, Section, fmtDate, inputCls } from "@/components/kpi-admin/form";
import { SURVEY_STATUS } from "@/components/kpi-admin/survey-status";
import { createSurveyAction } from "./actions";

export const metadata: Metadata = { title: "So'rovnomalar" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;


const COLS: Column<SurveyRow>[] = [
  { id: "t", header: "Nomi", minWidth: 240, cell: (s) => <Link href={`/kpi/surveys/${s.id}`} className="font-medium text-fg hover:text-primary hover:underline">{s.title}</Link> },
  { id: "p", header: "Davr", cell: (s) => s.periodName ?? <span className="text-subtle">—</span> },
  { id: "s", header: "Holat", cell: (s) => <Badge tone={SURVEY_STATUS[s.status].tone}>{SURVEY_STATUS[s.status].t}</Badge> },
  { id: "d", header: "Ochilish – yopilish", cell: (s) => <span className="whitespace-nowrap">{fmtDate(s.opensAt)} – {fmtDate(s.closesAt)}</span> },
  { id: "q", header: "Savollar", align: "end", cell: (s) => s.questions },
  { id: "g", header: "Guruhlar", align: "end", cell: (s) => s.groups },
  { id: "r", header: "Javoblar", align: "end", cell: (s) => (s.maxUses ? `${s.respondents} / ${s.maxUses} · ${Math.round((s.respondents / s.maxUses) * 100)}%` : s.respondents) },
  { id: "min", header: "Chegara", cell: (s) => `≥ ${s.minResponses} va ≥ ${Math.round(s.minShare * 100)}%` },
];

/** `/kpi/surveys` — talabalar anonim so'rovnomalari (501 VII, 656 1.3; KP P13). */
export default async function SurveysPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePageUser("surveys.manage", "/kpi/surveys");
  const sp = await searchParams;
  const [rows, periods] = await Promise.all([listSurveys(), periodOptions()]);
  const keyOk = !!surveyKey();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="So'rovnomalar"
        description="Talabalar tyutorini anonim baholaydi (odob-axloq, madaniyat, do'stona munosabat, shaxsiy sifatlar). Yetarli javob: ≥ 5 va ≥ 30%."
        actions={rows.length ? <ButtonLink href="#new" variant="primary" iconLeft="plus">Yangi so&apos;rovnoma</ButtonLink> : null}
      />
      <Flash sp={sp} />
      {!keyOk ? <Alert tone="danger" title="Sozlanmagan: SURVEY_HMAC_KEY">Anonim havolalar va ovozlar uchun server muhit o&apos;zgaruvchisi kerak (≥ 32 belgi). Administrator sozlamaguncha so&apos;rovnomani ochib bo&apos;lmaydi.</Alert> : null}
      {rows.length === 0 ? (
        <EmptyState icon="listChecks" title="Hali so'rovnoma yo'q" description="Standart shablondan yarating: 4 ta normativ savol (1–5 shkala), kamida 5 javob va 30% ulush." action={<ButtonLink href="#new" variant="primary" iconLeft="plus">Standart shablondan yaratish</ButtonLink>} />
      ) : (
        <Table caption="So'rovnomalar" columns={COLS} rows={rows} getRowId={(s) => s.id} />
      )}
      <Section title="Yangi so'rovnoma" description="Standart savollar qo'shiladi; qoralamada o'zgartirish mumkin. Tyutor havolani ko'rmaydi va tarqatmaydi (D-64)." id="new">
        <form action={createSurveyAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Nomi" className="sm:col-span-2">
            <input name="title" required maxLength={160} placeholder="Tyutor faoliyati haqida talabalar fikri — 2-chorak" className={inputCls} />
          </Field>
          <Field label="KPI davri" hint="natija shu davr mezoniga (VII / 1.3) tushadi">
            <select name="periodId" defaultValue={periods[0]?.id ?? ""} className={inputCls}>
              <option value="">— davrsiz —</option>
              {periods.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </Field>
          <div />
          <Field label="Ochilish">
            <input name="opensAt" type="date" className={inputCls} />
          </Field>
          <Field label="Yopilish">
            <input name="closesAt" type="date" className={inputCls} />
          </Field>
          <Field label="Kamida javoblar" hint="anonimlik: kam bo'lsa natija ko'rsatilmaydi">
            <input name="minResponses" type="number" min={1} max={1000} step={1} defaultValue={5} className={inputCls} />
          </Field>
          <Field label="Kamida ulush, %">
            <input name="minSharePct" type="number" min={0} max={100} step={1} defaultValue={30} className={inputCls} />
          </Field>
          <div className="sm:col-span-2 lg:col-span-4">
            <Button type="submit" variant="primary" iconLeft="plus">Yaratish</Button>
          </div>
        </form>
      </Section>
    </div>
  );
}
