import Link from "next/link";
import { Alert, Badge, EmptyState, formatNumber, formatPercent, formatScore, Pagination, StatCard, Table, type Column } from "@/components/ui";
import type { DashboardRatingDto, DashboardRiskDto, DashboardSocialDto, DashboardTutorKpiDto } from "@/server/monitoring";
import { hrefWith, type SearchParams } from "@/components/tutors/list";
import { BarList, ChartPanel, ShareBar } from "./charts";
import { NotSynced, reasonText } from "./NotSynced";

/*
 * Dashboard tablari Reyting / Risk / Ijtimoiy / Tyutor KPI (dashboard-monitoring §3.2–3.5) — B3 servislari ustida,
 * FAQAT real lokal ma'lumot (D-62d). Manba yo'q blok → "Sinxronlanmagan: <sabab>" (soxta raqam yo'q).
 */

// ───────────────────────── Reyting ─────────────────────────

type RatingItem = DashboardRatingDto["items"][number];
const BAND_LABEL: Record<RatingItem["band"], string> = { excellent: "A'lo", good: "Yaxshi", satisfactory: "Qoniqarli", low: "Past (< 3,0)", ungraded: "Hisoblanmagan" };
const BAND_TONE: Record<RatingItem["band"], "success" | "info" | "warning" | "danger" | "neutral"> = { excellent: "success", good: "info", satisfactory: "warning", low: "danger", ungraded: "neutral" };

const RATING_COLUMNS: Column<RatingItem>[] = [
  { id: "rank", header: "O'rin", align: "end", width: 72, cell: (r) => (r.rank == null ? "—" : formatNumber(r.rank)) },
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
  { id: "faculty", header: "Fakultet", minWidth: 200, truncate: true, cell: (r) => r.facultyName ?? "—" },
  { id: "course", header: "Kurs", cell: (r) => <span className="whitespace-nowrap">{r.course ?? "—"}</span> },
  { id: "gpa", header: "GPA", align: "end", cell: (r) => (r.gpa == null ? <span className="text-subtle">hisoblanmagan</span> : formatScore(r.gpa)) },
  { id: "band", header: "Toifa", cell: (r) => <Badge tone={BAND_TONE[r.band]} size="sm">{BAND_LABEL[r.band]}</Badge> },
];

export function RatingTab({ d, sp, path, canSync }: { d: DashboardRatingDto; sp: SearchParams; path: string; canSync: boolean }) {
  const c = d.cards;
  if (!c.graded && !c.total) return <Panel><NotSynced reason="not_synced" canSync={canSync} compact={false} /></Panel>;
  const band = (b: RatingItem["band"]) => hrefWith(path, sp, { band: sp.band === b ? undefined : b, page: undefined });
  const lbl = (n: number) => `${formatScore(n)}+`;
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="O'rtacha GPA" value={formatScore(c.avgGpa)} unit="/ 5" icon="star" tone="violet" split={[{ label: "Baholangan", value: `${formatNumber(c.graded)} / ${formatNumber(c.total)}` }]} />
        <StatCard label={`A'lo (${lbl(d.bands.excellent)})`} value={formatNumber(c.excellent.count)} unit={formatPercent(c.excellent.pct)} icon="trophy" tone="success" href={band("excellent")} />
        <StatCard label={`Yaxshi (${lbl(d.bands.good)})`} value={formatNumber(c.good.count)} unit={formatPercent(c.good.pct)} icon="checkCircle" tone="info" href={band("good")} />
        <StatCard label={`Qoniqarli (${lbl(d.bands.satisfactory)})`} value={formatNumber(c.satisfactory.count)} unit={formatPercent(c.satisfactory.pct)} icon="circleDashed" tone="warning" href={band("satisfactory")} />
        <StatCard label={`Past (< ${formatScore(d.bands.satisfactory)})`} value={formatNumber(c.low.count)} unit={formatPercent(c.low.pct)} icon="alert" tone="danger" href={band("low")} />
        <StatCard label="Hisoblanmagan" value={formatNumber(c.ungraded)} unit="GPA = 0 / yo'q" icon="xCircle" tone="neutral" href={band("ungraded")} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartPanel title="GPA taqsimoti (0,1 qadam)" source={d.source === "student_gpa" ? "HEMIS student-gpa-list" : "HEMIS student-list · avg_gpa"}>
          <BarList data={d.histogram.map((h) => ({ key: String(h.from), label: formatScore(h.from), value: h.count }))} />
        </ChartPanel>
        <ChartPanel
          title="Fakultetlar bo'yicha o'rtacha GPA"
          source="HEMIS"
          footer={d.universityAvg != null ? <p className="text-xs text-muted">Universitet o&apos;rtachasi: <span className="font-semibold text-fg">{formatScore(d.universityAvg)}</span></p> : undefined}
        >
          <BarList
            max={5}
            data={d.facultyAvg.map((f) => ({ key: f.facultyId ?? f.name, label: f.name, value: f.avg, href: f.facultyId ? hrefWith(path, {}, { faculty: f.facultyId }) : undefined }))}
          />
        </ChartPanel>
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="rating-list">
        <h2 id="rating-list" className="flex flex-wrap items-center gap-2 text-base font-semibold text-fg">
          Talabalar reytingi <span className="text-sm font-normal text-muted">({formatNumber(d.total)})</span>
          {typeof sp.band === "string" && sp.band in BAND_LABEL ? (
            <Link href={hrefWith(path, sp, { band: undefined, page: undefined })} className="text-xs font-normal text-primary hover:underline">
              {BAND_LABEL[sp.band as RatingItem["band"]]} · filtrni olib tashlash ✕
            </Link>
          ) : null}
        </h2>
        <div className="overflow-x-auto rounded-card border border-line bg-surface">
          <Table caption="Talabalar reytingi" columns={RATING_COLUMNS} rows={d.items} getRowId={(r) => r.id} empty={<EmptyState variant="no-results" compact />} />
        </div>
        {d.total > 0 ? <Pagination page={d.page} size={d.size} total={d.total} /> : null}
        {d.reasons.languageCert ? <p className="text-2xs text-subtle">Til sertifikati filtri — sinxronlanmagan: {reasonText(d.reasons.languageCert)}.</p> : null}
      </section>
    </div>
  );
}

