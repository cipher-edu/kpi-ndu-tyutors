import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge, Card, EmptyState, formatDate, formatDateTime, formatNumber, formatPercent, formatScore, PageHeader, StatCard, Table, type Column } from "@/components/ui";
import { hasPermission, requirePageUser } from "@/server/auth";
import type { MySummaryDto } from "@/server/org";
import { Meter } from "@/components/dashboard/charts";
import { NotSynced, reasonText } from "@/components/dashboard/NotSynced";
import { DataMeta } from "@/components/dashboard/PageBits";
import { fetchMySummary } from "@/components/tutors/me.server";
import { LoadError } from "@/components/tutors/LoadError";
import { zoneOf, ZONE_DEFAULTS } from "@/components/ui/zone";
import { MeTabs } from "./MeTabs";
import { TutorRiskPanel } from "@/components/students/TutorRiskPanel";

export const metadata: Metadata = { title: "Mening kabinetim" };
export const dynamic = "force-dynamic";

type Group = MySummaryDto["groups"][number];
const SRC: Record<string, string> = { hemis_tutor_api: "HEMIS", hemis_pin: "HEMIS", manual: "Qo'lda" };
const GROUP_COLS: Column<Group>[] = [
  { id: "name", header: "Guruh", cell: (g) => <span className="font-medium text-fg">{g.name}</span> },
  { id: "spec", header: "Mutaxassislik", minWidth: 220, truncate: true, cell: (g) => g.specialtyName ?? "—" },
  { id: "n", header: "Talabalar", align: "end", cell: (g) => formatNumber(g.studentCount) },
  { id: "src", header: "Manba", cell: (g) => <Badge tone={g.source === "manual" ? "neutral" : "success"} size="sm">{SRC[g.source] ?? g.source}</Badge> },
  { id: "from", header: "Biriktirilgan", cell: (g) => formatDate(g.validFrom) },
];

const ns = (r: string) => <span className="text-xs font-normal">{`sinxronlanmagan: ${r}`}</span>;

