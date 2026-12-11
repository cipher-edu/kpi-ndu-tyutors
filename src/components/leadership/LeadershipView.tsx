import Link from "next/link";
import { Alert, ButtonLink, Card, EmptyState, formatNumber, formatPercent, formatScore, PageHeader, StatCard, Table, type Column } from "@/components/ui";
import { DataMeta } from "@/components/dashboard/PageBits";
import { BarList, Meter } from "@/components/dashboard/charts";
import type { FacultyRow, LeadershipDto, TutorRow } from "@/server/leadership/service";
import { LeadershipFilters } from "./Filters";
import { HeatLegend, Heatmap } from "./Heatmap";
import { LineChart } from "./LineChart";

/*
 * `/dashboard/leadership` (D-122) — rektor/rahbariyat va dekan uchun bitta sahifada: fakultetlar reytingi, chorak dinamikasi,
 * tyutorsiz talabalar, eng yaxshi/zaif 10 tyutor, tyutor × ko'rsatkich issiqlik xaritasi. FAQAT real lokal ma'lumot;
 * yo'q manba → aniq sabab (soxta 0 emas).
 */

const dash = <span className="text-subtle">—</span>;
const pctCell = (v: number | null) => (v === null ? dash : formatPercent(v));
const scoreZone = (v: number | null): "good" | "warn" | "bad" | undefined => (v === null ? undefined : v >= 80 ? "good" : v >= 60 ? "warn" : "bad");

function facultyColumns(): Column<FacultyRow>[] {
  return [
    { id: "rank", header: "O'rin", align: "end", width: 64, cell: (r) => (r.rank === null ? dash : <span className="font-semibold">{r.rank}</span>) },
    {
      id: "name",
      header: "Fakultet",
      sticky: "start",
      minWidth: 220,
      cell: (r) =>
        r.id ? (
          <Link href={`/dashboard/leadership?faculty=${r.id}`} className="font-medium text-fg hover:text-primary hover:underline">
            {r.name}
          </Link>
        ) : (
          r.name
        ),
    },
    {
      id: "score",
      header: "Reyting balli",
      minWidth: 140,
      cell: (r) =>
        r.score === null ? (
          dash
        ) : (
          <span className="flex items-center gap-2">
            <span className="te-num w-10 text-right font-semibold">{formatNumber(r.score, { maximumFractionDigits: 1 })}</span>
            <span className="w-16">
              <Meter value={r.score} max={100} zone={scoreZone(r.score)} label={`${r.name}: reyting balli ${r.score}`} />
            </span>
          </span>
        ),
    },
    { id: "kpi", header: "KPI o'rtacha", align: "end", cell: (r) => (r.kpiAvg === null ? dash : <span title={`${r.kpiN} ta tyutor baholangan`}>{formatScore(r.kpiAvg)}</span>) },
    { id: "att", header: "Davomat", align: "end", cell: (r) => pctCell(r.attendancePct) },
    {
      id: "acad",
      header: "Akad. qarzdorlar",
      align: "end",
      cell: (r) => (r.academicDebtors === null ? dash : `${formatNumber(r.academicDebtors)} · ${formatPercent(r.academicDebtPct)}`),
    },
    {
      id: "contract",
      header: "Kontrakt qarzi",
      align: "end",
      minWidth: 150,
      cell: (r) =>
        r.contractDebtors === null ? (
          dash
        ) : (
          <span title={`${formatNumber(r.contractDebtors)} ta qarzdor talaba`}>
            {formatNumber(Math.round((r.contractDebtSum ?? 0) / 1_000_000))} mln so&apos;m
            <span className="block text-2xs text-subtle">{formatNumber(r.contractDebtors)} talaba</span>
          </span>
        ),
    },
    { id: "visit", header: "Tashrif bajarilishi", align: "end", cell: (r) => pctCell(r.visitPct) },
    { id: "students", header: "Talabalar", align: "end", cell: (r) => formatNumber(r.students) },
    { id: "tutors", header: "Tyutorlar", align: "end", cell: (r) => formatNumber(r.tutors) },
    {
      id: "unassigned",
      header: "Tyutorsiz",
      align: "end",
      cell: (r) =>
        r.unassigned > 0 && r.id ? (
          <Link href={`/students/unassigned?faculty=${r.id}`} className="font-medium text-danger hover:underline">
            {formatNumber(r.unassigned)}
          </Link>
        ) : (
          formatNumber(r.unassigned)
        ),
    },
  ];
}

