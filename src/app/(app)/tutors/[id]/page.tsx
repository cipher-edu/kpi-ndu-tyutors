import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { hasPermission, requirePageUser } from "@/server/auth";
import { currentQuarter, tutorNormProgress } from "@/server/visits";
import { NormProgress } from "@/components/visits/NormProgress";
import { TutorVisitsSection } from "@/components/visits/TutorVisitsSection";
import { fetchTutorVisits } from "@/components/visits/tutorVisits.server";
import { loadModalAct, loadVisitModal, visitModalLinks } from "@/components/visits/visitModal.server";
import { VisitModal } from "@/components/visits/VisitModal";
import { assignGroupAction, refreshTutorAction, unassignGroupAction } from "./actions";
import { HemisRefresh } from "@/components/hemis/HemisRefresh";
import { getTutor, type TutorDto } from "@/server/org/tutors";
import { getStudentRegistry, type RegistryRow } from "@/server/students/registry";
import { Alert, Avatar, Badge, cn, LinkTabs, controlClasses, PageHeader, Pagination, StatCard, Table, formatDate, formatNumber, type Column, formatScore, formatPercent } from "@/components/ui";
import { DataMeta } from "@/components/dashboard/PageBits";
import { ParentContacts } from "@/components/parents/ParentContacts";
import { effectiveGpaSql } from "@/server/monitoring";
import { lastSync, PAGE_SOURCES } from "@/components/dashboard/freshness.server";
import { TutorRiskPanel } from "@/components/students/TutorRiskPanel";

export const metadata: Metadata = { title: "Tyutor kartochkasi" };
export const dynamic = "force-dynamic";

type Group = { id: string; source: string; name: string; course: string | null; faculty: string | null; students: number; avgGpa: number | null; lowGpa: number };

/** I-QW03 (B3): yagona GPA manbasi — dashboard, /students, /me, monitoring bilan bir xil. */
const GPA = effectiveGpaSql(sql`s.id`, sql`s.gpa`);

async function tutorGroups(tutorId: string): Promise<Group[]> {
  const r = (await db.execute(sql`select g.id, tg.source, g.name, dep.name->>'uz' as faculty,
      -- I-QW14: HEMIS guruhida kurs (level) bo'lmasa — guruh talabalarining kursi (talabalar jadvali bilan bir xil manba)
      (select c.name->>'uz' from classifiers c where c.classifier = 'h_course'
          and c.code = coalesce(g.level_code, (select s.level_code from students s where s.group_id = g.id and s.hemis_active and s.level_code is not null
                                                group by s.level_code order by count(*) desc limit 1))) as course,
      (select count(*)::int from students s where s.group_id = g.id and s.hemis_active) as students,
      (select round(avg(${GPA})::numeric, 2) from students s where s.group_id = g.id and s.hemis_active) as avg_gpa,
      (select count(*)::int from students s where s.group_id = g.id and s.hemis_active and ${GPA} < 3) as low_gpa
    from tutor_groups tg join groups g on g.id = tg.group_id left join departments dep on dep.id = g.faculty_id
    where tg.tutor_id = ${tutorId} and tg.valid_to is null order by 5 desc, g.name`)) as unknown as { rows?: Record<string, unknown>[] };
  return (r.rows ?? (r as unknown as Record<string, unknown>[])).map((x) => ({
    id: String(x.id),
    source: String(x.source),
    name: String(x.name),
    course: (x.course as string | null) ?? null,
    faculty: (x.faculty as string | null) ?? null,
    students: Number(x.students ?? 0),
    avgGpa: x.avg_gpa == null ? null : Number(x.avg_gpa),
    lowGpa: Number(x.low_gpa ?? 0),
  }));
}

