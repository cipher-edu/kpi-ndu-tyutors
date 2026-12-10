import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, Badge, Button, ButtonLink, EmptyState, PageHeader, Table, cn, type Column } from "@/components/ui";
import { hasPermission, requirePageUser } from "@/server/auth";
import { isFeatureEnabled } from "@/server/settings";
import { activeTutors, activeUsers, getContest, listContests, memberContestIds, STANDARD_NOMINATIONS, type ContestDetail } from "@/server/kpi/manage";
import { UUID_RE } from "@/server/kpi/manage/common";
import { Flash } from "@/components/kpi-admin/Flash";
import { Back, Field, Section, fmtDate, inputCls } from "@/components/kpi-admin/form";
import { ConfirmButton } from "@/components/kpi-admin/ConfirmButton";
import {
  addCandidateAction,
  addCriterionAction,
  addMemberAction,
  advanceContestAction,
  candidateStatusAction,
  createContestAction,
  removeCriterionAction,
  removeMemberAction,
  saveScoreAction,
} from "./actions";

export const metadata: Metadata = { title: "Tanlov" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
type D = NonNullable<ContestDetail>;
type Cand = D["candidates"][number];
type Res = D["results"]["rows"][number];

const C_STATUS = { draft: { t: "Qoralama", tone: "neutral" }, nomination: { t: "Arizalar", tone: "info" }, judging: { t: "Baholash", tone: "warning" }, finished: { t: "Yakunlangan", tone: "success" } } as const;
const NEXT_LABEL = { draft: "Arizalarni ochish", nomination: "Baholashni boshlash", judging: "Tanlovni yakunlash", finished: null } as const;
const CAND_STATUS: Record<string, { t: string; tone: "neutral" | "info" | "success" | "warning" | "danger" }> = {
  applied: { t: "Ariza", tone: "info" },
  accepted: { t: "Qabul qilingan", tone: "success" },
  rejected: { t: "Rad etilgan", tone: "danger" },
  advanced: { t: "Universitet bosqichi", tone: "warning" },
  winner: { t: "G'olib", tone: "success" },
};

/** `/kpi/contest?id=<id>` — "Eng yaxshi tyutor" tanlovi (501-ilova3; KP P12). Flag `contest.enabled`. */
export default async function ContestPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser(undefined, "/kpi/contest");
  const memberOf = await memberContestIds(ctx.userId);
  const canRead = hasPermission(ctx, "kpi.contest.read");
  if (!canRead && !memberOf.length) notFound();
  const canManage = hasPermission(ctx, "kpi.contest.manage");
  const canApply = hasPermission(ctx, "kpi.contest.apply") && !!ctx.tutorId;
  const sp = await searchParams;

  if (!(await isFeatureEnabled("contest.enabled"))) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Eng yaxshi tyutor tanlovi" />
        <EmptyState
          icon="trophy"
          title="Tanlov bo'limi o'chirilgan"
          description="Sozlanmagan: 'contest.enabled' funksiyasi yoqilmagan. Superadmin Sozlamalar → Funksiyalar bo'limida yoqadi."
          action={hasPermission(ctx, "settings.manage") ? <ButtonLink href="/settings/features" variant="primary">Funksiyalarni sozlash</ButtonLink> : null}
        />
      </div>
    );
  }

  const all = await listContests();
  const list = canRead ? all : all.filter((c) => memberOf.includes(c.id));
  const selId = typeof sp.id === "string" && UUID_RE.test(sp.id) && list.some((c) => c.id === sp.id) ? sp.id : list[0]?.id;
  const d = selId ? await getContest(selId, ctx) : null;
  const back = selId ? `/kpi/contest?id=${selId}` : "/kpi/contest";
  const [users, tutors] = canManage && d ? await Promise.all([activeUsers(), activeTutors()]) : [[], []];
  const nomName = (id: string) => d?.nominations.find((n) => n.id === id)?.name ?? "—";
  const st = d?.contest.status;

  const candCols: Column<Cand>[] = [
    { id: "n", header: "Nomzod", minWidth: 200, cell: (c) => c.fullName },
    { id: "f", header: "Fakultet", cell: (c) => c.faculty ?? "—" },
    { id: "nm", header: "Nominatsiya", cell: (c) => nomName(c.nominationId) },
    { id: "s", header: "Holat", cell: (c) => <Badge tone={CAND_STATUS[c.status]?.tone ?? "neutral"}>{CAND_STATUS[c.status]?.t ?? c.status}</Badge> },
    { id: "note", header: "Izoh", cell: (c) => c.note ?? <span className="text-subtle">—</span> },
    ...(canManage
      ? [
          {
            id: "a",
            header: "",
            cell: (c: Cand) => {
              const acts: [string, string][] = [];
              if (c.status === "applied") acts.push(["accept", "Qabul"], ["reject", "Rad"]);
              if (c.status === "accepted" && st !== "finished") acts.push(["advance", "Universitetga"]);
              if (st === "finished" && (c.status === "accepted" || c.status === "advanced")) acts.push(["winner", "G'olib"]);
              return (
                <div className="flex gap-1">
                  {acts.map(([a, l]) => (
                    <form key={a} action={candidateStatusAction}>
                      <input type="hidden" name="candidateId" value={c.id} />
                      <input type="hidden" name="action" value={a} />
                      <Back value={back} />
                      <Button type="submit" size="xs" variant={a === "reject" ? "danger-ghost" : "ghost"}>{l}</Button>
                    </form>
                  ))}
                </div>
              );
            },
          },
        ]
      : []),
  ];

  const resCols: Column<Res>[] = [
    { id: "r", header: "O'rin", align: "end", width: 64, cell: (r) => r.rank ?? "—" },
    { id: "n", header: "Nomzod", cell: (r) => r.fullName },
    { id: "nm", header: "Nominatsiya", cell: (r) => nomName(r.nominationId) },
    { id: "j", header: "Hakamlar", align: "end", cell: (r) => `${r.juryDone}/${r.juryTotal}` },
    { id: "avg", header: "O'rtacha", align: "end", cell: (r) => (r.avg !== null ? <b>{r.avg.toFixed(2)}</b> : <span className="text-subtle">baholash davom etmoqda</span>) },
    { id: "mm", header: "Min–max", cell: (r) => (r.min !== null ? `${r.min}–${r.max}` : "—") },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Eng yaxshi tyutor tanlovi"
        description="Nominatsiyalar: targ'ibotchi, kitobxon, tashabbuskor. Bosqichlar: fakultet → universitet. Hakam ballari yakunlanguncha boshqalarga ko'rinmaydi."
        meta={d ? <Badge tone={C_STATUS[d.contest.status].tone}>{C_STATUS[d.contest.status].t}</Badge> : null}
        actions={
          list.length > 1 ? (
            <form action="/kpi/contest" className="flex items-end gap-2">
              <select name="id" defaultValue={selId} aria-label="Tanlov" className={inputCls}>
                {list.map((c) => (
                  <option key={c.id} value={c.id}>{c.year} · {c.title}</option>
                ))}
              </select>
              <Button type="submit" variant="secondary">Ochish</Button>
            </form>
          ) : null
        }
      />
      <Flash sp={sp} />

      {!d ? (
        <EmptyState icon="trophy" title="Hali tanlov yaratilmagan" description={canManage ? "Yil va bosqich sanalari bilan tanlov yarating — 3 ta nominatsiya avtomatik qo'shiladi." : "Tanlov e'lon qilinganda shu yerda ko'rinadi."} action={canManage ? <ButtonLink href="#new" variant="primary" iconLeft="plus">Yaratish</ButtonLink> : null} />
      ) : (
        <>
          <dl className="grid gap-3 rounded-card border border-line bg-surface p-4 text-xs sm:grid-cols-4">
            <div><dt className="text-subtle">Tanlov</dt><dd className="text-fg">{d.contest.year} · {d.contest.title}</dd></div>
            <div><dt className="text-subtle">Ariza muddati</dt><dd className="text-fg">{fmtDate(d.contest.applyDeadline)}</dd></div>
            <div><dt className="text-subtle">Fakultet bosqichi</dt><dd className="text-fg">{fmtDate(d.contest.facultyStageFrom)} – {fmtDate(d.contest.facultyStageTo)}</dd></div>
            <div><dt className="text-subtle">Universitet bosqichi</dt><dd className="text-fg">{fmtDate(d.contest.universityStageFrom)} – {fmtDate(d.contest.universityStageTo)}</dd></div>
          </dl>

          {canManage && NEXT_LABEL[d.contest.status] ? (
            <form action={advanceContestAction} className="flex flex-wrap items-center gap-3">
              <input type="hidden" name="contestId" value={d.contest.id} />
              <Back value={back} />
              <ConfirmButton confirm={`${NEXT_LABEL[d.contest.status]}?`} variant="primary">{NEXT_LABEL[d.contest.status]}</ConfirmButton>
              {d.contest.status === "judging" && d.results.pendingScores ? <span className="text-xs text-warning-fg">Yakunlanmagan hakam varaqalari: {d.results.pendingScores}</span> : null}
            </form>
          ) : null}

          <Section title="Nominatsiyalar va baholash varaqasi" description={st === "draft" ? "Har nominatsiya uchun mezonlar va max ball (qoralamada o'zgaradi)." : "Varaqa qotirilgan."} id="nom">
            <div className="grid gap-3 lg:grid-cols-3">
              {d.nominations.map((nm) => (
                <div key={nm.id} className="flex flex-col gap-2 rounded-md border border-line-subtle p-3">
                  <p className="text-sm font-semibold text-fg">{nm.name}</p>
                  {nm.criteria.length ? (
                    <ul className="flex flex-col gap-1 text-xs">
                      {nm.criteria.map((k) => (
                        <li key={k.code} className="flex items-center justify-between gap-2">
                          <span className="text-fg">{k.name} <span className="text-subtle">· max {k.max}</span></span>
                          {canManage && st === "draft" ? (
                            <form action={removeCriterionAction}>
                              <input type="hidden" name="nominationId" value={nm.id} />
                              <input type="hidden" name="code" value={k.code} />
                              <Back value={back} />
                              <Button type="submit" size="xs" variant="danger-ghost" iconLeft="trash" aria-label={`${k.name} o'chirish`} />
                            </form>
                          ) : null}
                        </li>
                      ))}
                      <li className="text-subtle">Jami max: {nm.criteria.reduce((s, k) => s + k.max, 0)}</li>
                    </ul>
                  ) : (
                    <p className="text-xs text-warning-fg">Sozlanmagan: baholash varaqasi bo&apos;sh</p>
                  )}
                  {canManage && st === "draft" ? (
                    <form action={addCriterionAction} className="flex items-end gap-1">
                      <input type="hidden" name="nominationId" value={nm.id} />
                      <Back value={back} />
                      <input name="name" required maxLength={120} placeholder="Mezon nomi" aria-label="Mezon nomi" className={cn(inputCls, "h-8 flex-1")} />
                      <input name="max" type="number" min={1} max={100} step={1} required placeholder="Max" aria-label="Max ball" className={cn(inputCls, "h-8 w-16")} />
                      <Button type="submit" size="xs" variant="secondary" iconLeft="plus" aria-label="Mezon qo'shish" />
                    </form>
                  ) : null}
                </div>
              ))}
            </div>
          </Section>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Tashkiliy guruh va hakamlar" id="members">
              {d.members.length ? (
                <ul className="flex flex-col gap-1 text-sm">
                  {d.members.map((m) => (
                    <li key={m.id} className="flex items-center justify-between gap-2">
                      <span className="text-fg">{m.name} <Badge tone={m.kind === "jury" ? "info" : "neutral"}>{m.kind === "jury" ? "Hakam" : "Tashkiliy"}</Badge></span>
                      {canManage && st !== "finished" ? (
                        <form action={removeMemberAction}>
                          <input type="hidden" name="contestId" value={d.contest.id} />
                          <input type="hidden" name="memberId" value={m.id} />
                          <Back value={back} />
                          <Button type="submit" size="xs" variant="danger-ghost">Olib tashlash</Button>
                        </form>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted">Hali a&apos;zo yo&apos;q. Baholash uchun kamida bitta hakam kerak.</p>
              )}
              {canManage && st !== "finished" ? (
                <form action={addMemberAction} className="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
                  <input type="hidden" name="contestId" value={d.contest.id} />
                  <Back value={back} />
                  <Field label="Foydalanuvchi">
                    <select name="userId" required defaultValue="" className={inputCls}>
                      <option value="" disabled>— tanlang —</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>{u.name}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Turi">
                    <select name="kind" defaultValue="jury" className={inputCls}>
                      <option value="jury">Hakam</option>
                      <option value="organizer">Tashkiliy guruh</option>
                    </select>
                  </Field>
                  <Button type="submit" variant="secondary" iconLeft="plus">Qo&apos;shish</Button>
                </form>
              ) : null}
            </Section>

            {(canManage && (st === "draft" || st === "nomination")) || (canApply && st === "nomination") ? (
              <Section title={canManage ? "Nomzod qo'shish" : "Ariza topshirish"} description={canManage ? "Tashkiliy guruh qo'shgan nomzod darhol qabul qilinadi." : `Muddat: ${fmtDate(d.contest.applyDeadline)}`} id="cand-add">
                <form action={addCandidateAction} className="grid gap-2 sm:grid-cols-2">
                  <input type="hidden" name="contestId" value={d.contest.id} />
                  <Back value={back} />
                  <Field label="Nominatsiya">
                    <select name="nominationId" required className={inputCls}>
                      {d.nominations.map((nm) => (
                        <option key={nm.id} value={nm.id}>{nm.name}</option>
                      ))}
                    </select>
                  </Field>
                  {canManage ? (
                    <Field label="Tyutor">
                      <select name="tutorId" required defaultValue="" className={inputCls}>
                        <option value="" disabled>— tanlang —</option>
                        {tutors.map((t) => (
                          <option key={t.id} value={t.id}>{t.name}{t.faculty ? ` · ${t.faculty}` : ""}</option>
                        ))}
                      </select>
                    </Field>
                  ) : null}
                  <Field label="Izoh (ixtiyoriy)" className="sm:col-span-2">
                    <input name="note" maxLength={300} className={inputCls} />
                  </Field>
                  <div><Button type="submit" variant="primary" iconLeft="plus">{canManage ? "Qo'shish" : "Ariza yuborish"}</Button></div>
                </form>
              </Section>
            ) : null}
          </div>

          <Table caption="Nomzodlar" columns={candCols} rows={canRead ? d.candidates : d.candidates.filter((c) => c.status !== "rejected")} getRowId={(c) => c.id} density="compact" empty={<EmptyState compact icon="users" title="Hali nomzod yo'q" />} />

          {d.isJury && st === "judging" ? (
            <Section title="Mening baholarim (hakam)" description="Yakunlangandan keyin o'zgartirib bo'lmaydi. O'z nomzodligingiz baholanmaydi." id="jury">
              <div className="flex flex-col gap-3">
                {d.candidates
                  .filter((c) => (c.status === "accepted" || c.status === "advanced") && c.tutorUserId !== ctx.userId)
                  .map((c) => {
                    const nm = d.nominations.find((x) => x.id === c.nominationId);
                    const my = d.myScores[c.id];
                    return (
                      <form key={c.id} action={saveScoreAction} className="flex flex-col gap-2 rounded-md border border-line-subtle p-3">
                        <input type="hidden" name="candidateId" value={c.id} />
                        <Back value={back} />
                        <p className="text-sm font-semibold text-fg">{c.fullName} <span className="font-normal text-subtle">· {nm?.name}</span> {my?.finalized ? <Badge tone="success">Yakunlangan · {my.total}</Badge> : null}</p>
                        <div className="grid gap-2 sm:grid-cols-3">
                          {(nm?.criteria ?? []).map((k) => (
                            <Field key={k.code} label={`${k.name} (0–${k.max})`}>
                              <input name={`s_${k.code}`} type="number" min={0} max={k.max} step={0.5} defaultValue={my?.scores[k.code] ?? ""} disabled={my?.finalized} className={inputCls} />
                            </Field>
                          ))}
                        </div>
                        {!my?.finalized ? (
                          <div className="flex gap-2">
                            <Button type="submit" size="sm" variant="secondary">Saqlash</Button>
                            <Button type="submit" size="sm" variant="primary" name="finalize" value="1">Yakunlash</Button>
                          </div>
                        ) : null}
                      </form>
                    );
                  })}
              </div>
            </Section>
          ) : null}

          {canRead && (st === "judging" || st === "finished") ? (
            <Section title="Natijalar" description={`Faqat barcha hakamlar yakunlagan nomzodlar; teng ball — bir xil o'rin. Hakamlar: ${d.results.juryCount}.`} id="results">
              <Table caption="Tanlov natijalari" columns={resCols} rows={d.results.rows} getRowId={(r) => r.candidateId} density="compact" empty={<EmptyState compact title="Hali natija yo'q" />} />
            </Section>
          ) : null}
        </>
      )}

      {canManage ? (
        <Section title="Yangi tanlov" description={`Nominatsiyalar: ${STANDARD_NOMINATIONS.map((x) => x.name).join(", ")}.`} id="new">
          <form action={createContestAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Yil">
              <input name="year" type="number" min={2024} max={2100} required defaultValue={new Date().getFullYear()} className={inputCls} />
            </Field>
            <Field label="Nomi" className="lg:col-span-3">
              <input name="title" required maxLength={160} defaultValue="Eng yaxshi tyutor" className={inputCls} />
            </Field>
            <Field label="Ariza muddati"><input name="applyDeadline" type="date" className={inputCls} /></Field>
            <Field label="Fakultet bosqichi (dan)"><input name="facultyStageFrom" type="date" className={inputCls} /></Field>
            <Field label="Fakultet bosqichi (gacha)"><input name="facultyStageTo" type="date" className={inputCls} /></Field>
            <div />
            <Field label="Universitet bosqichi (dan)"><input name="universityStageFrom" type="date" className={inputCls} /></Field>
            <Field label="Universitet bosqichi (gacha)"><input name="universityStageTo" type="date" className={inputCls} /></Field>
            <div className="sm:col-span-2 lg:col-span-4"><Button type="submit" variant="primary" iconLeft="plus">Tanlov yaratish</Button></div>
          </form>
        </Section>
      ) : null}
      {!canManage && !canApply && !d?.isJury ? <Alert tone="info">Siz tanlov ma&apos;lumotlarini faqat ko&apos;rasiz. <Link href="/kpi/results" className="underline">KPI natijalari</Link></Alert> : null}
    </div>
  );
}