// ───────────────────────── Risk ─────────────────────────

type RiskItem = DashboardRiskDto["items"][number];
const RISK_LABEL: Record<string, string> = { high: "Yuqori", medium: "O'rta", stable: "Barqaror" };
const RISK_COLUMNS: Column<RiskItem>[] = [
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
  { id: "faculty", header: "Fakultet", minWidth: 200, truncate: true, cell: (r) => r.facultyName ?? "—" },
  { id: "tutor", header: "Tyutor", cell: (r) => r.tutorName ?? <span className="text-subtle">Biriktirilmagan</span> },
  { id: "score", header: "Ball", align: "end", cell: (r) => formatNumber(r.score) },
  { id: "level", header: "Daraja", cell: (r) => <Badge tone={r.critical || r.level === "high" ? "danger" : r.level === "medium" ? "warning" : "success"} size="sm">{r.critical ? "Kritik" : (RISK_LABEL[r.level] ?? r.level)}</Badge> },
  { id: "reasons", header: "Sabablar", minWidth: 240, cell: (r) => (r.reasons.length ? r.reasons.join(" · ") : "—") },
];

export function RiskTab({ d, sp, path, canSync }: { d: DashboardRiskDto; sp: SearchParams; path: string; canSync: boolean }) {
  if (!d.cards.value) return <Panel><NotSynced reason={d.cards.reason} title={`Hisoblanmagan: ${reasonText(d.cards.reason)} (risk bahosi)`} canSync={canSync} compact={false} /></Panel>;
  const c = d.cards.value;
  const lvl = (l: string) => hrefWith(path, sp, { level: sp.level === l ? undefined : l, page: undefined });
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Kritik" value={formatNumber(c.critical)} icon="alert" tone="danger" href={lvl("critical")} />
        <StatCard label="Yuqori xavf" value={formatNumber(c.high)} icon="trendUp" tone="danger" href={lvl("high")} />
        <StatCard label="O'rta xavf" value={formatNumber(c.medium)} icon="activity" tone="warning" href={lvl("medium")} />
        <StatCard label="Barqaror" value={formatNumber(c.stable)} icon="checkCircle" tone="success" href={lvl("stable")} />
      </div>
      <div className="overflow-x-auto rounded-card border border-line bg-surface">
        <Table caption="Xavf guruhidagi talabalar" columns={RISK_COLUMNS} rows={d.items} getRowId={(r) => r.id} rowTone={(r) => (r.critical ? "danger" : undefined)} empty={<EmptyState variant="no-results" compact />} />
      </div>
      {d.total > 0 ? <Pagination page={d.page} size={d.size} total={d.total} /> : null}
    </div>
  );
}