function TutorList({ rows, basis, tone }: { rows: TutorRow[]; basis: "kpi" | "index"; tone: "good" | "bad" }) {
  if (!rows.length) return <p className="text-sm text-muted">Baholangan tyutor yo&apos;q.</p>;
  return (
    <ol className="flex flex-col divide-y divide-line-subtle">
      {rows.map((t, i) => {
        const v = basis === "kpi" ? t.kpi : t.index;
        return (
          <li key={t.id} className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-2 py-2 text-sm">
            <span className={tone === "good" ? "te-num font-semibold text-success" : "te-num font-semibold text-danger"}>{i + 1}</span>
            <span className="min-w-0">
              <Link href={`/tutors/${t.id}`} className="block truncate font-medium text-fg hover:text-primary hover:underline" title={t.name}>
                {t.name}
              </Link>
              <span className="block truncate text-2xs text-subtle" title={t.facultyName ?? undefined}>
                {t.facultyName ?? "Fakultet ko'rsatilmagan"}
                {basis === "kpi" && t.category ? ` · ${t.category}` : ""}
              </span>
            </span>
            <span className="te-num font-semibold text-fg">{formatNumber(v, { maximumFractionDigits: 1 })}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function LeadershipView({ d, asOf }: { d: LeadershipDto; asOf: string | null }) {
  const notes = [d.notes.kpi, d.notes.visits, d.notes.attendance, d.notes.academic, d.notes.contracts].filter((x): x is string => !!x);
  const locked = d.faculties.find((f) => f.id === d.lockedFacultyId);
  const scopeLabel = d.selectedFacultyId ? (d.faculties.find((f) => f.id === d.selectedFacultyId)?.name ?? "Fakultet") : d.access.kind === "faculties" ? "Fakultetlaringiz" : "Universitet";
  const reportQs = new URLSearchParams();
  if (d.quarter) reportQs.set("quarter", d.quarter.id);
  if (d.selectedFacultyId) reportQs.set("faculty", d.selectedFacultyId);
  const hasDynamics = d.dynamics.some((p) => p.kpiAvg !== null || p.visitPct !== null || p.attendancePct !== null);
  const unassigned = d.facultyRows
    .filter((r) => r.unassigned > 0)
    .sort((a, b) => b.unassigned - a.unassigned)
    .map((r) => ({ key: r.id ?? "none", label: r.name, value: r.unassigned, href: r.id ? `/students/unassigned?faculty=${r.id}` : "/students/unassigned", zone: "bad" as const }));
  const basisLabel = d.topBottom.basis === "kpi" ? "KPI ball (chorak)" : "Kompozit indeks (KPI hali hisoblanmagan)";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Rahbariyat paneli"
        description={`${scopeLabel} kesimida: fakultetlar reytingi, chorak dinamikasi, tyutorlar faoliyati va tyutorsiz talabalar — real ma'lumot asosida.`}
        meta={<DataMeta asOf={asOf} />}
        actions={
          <ButtonLink href={`/reports?type=tutor_quarterly&${reportQs}`} variant="secondary" size="sm" iconLeft="fileText">
            Vazirlik hisobotlari
          </ButtonLink>
        }
      />
      <LeadershipFilters
        years={d.years.map((y) => ({ value: y.key, label: y.name }))}
        year={d.year?.key ?? ""}
        quarters={d.quarters.map((q) => ({ value: q.id, label: q.name }))}
        quarter={d.quarter?.id ?? ""}
        faculties={d.faculties.map((f) => ({ value: f.id, label: f.name }))}
        faculty={d.access.kind === "all" ? (d.selectedFacultyId ?? "") : (d.selectedFacultyId ?? "")}
        lockedFaculty={locked?.name ?? null}
      />
      {notes.length ? (
        <Alert tone="info" role="status" title="Ma'lumot holati">
          <ul className="list-disc pl-4">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="Faol talabalar" value={formatNumber(d.totals.students)} icon="graduation" tone="info" />
        <StatCard label="Faol tyutorlar" value={formatNumber(d.totals.tutors)} icon="users" tone="primary" href="/tutors" />
        <StatCard
          label={`KPI o'rtacha${d.quarter ? ` · ${d.quarter.no}-chorak` : ""}`}
          value={d.totals.kpiAvg === null ? "—" : formatScore(d.totals.kpiAvg)}
          unit={d.totals.kpiAvg === null ? "hisoblanmagan" : `${formatNumber(d.totals.kpiEvaluated)} ta baholangan`}
          icon="star"
          tone="violet"
          href="/kpi/results"
        />
        <StatCard label="Tashrif normasi bajarilishi" value={d.totals.visitPct === null ? "—" : formatPercent(d.totals.visitPct)} unit={d.totals.visitPct === null ? "norma yo'q" : undefined} icon="mapPin" tone="success" href="/visits" />
        <StatCard label="Davomat (chorak)" value={d.totals.attendancePct === null ? "—" : formatPercent(d.totals.attendancePct)} icon="calendar" tone="warning" />
        <StatCard label="Tyutorsiz talabalar" value={formatNumber(d.totals.unassigned)} icon="alert" tone="danger" href="/students/unassigned" />
      </div>

      <Card
        title="Fakultetlar reytingi"
        subtitle="Reyting balli — mavjud ko'rsatkichlar o'rtachasi: KPI o'rtacha, davomat %, (100 − akademik qarzdorlar %), tashrif normasi bajarilishi %."
        padding="none"
      >
        {d.facultyRows.length ? (
          <div className="overflow-x-auto">
            <Table caption="Fakultetlar reytingi" columns={facultyColumns()} rows={d.facultyRows} getRowId={(r) => r.id ?? "none"} />
          </div>
        ) : (
          <EmptyState icon="search" title="Talabalar topilmadi" description="HEMIS sinxronini tekshiring yoki filtrni o'zgartiring." />
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Chorak dinamikasi" subtitle="Oxirgi 4 chorak (tanlangan chorak bilan tugaydi), 0–100 shkala" headingLevel={2}>
          {hasDynamics ? (
            <LineChart
              label="Chorak dinamikasi"
              max={100}
              data={d.dynamics.map((p) => ({ key: p.id, label: p.label.replace(/^\d{4}\/\d{4}\s·\s/, ""), values: { kpi: p.kpiAvg, visit: p.visitPct, att: p.attendancePct } }))}
              series={[
                { key: "kpi", label: "KPI o'rtacha ball" },
                { key: "visit", label: "Tashrif bajarilishi", unit: "%" },
                { key: "att", label: "Davomat", unit: "%" },
              ]}
            />
          ) : (
            <p className="text-sm text-muted">Choraklar bo&apos;yicha hisoblangan ko&apos;rsatkich hali yo&apos;q.</p>
          )}
          {d.dynamics.length ? (
            <p className="mt-2 text-2xs text-subtle">
              Choraklar: {d.dynamics.map((p) => p.label + (p.future ? " (boshlanmagan)" : "")).join(" · ")}
            </p>
          ) : null}
        </Card>
        <Card title="Tyutorsiz talabalar (fakultetlar bo'yicha)" subtitle={`Jami ${formatNumber(d.totals.unassigned)} ta faol talaba tyutorga biriktirilmagan`} headingLevel={2}>
          {unassigned.length ? <BarList data={unassigned} /> : <p className="text-sm text-muted">Barcha faol talabalar tyutorga biriktirilgan.</p>}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Eng yaxshi 10 tyutor" subtitle={basisLabel} headingLevel={2}>
          <TutorList rows={d.topBottom.top} basis={d.topBottom.basis} tone="good" />
        </Card>
        <Card title="Eng zaif 10 tyutor" subtitle={basisLabel} headingLevel={2}>
          <TutorList rows={d.topBottom.bottom} basis={d.topBottom.basis} tone="bad" />
        </Card>
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="heat-title">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="heat-title" className="text-base font-semibold text-fg">
              Tyutorlar issiqlik xaritasi
            </h2>
            <p className="text-xs text-muted">
              Ko&apos;rsatkichlar tyutorga biriktirilgan faol talabalar bo&apos;yicha{d.quarter ? `, ${d.quarter.name}` : ""}. Akademik qarzdorlik —{" "}
              {d.closedYear ? `${d.closedYear}-${Number(d.closedYear) + 1} o'quv yili` : "yopilgan yil aniqlanmadi"}.
            </p>
          </div>
          <HeatLegend />
        </div>
        {d.tutorRows.length ? <Heatmap rows={d.tutorRows} /> : <EmptyState icon="users" title="Faol tyutor topilmadi" />}
      </section>
    </div>
  );
}