const SRC: Record<string, string> = { hemis_tutor_api: "HEMIS", hemis_pin: "HEMIS", manual: "Qo'lda" };
const groupCols = (tutorId: string, canManage: boolean): Column<Group>[] => [
  { id: "name", header: "Guruh", cell: (g) => <Link className="font-medium hover:text-primary hover:underline" href={`/students?group=${g.id}`}>{g.name}</Link> },
  { id: "course", header: "Kurs", cell: (g) => <span className="whitespace-nowrap">{g.course ?? "—"}</span> },
  { id: "fac", header: "Fakultet", cell: (g) => g.faculty ?? "—" },
  { id: "st", header: "Talabalar", align: "end", cell: (g) => formatNumber(g.students) },
  { id: "gpa", header: "O'rtacha GPA", align: "end", cell: (g) => (g.avgGpa == null ? "—" : formatScore(g.avgGpa)) },
  { id: "low", header: "GPA < 3.0", align: "end", cell: (g) => <span className={g.lowGpa ? "font-semibold text-danger" : ""}>{g.lowGpa}</span> },
  { id: "src", header: "Manba", cell: (g) => <Badge tone={g.source === "manual" ? "neutral" : "success"}>{SRC[g.source] ?? g.source}</Badge> },
  ...(canManage
    ? [
        {
          id: "act",
          header: "",
          cell: (g: Group) => (
            <form action={unassignGroupAction}>
              <input type="hidden" name="tutorId" value={tutorId} />
              <input type="hidden" name="groupId" value={g.id} />
              <button type="submit" className="text-xs text-danger hover:underline">Olib tashlash</button>
            </form>
          ),
        } satisfies Column<Group>,
      ]
    : []),
];

/** Fakultet guruhlari (biriktirish uchun) — boshqa tyutordagi guruh belgisi bilan. */
async function assignableGroups(facultyId: string | null, tutorId: string) {
  const r = (await db.execute(sql`select g.id, g.name,
      (select e.full_name from tutor_groups tg join tutors t on t.id = tg.tutor_id join employees e on e.id = t.employee_id
        where tg.group_id = g.id and tg.valid_to is null and tg.tutor_id <> ${tutorId} limit 1) as other
    from groups g where g.hemis_active ${facultyId ? sql`and g.faculty_id = ${facultyId}` : sql``}
      and not exists (select 1 from tutor_groups tg where tg.group_id = g.id and tg.tutor_id = ${tutorId} and tg.valid_to is null)
    order by g.name limit 500`)) as unknown as { rows?: Record<string, unknown>[] };
  return (r.rows ?? (r as unknown as Record<string, unknown>[])).map((x) => ({ id: String(x.id), name: String(x.name), other: (x.other as string | null) ?? null }));
}
const STUDENT_COLS: Column<RegistryRow>[] = [
  { id: "name", header: "F.I.O.", sticky: "start", minWidth: 220, cell: (r) => <Link className="font-medium hover:text-primary hover:underline" href={`/students/${r.id}`}>{r.fullName}</Link> },
  { id: "group", header: "Guruh", cell: (r) => r.groupName ?? "—" },
  { id: "course", header: "Kurs", cell: (r) => <span className="whitespace-nowrap">{r.course ?? "—"}</span> },
  { id: "gpa", header: "GPA", align: "end", cell: (r) => (r.gpa == null || r.gpa <= 0 ? <span className="text-subtle">hisoblanmagan</span> : <span className={r.gpa < 3 ? "font-semibold text-danger" : ""}>{formatScore(r.gpa)}</span>) },
  { id: "abs", header: "Qoldirgan (sababli / sababsiz)", align: "end", cell: (r) => (r.absentUnexcused == null ? "—" : `${r.absentExcused ?? 0} / ${r.absentUnexcused}`) },
  { id: "debt", header: "Qarzdor fan", align: "end", cell: (r) => (r.debtSubjects == null ? "—" : r.debtSubjects) },
  { id: "pay", header: "To'lov", cell: (r) => r.payment ?? "—" },
  {
    id: "contract",
    header: "Kontrakt (summa / to'langan / qarz)",
    align: "end",
    minWidth: 190,
    cell: (r) =>
      r.contractAmount == null ? (
        /grant/i.test(r.payment ?? "") ? <span className="text-success">Grant</span> : <span className="text-subtle" title="HEMIS contract-list'da shartnoma yozuvi yo'q">shartnoma yo&apos;q</span>
      ) : (
        <div className="flex flex-col items-end whitespace-nowrap">
          <span className={(r.contractDebt ?? 0) > 0 ? "font-semibold text-danger" : "text-success"}>{(r.contractDebt ?? 0) > 0 ? `qarz ${som(r.contractDebt!)}` : "To'langan"}</span>
          <span className="text-2xs text-muted">
            {som(r.contractPaid ?? 0)} / {som(r.contractAmount)}
            {r.contractAmount > 0 ? ` · ${Math.round(((r.contractPaid ?? 0) / r.contractAmount) * 100)}%` : ""}
          </span>
        </div>
      ),
  },
];