// ───────────────────────── Ijtimoiy ─────────────────────────

const PROTECTION_LABEL: Record<string, string> = {
  orphan: "Chin yetim",
  disabled: "Nogironligi bor",
  no_parental_care: "Ota-ona qaramog'idan mahrum",
  military_child: "Harbiy xizmatchi farzandi",
  registry: "Ijtimoiy himoya reyestri",
};

export function SocialTab({ d, canSync }: { d: DashboardSocialDto; canSync: boolean }) {
  if (!d.students) return <Panel><NotSynced reason="not_synced" canSync={canSync} compact={false} /></Panel>;
  return (
    <div className="flex flex-col gap-6">
      {d.protection.value ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {Object.entries(d.protection.value).map(([k, n]) =>
            (d.absent as string[]).includes(k) ? (
              <StatCard key={k} label={PROTECTION_LABEL[k] ?? k} value="—" unit={reasonText("hemis_field_absent")} icon="shield" tone="neutral" />
            ) : (
              <StatCard key={k} label={PROTECTION_LABEL[k] ?? k} value={formatNumber(n)} unit={formatPercent(d.students ? (n / d.students) * 100 : null)} icon="shield" tone="info" />
            ),
          )}
        </div>
      ) : (
        <Panel>
          <NotSynced reason={d.protection.reason} canSync={canSync} />
        </Panel>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartPanel title="Ijtimoiy toifa (HEMIS)" source="HEMIS student-list · socialCategory" footer={<p className="text-xs text-muted">Jami {formatNumber(d.students)} ta talaba</p>}>
          <ShareBar label="Ijtimoiy toifa" data={d.categories} />
        </ChartPanel>
        <ChartPanel
          title="Ijtimoiy faollik (11 yo'nalish, arizalar)"
          source="HEMIS tyutor kabineti (Tutor API)"
          footer={<p className="text-xs text-muted">HEMIS tyutor kabineti ulangan: {formatNumber(d.coverage.tutorApi)} / {formatNumber(d.coverage.totalTutors)} tyutor</p>}
        >
          {d.activity.value ? (
            <p className="te-num text-3xl font-semibold text-fg">
              {formatNumber(d.activity.value.applications)} <span className="text-base font-medium text-muted">ariza</span>
            </p>
          ) : (
            <NotSynced reason={d.activity.reason} canSync={canSync} />
          )}
        </ChartPanel>
      </div>
    </div>
  );
}

// ───────────────────────── Tyutor KPI ─────────────────────────

export function TutorKpiTab({ d, canSync }: { d: DashboardTutorKpiDto | null; canSync: boolean }) {
  if (!d) {
    return (
      <Panel>
        <EmptyState variant="forbidden" />
      </Panel>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Faol tyutorlar" value={formatNumber(d.tutors)} icon="users" href="/tutors" />
        {d.period ? (
          <StatCard
            label={`KPI ishtirokchilari · ${d.period.name}`}
            value={formatNumber(d.participants)}
            unit={`/ ${formatNumber(d.tutors)} faol`}
            icon="userCheck"
            tone="violet"
            href={`/kpi/periods/${d.period.id}`}
          />
        ) : (
          <StatCard label="KPI ishtirokchilari (ochiq davr yo'q — faol tyutorlar)" value={formatNumber(d.participants)} icon="userCheck" tone="violet" />
        )}
      </div>
      {d.results.value ? (
        <Alert tone="info">
          {d.period ? `${d.period.name}: ` : ""}
          {formatNumber(d.results.value.computed)} ta tyutor uchun KPI natijasi hisoblangan —{" "}
          <Link href="/kpi/results" className="font-medium text-primary hover:underline">
            KPI natijalari
          </Link>
          .
        </Alert>
      ) : (
        <Panel>
          <NotSynced reason={d.results.reason} canSync={canSync} compact={false} />
        </Panel>
      )}
    </div>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return <div className="rounded-card border border-line bg-surface">{children}</div>;
}
