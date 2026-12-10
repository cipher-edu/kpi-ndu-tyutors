import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Alert, Badge, Button, ButtonLink, EmptyState, LinkTabs, PageHeader, StatCard, StatGrid, Table, cn, type Column } from "@/components/ui";
import { requirePageUser } from "@/server/auth";
import { getSurvey, linkableGroups, listLinks, surveyKey, surveyResults, type LinkRow, type SurveyResultRow } from "@/server/kpi/manage";
import { UUID_RE } from "@/server/kpi/manage/common";
import { appOrigin } from "@/server/security";
import { Flash } from "@/components/kpi-admin/Flash";
import { Back, Field, Section, fmtDate, fmtDateTime, inputCls } from "@/components/kpi-admin/form";
import { ConfirmButton } from "@/components/kpi-admin/ConfirmButton";
import { LinkCreator } from "@/components/kpi-admin/LinkCreator";
import { SURVEY_STATUS } from "@/components/kpi-admin/survey-status";
import { addQuestionAction, createLinksState, deleteQuestionAction, revokeLinkAction, surveyStatusAction, updateQuestionAction } from "../actions";

export const metadata: Metadata = { title: "So'rovnoma" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;

const R_COLS: Column<SurveyResultRow>[] = [
  { id: "n", header: "Tyutor", minWidth: 220, cell: (r) => r.tutorName },
  { id: "f", header: "Fakultet", cell: (r) => r.faculty ?? <span className="text-subtle">—</span> },
  { id: "r", header: "Javoblar", align: "end", cell: (r) => `${r.respondents} / ${r.eligible}` },
  { id: "s", header: "Ulush", align: "end", cell: (r) => (r.share !== null ? `${Math.round(r.share * 100)}%` : "—") },
  { id: "m", header: "O'rtacha (1–5)", align: "end", cell: (r) => (r.mean !== null ? <span className="font-semibold">{r.mean.toFixed(2)}</span> : <span className="text-subtle" title="Anonimlik: javoblar chegaradan kam">kam javob</span>) },
  { id: "ok", header: "Holat", cell: (r) => (r.sufficient ? <Badge tone="success">Yetarli</Badge> : <Badge tone="warning">Yetarli emas — 0 ball</Badge>) },
];

/** `/kpi/surveys/[id]?tab=questions|links|results` — so'rovnoma tafsiloti (KP P13). */
export default async function SurveyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  await requirePageUser("surveys.manage", "/kpi/surveys");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const sp = await searchParams;
  const s = await getSurvey(id);
  if (!s) notFound();
  const tab = sp.tab === "links" || sp.tab === "results" ? sp.tab : "questions";
  const back = `/kpi/surveys/${id}${tab !== "questions" ? `?tab=${tab}` : ""}`;
  const isDraft = s.status === "draft";
  const [links, groups, results] = await Promise.all([
    tab === "links" ? listLinks(id) : Promise.resolve([] as LinkRow[]),
    tab === "links" && s.status === "open" ? linkableGroups() : Promise.resolve([]),
    tab === "results" ? surveyResults(id) : Promise.resolve([] as SurveyResultRow[]),
  ]);
  const origin = appOrigin() ?? "";
  const loopback = !origin || /\/\/(127\.0\.0\.1|localhost|\[::1\])(:|$)/.test(origin);

  const L_COLS: Column<LinkRow>[] = [
    { id: "g", header: "Guruh", cell: (l) => <span className="font-medium text-fg">{l.groupName}</span> },
    { id: "t", header: "Tyutor", cell: (l) => l.tutorName },
    { id: "f", header: "Fakultet", cell: (l) => l.faculty ?? "—" },
    { id: "u", header: "Javoblar", align: "end", cell: (l) => `${l.usedCount} / ${l.maxUses}` },
    { id: "e", header: "Amal qiladi", cell: (l) => (l.expiresAt ? `${fmtDate(l.expiresAt)} gacha` : "So'rovnoma yopilguncha") },
    { id: "c", header: "Yaratilgan", cell: (l) => fmtDateTime(l.createdAt) },
    { id: "s", header: "Holat", cell: (l) => (l.revoked ? <Badge tone="neutral">Bekor qilingan</Badge> : l.usedCount >= l.maxUses ? <Badge tone="info">To&apos;ldi</Badge> : <Badge tone="success">Faol</Badge>) },
    {
      id: "a",
      header: "",
      cell: (l) =>
        l.revoked ? null : (
          <form action={revokeLinkAction}>
            <input type="hidden" name="surveyId" value={id} />
            <input type="hidden" name="linkId" value={l.id} />
            <Back value={back} />
            <ConfirmButton confirm={`${l.groupName} havolasi bekor qilinsinmi?`} size="xs" variant="danger-ghost">Bekor qilish</ConfirmButton>
          </form>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={s.title}
        description={`${s.periodName ?? "Davrsiz"} · ${fmtDate(s.opensAt)} – ${fmtDate(s.closesAt)} · chegara ≥ ${s.minResponses} javob va ≥ ${Math.round(s.minShare * 100)}%`}
        meta={<Badge tone={SURVEY_STATUS[s.status].tone}>{SURVEY_STATUS[s.status].t}</Badge>}
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/kpi/surveys" variant="ghost" iconLeft="chevronLeft">So&apos;rovnomalar</ButtonLink>
            {s.status !== "open" ? (
              <form action={surveyStatusAction}>
                <input type="hidden" name="surveyId" value={id} />
                <input type="hidden" name="to" value="open" />
                <Back value={back} />
                <ConfirmButton confirm={isDraft ? "So'rovnoma ochilsinmi? Ochilgach savollarni o'zgartirib bo'lmaydi." : "So'rovnoma qayta ochilsinmi?"} variant="primary" disabled={!surveyKey()}>{isDraft ? "Ochish" : "Qayta ochish"}</ConfirmButton>
              </form>
            ) : (
              <form action={surveyStatusAction}>
                <input type="hidden" name="surveyId" value={id} />
                <input type="hidden" name="to" value="closed" />
                <Back value={back} />
                <ConfirmButton confirm="So'rovnoma yopilsinmi? Havolalar ishlamay qoladi." variant="danger">Yopish</ConfirmButton>
              </form>
            )}
          </div>
        }
        tabs={
          <LinkTabs
            aria-label="So'rovnoma bo'limlari"
            value={tab}
            items={[
              { id: "questions", label: "Savollar", href: `/kpi/surveys/${id}`, count: s.questionList.length },
              { id: "links", label: "Havolalar", href: `/kpi/surveys/${id}?tab=links`, count: s.links },
              { id: "results", label: "Natijalar", href: `/kpi/surveys/${id}?tab=results` },
            ]}
          />
        }
      />
      <Flash sp={sp} />
      {!surveyKey() ? <Alert tone="danger" title="Sozlanmagan: SURVEY_HMAC_KEY">Anonim havola va ovozlar uchun kalit yo&apos;q — so&apos;rovnomani ochib bo&apos;lmaydi.</Alert> : null}

      <StatGrid>
        <StatCard label="Guruhlar (havola)" value={String(s.groups)} icon="users" />
        <StatCard label="Javoblar" value={String(s.respondents)} icon="listChecks" />
        <StatCard label="Qamrov" value={s.maxUses ? `${Math.round((s.respondents / s.maxUses) * 100)}%` : "—"} icon="barChart" />
      </StatGrid>

      {tab === "questions" ? (
        <Section title="Savollar (1–5 shkala)" description={isDraft ? "Qoralamada tahrirlanadi. Ochilgandan keyin savollar o'zgarmaydi." : "So'rovnoma ochilgan — savollar o'zgarmaydi."} id="q">
          <ol className="flex flex-col gap-2">
            {s.questionList.map((q, i) => (
              <li key={q.id} className="rounded-md border border-line-subtle p-3">
                {isDraft ? (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <form action={updateQuestionAction} className="flex flex-1 items-end gap-2">
                      <input type="hidden" name="surveyId" value={id} />
                      <input type="hidden" name="questionId" value={q.id} />
                      <Back value={back} />
                      <Field label={`${i + 1}. (${q.code})`} className="flex-1">
                        <input name="text" defaultValue={q.text} required maxLength={300} className={inputCls} />
                      </Field>
                      <Button type="submit" size="sm" variant="secondary">Saqlash</Button>
                    </form>
                    <form action={deleteQuestionAction}>
                      <input type="hidden" name="surveyId" value={id} />
                      <input type="hidden" name="questionId" value={q.id} />
                      <Back value={back} />
                      <ConfirmButton confirm="Savol o'chirilsinmi?" size="sm" variant="danger-ghost" iconLeft="trash">O&apos;chirish</ConfirmButton>
                    </form>
                  </div>
                ) : (
                  <p className="text-sm text-fg"><span className="text-subtle">{i + 1}.</span> {q.text}</p>
                )}
              </li>
            ))}
          </ol>
          {!s.questionList.length ? <EmptyState compact icon="listChecks" title="Savol yo'q" description="Ochish uchun kamida bitta savol kerak." /> : null}
          {isDraft ? (
            <form action={addQuestionAction} className="flex items-end gap-2">
              <input type="hidden" name="surveyId" value={id} />
              <Back value={back} />
              <Field label="Yangi savol" className="flex-1">
                <input name="text" required maxLength={300} className={inputCls} />
              </Field>
              <Button type="submit" variant="primary" iconLeft="plus">Qo&apos;shish</Button>
            </form>
          ) : null}
        </Section>
      ) : null}

      {tab === "links" ? (
        <>
          {s.status === "open" ? (
            <Section title="Guruh havolalari" description="Har guruh uchun bitta havola; javoblar soni ≤ guruhdagi faol talabalar. Bir qurilmadan bir ovoz. Tyutor havolani ko'rmaydi — dekanat/kurator tarqatadi." id="mk">
              {groups.length ? <LinkCreator surveyId={id} groups={groups} action={createLinksState} loopback={loopback} /> : <EmptyState compact icon="users" title="Havola uchun guruh yo'q" description="Sinxronlanmagan: bitta faol tyutori va faol talabalari bor guruh topilmadi." action={<ButtonLink href="/settings/sync" size="sm">Sinxron holati</ButtonLink>} />}
            </Section>
          ) : (
            <Alert tone="info">{isDraft ? "Havolalar so'rovnoma ochilgandan keyin yaratiladi." : "So'rovnoma yopilgan — havolalar ishlamaydi."}</Alert>
          )}
          <Table caption="Havolalar" columns={L_COLS} rows={links} getRowId={(l) => l.id} density="compact" empty={<EmptyState compact title="Hali havola yaratilmagan" />} />
        </>
      ) : null}

      {tab === "results" ? (
        <>
          <Alert tone="info">Anonimlik: tyutor bo&apos;yicha javoblar {s.minResponses} tadan kam bo&apos;lsa o&apos;rtacha ko&apos;rsatilmaydi. Mezon bali: yetarli javob (≥ {s.minResponses} va ≥ {Math.round(s.minShare * 100)}%) bo&apos;lmasa 0.</Alert>
          <Table
            caption="Natijalar"
            columns={R_COLS}
            rows={results}
            getRowId={(r) => r.tutorId}
            rowTone={(r) => (r.sufficient ? undefined : "warning")}
            density="compact"
            empty={<EmptyState compact icon="barChart" title="Hali javob yo'q" description="Havolalar tarqatilgach natijalar shu yerda ko'rinadi." />}
          />
          <p className={cn("text-2xs text-subtle")}>Ballot va javob alohida saqlanadi (ballot_id yo&apos;q), vaqt — faqat hafta boshi sanasi.</p>
        </>
      ) : null}
    </div>
  );
}