/** `/me` — tyutor bosh sahifasi (UX §4.8): B3 `getMySummary` (real biriktirish, tashrif, GPA, risk). Tyutor bo'lmagan → o'z bosh sahifasi. */
export default async function MePage() {
  const ctx = await requirePageUser(undefined, "/me");
  if (!ctx.tutorId && hasPermission(ctx, "dashboard.read")) redirect("/dashboard/overview");
  const res = await fetchMySummary(ctx);
  const firstName = ctx.user.name.split(" ").slice(1).join(" ") || ctx.user.name;
  const canSync = hasPermission(ctx, "sync.run");

  if (!res.ok) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Mening kabinetim" tabs={<MeTabs value="home" />} />
        <LoadError error={res.error} retryHref="/me" />
      </div>
    );
  }
  const s = res.data;
  if (!s) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={`Assalomu alaykum, ${firstName}`} meta={<DataMeta asOf={res.asOf} />} tabs={<MeTabs value="home" />} />
        <div className="rounded-card border border-line bg-surface">
          <EmptyState icon="users" title="Tyutor profili topilmadi" description="Akkauntingiz HEMIS'dagi tyutor xodim yozuviga bog'lanmagan. Administratorga murojaat qiling." />
        </div>
      </div>
    );
  }

  const cov = s.visits.coverage.value;
  const covZone = zoneOf(cov?.pct ?? null, ZONE_DEFAULTS.visitCoverage);
  const g = s.gpa.value;
  const rk = s.risk.value;
  const attention = [
    rk?.critical ? { tone: "danger" as const, text: `${formatNumber(rk.critical)} ta talaba kritik holatda`, href: "/me/students" } : null,
    rk?.high ? { tone: "danger" as const, text: `${formatNumber(rk.high)} ta talaba yuqori xavf guruhida`, href: "/me/students" } : null,
    g?.low ? { tone: "warning" as const, text: `${formatNumber(g.low)} ta talabaning GPA 3,0 dan past`, href: "/me/students?sort=gpa_asc" } : null,
    cov?.notVisited ? { tone: "warning" as const, text: `${formatNumber(cov.notVisited)} ta talabaga o'quv yili boshidan tashrif etilmagan`, href: "/visits" } : null,
  ].filter((x) => x != null);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Assalomu alaykum, ${firstName}`}
        description={[s.tutor.facultyName, s.groupCount.value != null ? `${formatNumber(s.groupCount.value)} guruh` : null, s.students.value != null ? `${formatNumber(s.students.value)} talaba` : null].filter(Boolean).join(" · ") || undefined}
        meta={<DataMeta asOf={res.asOf} />}
        tabs={<MeTabs value="home" />}
      />

      {s.students.reason ? (
        <div className="rounded-card border border-line bg-surface">
          <NotSynced
            reason={s.students.reason}
            title="Sinxronlanmagan: sizga hali guruh va talabalar biriktirilmagan"
            canSync={canSync}
            compact={false}
          />
          <p className="px-6 pb-6 text-center text-sm text-muted">HEMIS login/parolingiz bilan ERP&apos;ga kirganingizda guruhlaringiz va talabalaringiz HEMIS&apos;dan avtomatik yuklanadi (D-67).</p>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Talabalarim"
          value={s.students.value == null ? "—" : formatNumber(s.students.value)}
          unit={s.students.reason ? ns(reasonText(s.students.reason)) : `/ me'yor ${s.tutor.normMin}–${s.tutor.normMax}`}
          icon="graduation"
          tone={s.tutor.load === "over" ? "danger" : "primary"}
          href="/me/students"
        />
        <StatCard
          label="O'rtacha GPA"
          value={g ? formatScore(g.avg) : "—"}
          unit={s.gpa.reason ? ns(reasonText(s.gpa.reason)) : "/ 5"}
          icon="star"
          tone="violet"
          split={g ? [{ label: "3,0 dan past", value: formatNumber(g.low) }, { label: "Baholangan", value: formatNumber(g.graded) }] : undefined}
        />
        <StatCard
          label="Xavf guruhida"
          value={rk ? formatNumber(rk.high) : "—"}
          unit={s.risk.reason ? ns(reasonText(s.risk.reason)) : "yuqori"}
          icon="alert"
          tone={rk ? "danger" : "neutral"}
          split={rk ? [{ label: "O'rta", value: formatNumber(rk.medium) }, { label: "Kritik", value: formatNumber(rk.critical) }] : undefined}
        />
        <StatCard label="KPI · joriy davr" value="—" unit={s.kpi.reason ? ns(reasonText(s.kpi.reason)) : undefined} icon="trophy" tone="neutral" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Tashrif qamrovi (o'quv yili boshidan)" headingLevel={2}>
          {cov ? (
            <div className="flex flex-col gap-3">
              <p className="te-num text-2xl font-semibold text-fg">
                {formatNumber(cov.visited)} / {formatNumber(cov.assigned)} <span className="text-base font-medium text-muted">{formatPercent(cov.pct, 0)}</span>
              </p>
              <Meter value={cov.pct} label="Tashrif qamrovi" zone={covZone === "none" ? undefined : covZone} />
              <p className="text-sm text-muted">
                Jami tashriflar: {formatNumber(s.visits.total)} · oxirgi: {s.visits.lastAt ? formatDateTime(s.visits.lastAt) : "—"}
              </p>
              <Link href="/visits" className="text-sm font-medium text-primary hover:underline">
                Tashrif etilmagan: {formatNumber(cov.notVisited)} ▸
              </Link>
            </div>
          ) : (
            <NotSynced reason={s.visits.coverage.reason} canSync={canSync} />
          )}
        </Card>
        <Card title="E'tibor talab qiladi" headingLevel={2} padding="sm">
          {attention.length ? (
            <ul className="flex flex-col divide-y divide-line-subtle">
              {attention.map((a) => (
                <li key={a.text} className="flex items-center gap-3 py-2.5 text-sm">
                  <Badge tone={a.tone} size="sm">!</Badge>
                  <span className="text-fg">{a.text}</span>
                  <Link href={a.href} className="ml-auto font-medium text-primary hover:underline">
                    Ro&apos;yxat
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-2 text-sm text-muted">{s.students.reason ? "Talabalar biriktirilgach signallar shu yerda ko'rinadi." : "Hozircha e'tibor talab qiladigan holat yo'q."}</p>
          )}
        </Card>
      </div>

      {/* D-125: xavfli talabalar va yashash ma'lumoti to'ldirilmaganlar */}
      {ctx.tutorId ? <TutorRiskPanel tutorId={ctx.tutorId} filterByTutor={false} /> : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Guruhlarim" headingLevel={2} className="lg:col-span-2">
          {s.groups.length ? <Table caption="Mening guruhlarim" columns={GROUP_COLS} rows={s.groups} getRowId={(r) => r.id} density="compact" /> : <NotSynced reason="no_tutor_links" canSync={canSync} />}
        </Card>
        <Card title="HEMIS tyutor kabineti" headingLevel={2}>
          <div className="flex flex-col gap-2 text-sm">
            {s.hemis.connected ? (
              <>
                <Badge tone="success" icon="check">Ulangan</Badge>
                {s.hemis.expiresAt ? <p className="text-muted">Token muddati: {formatDateTime(s.hemis.expiresAt)}</p> : null}
              </>
            ) : (
              <>
                <Badge tone="neutral">Ulanmagan</Badge>
                <p className="text-muted">HEMIS login/paroli bilan kirsangiz vazifalar, yashash holati va HEMIS tashriflari ham yuklanadi.</p>
              </>
            )}
            <p className="text-muted">
              Vazifalar: {s.tasks.reason ? `sinxronlanmagan — ${reasonText(s.tasks.reason)}` : "—"}{" "}
              <Link href="/me/tasks" className="font-medium text-primary hover:underline">
                Ko&apos;rish
              </Link>
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}
