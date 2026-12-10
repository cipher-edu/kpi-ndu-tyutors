import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, formatDateTime, formatNumber, formatPercent, formatScore, PageHeader, Pagination, StatCard, Table, type Column } from "@/components/ui";
import { hasPermission, requirePageUser } from "@/server/auth";
import type { RegistryRow } from "@/server/students/registry";
import { Dash, NotSynced } from "@/components/dashboard/NotSynced";
import { DataMeta } from "@/components/dashboard/PageBits";
import type { SearchParams } from "@/components/tutors/list";
import { LoadError } from "@/components/tutors/LoadError";
import { fetchMySummary, fetchMyStudents } from "@/components/tutors/me.server";
import { FilterBar } from "@/components/tutors/UrlControls";
import { MeTabs } from "../MeTabs";

export const metadata: Metadata = { title: "Talabalarim" };
export const dynamic = "force-dynamic";

const som = (n: number) => `${formatNumber(Math.round(n))} so'm`;

const COLUMNS: Column<RegistryRow>[] = [
  {
    id: "name",
    header: "Talaba",
    sticky: "start",
    minWidth: 240,
    cell: (r) => (
      <Link href={`/students/${r.id}`} className="font-medium text-fg hover:text-primary hover:underline">
        {r.fullName}
      </Link>
    ),
  },
  { id: "group", header: "Guruh", cell: (r) => r.groupName ?? "—" },
  { id: "course", header: "Kurs", cell: (r) => <span className="whitespace-nowrap">{r.course ?? "—"}</span> },
  { id: "social", header: "Ijtimoiy toifa", cell: (r) => r.social ?? "—" },
  { id: "gpa", header: "GPA", align: "end", cell: (r) => (r.gpa == null || r.gpa <= 0 ? <span className="text-subtle">hisoblanmagan</span> : <span className={r.gpa < 3 ? "font-semibold text-danger" : ""}>{formatScore(r.gpa)}</span>) },
  { id: "att", header: "Davomat (o'quv yili)", align: "end", cell: (r) => (r.attendancePct == null ? <Dash reason="not_synced" /> : formatPercent(r.attendancePct)) },
  { id: "abs", header: "Qoldirgan (sababli / sababsiz)", align: "end", cell: (r) => (r.absentUnexcused == null ? <Dash reason="not_synced" /> : `${formatNumber(r.absentExcused ?? 0)} / ${formatNumber(r.absentUnexcused)}`) },
  { id: "debt", header: "Qarzdor fan", align: "end", cell: (r) => (r.debtSubjects == null ? <Dash reason="not_synced" /> : formatNumber(r.debtSubjects)) },
  {
    id: "contract",
    header: "Kontrakt qarzi",
    align: "end",
    cell: (r) => (r.contractAmount == null ? <span className="text-subtle">—</span> : (r.contractDebt ?? 0) > 0 ? <span className="font-semibold text-danger">{som(r.contractDebt!)}</span> : <span className="text-success">To&apos;langan</span>),
  },
  { id: "visit", header: "Oxirgi tashrif", cell: (r) => (r.lastVisitAt ? formatDateTime(r.lastVisitAt) : <span className="text-warning-fg">Tashrif yo&apos;q</span>) },
];

/** `/me/students` (UX §4.8): faqat o'z talabalari (biriktirish, scope `self`) — real reyestr (B3 `getStudentRegistry`). */
export default async function MyStudentsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePageUser("students.read", "/me/students");
  const sp = await searchParams;
  const me = await fetchMySummary(ctx);
  const header = (meta?: React.ReactNode) => <PageHeader title="Talabalarim" meta={meta} tabs={<MeTabs value="students" />} />;
  const canSync = hasPermission(ctx, "sync.run");

  if (!me.ok) return <div className="flex flex-col gap-6">{header()}<LoadError error={me.error} retryHref="/me/students" /></div>;
  if (!me.data) {
    return (
      <div className="flex flex-col gap-6">
        {header(<DataMeta asOf={me.asOf} />)}
        <div className="rounded-card border border-line bg-surface">
          <EmptyState icon="users" title="Tyutor profili topilmadi" description="Akkauntingiz HEMIS'dagi tyutor xodim yozuviga bog'lanmagan." />
        </div>
      </div>
    );
  }
  if (me.data.students.reason) {
    return (
      <div className="flex flex-col gap-6">
        {header(<DataMeta asOf={me.asOf} />)}
        <div className="rounded-card border border-line bg-surface">
          <NotSynced reason={me.data.students.reason} title="Sinxronlanmagan: sizga hali talabalar biriktirilmagan" canSync={canSync} compact={false} />
        </div>
      </div>
    );
  }
  const res = await fetchMyStudents(ctx, me.data.tutor.id, sp);
  if (!res.ok) return <div className="flex flex-col gap-6">{header()}<LoadError error={res.error} retryHref="/me/students" /></div>;
  const { rows, summary, page, size } = res.data;

  return (
    <div className="flex flex-col gap-6">
      {header(<DataMeta asOf={res.asOf}>{`${formatNumber(summary.total)} ta talaba`}</DataMeta>)}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Talabalar" value={formatNumber(summary.total)} icon="graduation" />
        <StatCard label="O'rtacha GPA" value={formatScore(summary.avgGpa)} unit="/ 5" icon="star" tone="violet" split={[{ label: "3,0 dan past", value: formatNumber(summary.lowGpa) }, { label: "Hisoblanmagan", value: formatNumber(summary.gpaNone) }]} />
        <StatCard label="O'rtacha davomat" value={summary.attendanceSynced ? formatPercent(summary.avgAttendance) : "—"} unit={summary.attendanceSynced ? "o'quv yili" : "sinxronlanmagan"} icon="calendar" tone="info" />
        <StatCard
          label="Kontrakt qarzdorlari"
          value={summary.contractDebtors == null ? "—" : formatNumber(summary.contractDebtors)}
          unit={summary.contractDebtSum ? som(summary.contractDebtSum) : summary.contractDebtors == null ? "sinxronlanmagan" : undefined}
          icon="alert"
          tone="warning"
        />
      </div>
      <FilterBar
        idBase="my-students"
        search={{ placeholder: "F.I.O. yoki talaba ID" }}
        fields={[
          { key: "group", label: "Guruh", options: me.data.groups.map((g) => ({ value: g.groupId, label: g.name })) },
          {
            key: "sort",
            label: "Saralash",
            options: [
              { value: "gpa_asc", label: "GPA (pastdan)" },
              { value: "att_asc", label: "Davomat (pastdan)" },
              { value: "absent_desc", label: "Sababsiz qoldirish (ko'p)" },
              { value: "debt_desc", label: "Qarzdor fanlar (ko'p)" },
              { value: "contract_debt_desc", label: "Kontrakt qarzi (ko'p)" },
              { value: "group", label: "Guruh" },
            ],
          },
        ]}
      />
      <div className="flex flex-col gap-2">
        <div className="overflow-x-auto rounded-card border border-line bg-surface">
          <Table caption="Mening talabalarim" columns={COLUMNS} rows={rows} getRowId={(r) => r.id} empty={<EmptyState variant="no-results" compact />} />
        </div>
        {summary.total > 0 ? <Pagination page={page} size={size} total={summary.total} /> : null}
      </div>
    </div>
  );
}