const som = (n: number) => `${formatNumber(Math.round(n))} so'm`;

const LOAD: Record<TutorDto["load"], { t: string; tone: "success" | "warning" | "danger" }> = {
  ok: { t: "Me'yorda", tone: "success" },
  under: { t: "Me'yordan kam", tone: "warning" },
  over: { t: "Me'yordan ortiq", tone: "danger" },
};

/** `/tutors/[id]` — tyutor kartochkasi, REAL ma'lumot (D-62). Scope tashqarisi → 404. */
export default async function TutorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const ctx = await requirePageUser("tutors.read", `/tutors/${id}`);
  const t = await getTutor(ctx, id).catch(() => null);
  if (!t) notFound();
  const sp = await searchParams;
  // D-124: "Tashriflari" bo'limi (`?tab=visits`) va tashrif modali (`?visit=<id>`).
  const visitsTab = sp.tab === "visits" && hasPermission(ctx, "visits.read");
  const page = visitsTab ? 1 : Number(sp.page ?? 1) || 1;
  const [groups, reg] = await Promise.all([tutorGroups(t.id), getStudentRegistry(ctx, { tutorId: t.id, page, size: 50, sort: "gpa_asc" }).catch(() => null)]);
  const linked = t.studentCount > 0 || groups.length > 0;
  // D-120: joriy chorak bo'yicha tashrif normasi (talaba kesimida).
  const cq = await currentQuarter().catch(() => null);
  const norm = cq ? await tutorNormProgress(t.id, cq.startsOn, cq.endsOn).catch(() => null) : null;
  const normRemaining = sp.norm === "remaining";
  const liveGroups = groups.filter((g) => g.students > 0);
  const archived = groups.length - liveGroups.length;
  const canManage = hasPermission(ctx, "tutors.manage");
  const options = canManage ? await assignableGroups(t.facultyId, t.id) : [];
  const MSG: Record<string, [string, "success" | "danger"]> = {
    assigned: ["Guruh biriktirildi — guruh talabalari tyutorga bog'landi.", "success"],
    removed: ["Guruh olib tashlandi (tarix saqlanadi).", "success"],
    dup: ["Bu guruh tyutorga allaqachon biriktirilgan.", "danger"],
    assign: ["Biriktirishda xatolik.", "danger"],
    group: ["Guruh tanlanmadi.", "danger"],
  };
  const flash = MSG[sp.ok ?? sp.err ?? ""];
  const syncedAt = await lastSync(PAGE_SOURCES.tutors);
  const path = `/tutors/${t.id}`;
  const tv = hasPermission(ctx, "visits.read") ? await fetchTutorVisits(ctx, t.id, visitsTab ? sp : {}) : null;
  const vm = sp.visit && tv ? await loadVisitModal(ctx, sp.visit, visitsTab ? tv.queue : { tutorId: t.id }) : null;
  // D-127: modal tablari (`?visit=<id>&view=act` — akt ilova ichida).
  const vmLinks = vm ? visitModalLinks(path, sp, vm.nextId, "view") : null;
  const vmAct = vmLinks ? await loadModalAct(ctx, vm, vmLinks.tabs.value) : null;

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Yo'l" className="text-sm text-muted">
        <Link href="/tutors" className="hover:text-fg hover:underline">Tyutorlar</Link> <span aria-hidden>›</span> <span className="text-fg">{t.fullName}</span>
      </nav>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <Avatar name={t.fullName} size="lg" />
            <span>{t.fullName}</span>
          </span>
        }
        description={[t.staffPositionName ?? "Tyutor", t.facultyName].filter(Boolean).join(" · ")}
        meta={<DataMeta asOf={syncedAt}>{`Ishga qabul: ${t.hiredAt ? formatDate(t.hiredAt) : "—"}`}</DataMeta>}
        actions={
          <span className="flex flex-wrap items-start gap-2">
            <Badge tone={t.erpUser ? "success" : "neutral"}>{t.erpUser ? "ERP'ga kirgan" : "Hali kirmagan"}</Badge>
            {t.kpiParticipant ? <Badge tone="violet">KPI ishtirokchisi</Badge> : null}
            <HemisRefresh entity="tutor" id={t.id} allowed={hasPermission(ctx, "sync.run") || canManage} action={refreshTutorAction} />
          </span>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Faol guruhlar" value={formatNumber(liveGroups.length)} icon="layers" split={archived ? [{ label: "Arxiv (talabasiz)", value: formatNumber(archived) }] : undefined} />
        <StatCard label="Talabalar" value={formatNumber(t.studentCount)} unit={`/ me'yor ${t.normMin}–${t.normMax}`} icon="graduation" tone={LOAD[t.load].tone} split={[{ label: "Yuklama", value: linked ? LOAD[t.load].t : "Biriktirilmagan" }]} />
        <StatCard label="O'rtacha GPA" value={reg?.summary.avgGpa == null ? "—" : formatScore(reg.summary.avgGpa)} unit="/ 5" icon="star" tone="violet" split={reg ? [{ label: "GPA < 3.0", value: formatNumber(reg.summary.lowGpa) }] : undefined} />
        <StatCard label="O'rtacha davomat" value={reg?.summary.avgAttendance == null ? "—" : formatPercent(reg.summary.avgAttendance)} unit={reg?.summary.attendanceSynced ? undefined : "sinxronlanmagan"} icon="calendar" tone="warning" />
        <StatCard
          label="Kontrakt qarzi (talabalari)"
          value={reg?.summary.contractDebtSum == null ? "—" : som(reg.summary.contractDebtSum)}
          icon="fileText"
          tone="danger"
          split={reg?.summary.contractDebtors != null ? [{ label: "Qarzdor talabalar", value: formatNumber(reg.summary.contractDebtors) }] : undefined}
        />
      </div>

      {tv ? (
        <LinkTabs
          aria-label="Tyutor bo'limlari"
          value={visitsTab ? "visits" : "overview"}
          items={[
            { id: "overview", label: "Umumiy", href: path },
            { id: "visits", label: tv.pendingAll ? `Tashriflari · ko'rib chiqish kerak ${formatNumber(tv.pendingAll)}` : "Tashriflari", href: `${path}?tab=visits` },
          ]}
        />
      ) : null}

      {vm && vmLinks ? <VisitModal data={vm} closeHref={vmLinks.closeHref} nextHref={vmLinks.nextHref} tabs={vmLinks.tabs} act={vmAct} /> : null}

      {visitsTab && tv ? (
        <TutorVisitsSection data={tv} path={path} sp={sp} />
      ) : (
      <>
      {flash ? <Alert tone={flash[1]}>{flash[0]}</Alert> : null}

      {!linked ? (
        <Alert tone="info">
          Bu tyutorga hali guruh va talabalar biriktirilmagan. Tyutor HEMIS login/paroli bilan ERP&apos;ga kirganda uning guruhlari va talabalari HEMIS&apos;dan avtomatik yuklanadi. Yoki admin quyida guruhni qo&apos;lda biriktirishi mumkin.
        </Alert>
      ) : null}

      {hasPermission(ctx, "students.read") ? (
        // D-126: ota-ona bilan aloqa jurnali — tyutor yozuvlari (joriy chorak; KPI `parents.contacts_count`).
        <section className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5" aria-labelledby="sec-parents">
          <h2 id="sec-parents" className="m-0 text-base font-semibold text-fg">
            Ota-onalar bilan aloqalar{cq ? <span className="ml-2 text-sm font-normal text-muted">{cq.name}</span> : null}
          </h2>
          <ParentContacts tutorId={t.id} from={cq?.startsOn} to={cq?.endsOn} />
        </section>
      ) : null}

      <section className="flex flex-col gap-3" aria-labelledby="sec-g">
        <h2 id="sec-g" className="text-base font-semibold text-fg">
          Guruhlari{archived && liveGroups.length ? <span className="ml-2 text-sm font-normal text-muted">(+{archived} ta arxiv guruh HEMIS&apos;da biriktirilgan, faol talabasi yo&apos;q — ko&apos;rsatilmadi)</span> : null}
        </h2>
        {canManage ? (
          <form action={assignGroupAction} className="flex flex-wrap items-end gap-2 rounded-card border border-line bg-surface p-3">
            <input type="hidden" name="tutorId" value={t.id} />
            <label className="flex min-w-72 flex-1 flex-col gap-1 text-xs text-muted">
              Guruh biriktirish ({t.facultyName ?? "barcha fakultetlar"})
              <select name="groupId" required defaultValue="" className={cn(controlClasses, "h-9 px-2.5 text-sm text-fg")}>
                <option value="" disabled>Guruhni tanlang…</option>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}{o.other ? ` — hozir: ${o.other}` : ""}</option>
                ))}
              </select>
            </label>
            <button type="submit" className="h-9 rounded-control bg-primary px-4 text-sm font-medium text-primary-fg hover:bg-primary-hover">Biriktirish</button>
          </form>
        ) : null}
        {groups.length ? (
          <div className="overflow-x-auto rounded-card border border-line bg-surface">
            <Table caption="Tyutor guruhlari" columns={groupCols(t.id, canManage)} rows={liveGroups.length ? liveGroups : groups} getRowId={(g) => g.id} />
          </div>
        ) : (
          <p className="text-sm text-muted">Guruh biriktirilmagan.</p>
        )}
      </section>

      {/* D-125: xavfli talabalar va yashash ma'lumoti to'ldirilmaganlar */}
      <TutorRiskPanel tutorId={t.id} />

      {norm && cq ? (
        <section className="flex flex-col gap-3" aria-labelledby="sec-norm" id="norma">
          <h2 id="sec-norm" className="text-base font-semibold text-fg">{`Tashrif normasi — ${cq.name}`}</h2>
          <NormProgress data={norm} onlyRemaining={normRemaining} remainingHref={`/tutors/${t.id}?norm=remaining#norma`} allHref={`/tutors/${t.id}#norma`} />
        </section>
      ) : null}

      <section className="flex flex-col gap-3" aria-labelledby="sec-s">
        <h2 id="sec-s" className="text-base font-semibold text-fg">Talabalari {reg ? <span className="text-muted">({formatNumber(reg.summary.total)})</span> : null}</h2>
        {reg && reg.rows.length ? (
          <>
            <div className="overflow-x-auto rounded-card border border-line bg-surface">
              <Table caption="Tyutor talabalari" columns={STUDENT_COLS} rows={reg.rows} getRowId={(r) => r.id} />
            </div>
            <Pagination page={reg.page} size={reg.size} total={reg.summary.total} />
          </>
        ) : (
          <p className="text-sm text-muted">Talaba biriktirilmagan.</p>
        )}
      </section>
      </>
      )}
    </div>
  );
}
