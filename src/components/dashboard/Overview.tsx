import { formatNumber, formatPercent, formatScore, StatCard, Table, type Column } from "@/components/ui";
import { ZONE_DEFAULTS } from "@/components/ui/zone";
import { BarList, ChartPanel, ShareBar } from "./charts";
import type { OverviewDto } from "./data.server";
import type { ReasonCode } from "@/server/monitoring";
import { NotSynced, reasonText } from "./NotSynced";

/*
 * "Umumiy" tab (dashboard-monitoring §3.1, SOURCE-MAP §4.2) — har raqam lokal bazadagi HEMIS sinxronidan (D-62d).
 * Manbasi yo'q karta/grafik → "Sinxronlanmagan: <sabab>" (soxta 0 emas). Drill-down → `/students?…` (reyestr filtrlari), `/visits`, `/tutors`.
 */

type CourseRow = OverviewDto["courses"][number];
const COURSE_COLUMNS: Column<CourseRow>[] = [
  { id: "course", header: "Kurs", cell: (r) => r.course },
  { id: "grant", header: "Grant", align: "end", cell: (r) => formatNumber(r.grant) },
  { id: "contract", header: "Kontrakt", align: "end", cell: (r) => formatNumber(r.contract) },
  { id: "total", header: "Jami", align: "end", cell: (r) => formatNumber(r.grant + r.contract) },
];

const NS = "—";
/** I-QW12: ERP ichida hisoblanadigan ko'rsatkich (risk, KPI) — "hisoblanmagan", HEMIS ma'lumoti yo'q — "sinxronlanmagan". */
const nsUnit = (r: ReasonCode) => (
  <span className="text-xs font-normal">{`${r === "not_computed" || r === "module_not_configured" ? "hisoblanmagan" : "sinxronlanmagan"}: ${reasonText(r)}`}</span>
);

export function OverviewTab({ o, canSync }: { o: OverviewDto | null; canSync: boolean }) {
  if (!o) {
    return (
      <div className="rounded-card border border-line bg-surface">
        <NotSynced reason="not_synced" title="Sinxronlanmagan: HEMIS talabalar ro'yxati hali yuklanmagan" canSync={canSync} compact={false} />
      </div>
    );
  }
  const v = o.visits.value;
  const ld = o.load.value;
  const rk = o.risk.value;
  const visitTone = !v || v.pct == null ? "neutral" : v.pct >= ZONE_DEFAULTS.visitCoverage.good ? "success" : v.pct >= ZONE_DEFAULTS.visitCoverage.warn ? "warning" : "danger";

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Jami talabalar"
          value={formatNumber(o.students.total)}
          icon="graduation"
          split={[
            { label: "Qizlar", value: formatNumber(o.students.female) },
            { label: "O'g'il", value: formatNumber(o.students.male) },
          ]}
          href="/students"
        />
        <StatCard
          label="O'rtacha GPA"
          value={formatScore(o.gpa.avg)}
          unit="/ 5"
          icon="star"
          tone="violet"
          split={[
            { label: "3,0 dan past", value: formatNumber(o.gpa.low) },
            { label: "Hisoblanmagan", value: formatNumber(o.gpa.ungraded) },
          ]}
          href="/students?gpa=lt3"
        />
        <StatCard
          label="Chetlatilgan (joriy o'quv yili)"
          value={o.expelled.value == null ? NS : formatNumber(o.expelled.value)}
          unit={o.expelled.reason ? nsUnit(o.expelled.reason) : undefined}
          icon="xCircle"
          tone={o.expelled.value == null ? "neutral" : "danger"}
          href="/monitoring/status"
        />
        <StatCard
          label="Past davomat (< 75%)"
          value={o.lowAttendance.value == null ? NS : formatNumber(o.lowAttendance.value)}
          unit={o.lowAttendance.reason ? nsUnit(o.lowAttendance.reason) : "talaba"}
          icon="calendar"
          tone={o.lowAttendance.value == null ? "neutral" : "warning"}
          href={o.lowAttendance.value == null ? undefined : "/students?att=bad"}
        />
        <StatCard
          label="Uyga tashrif qamrovi"
          value={v ? `${formatNumber(v.visited)} / ${formatNumber(v.assigned)}` : NS}
          unit={o.visits.reason ? nsUnit(o.visits.reason) : formatPercent(v?.pct ?? null)}
          icon="mapPin"
          tone={visitTone}
          split={v ? [{ label: "Tashrif etilmagan", value: formatNumber(v.notVisited) }] : undefined}
          href="/visits"
        />
        <StatCard
          label="Tyutor yuklamasi (o'rtacha)"
          value={ld ? formatNumber(ld.avg) : NS}
          unit={o.load.reason ? nsUnit(o.load.reason) : ld?.norm != null ? `/ me'yor ${formatNumber(ld.norm)}` : undefined}
          icon="users"
          tone={!ld ? "neutral" : ld.over ? "warning" : "success"}
          split={
            ld
              ? [
                  { label: "Mediana", value: formatNumber(ld.median) },
                  { label: "Me'yordan ortiq", value: formatNumber(ld.over) },
                ]
              : undefined
          }
          href="/tutors?load=over"
        />
        <StatCard
          label="Xavf guruhida"
          value={rk ? formatNumber(rk.high) : NS}
          unit={o.risk.reason ? nsUnit(o.risk.reason) : "yuqori"}
          icon="alert"
          tone={rk ? "danger" : "neutral"}
          split={
            rk
              ? [
                  { label: "O'rta", value: formatNumber(rk.medium) },
                  { label: "Kritik", value: formatNumber(rk.critical) },
                ]
              : undefined
          }
          href="/dashboard/risk"
        />
        <StatCard
          label="Tyutor biriktirishi"
          value={`${formatNumber(o.coverage.linkedTutors)} / ${formatNumber(o.coverage.totalTutors)}`}
          unit="tyutor"
          icon="userCheck"
          tone={o.coverage.linkedTutors === o.coverage.totalTutors && o.coverage.totalTutors > 0 ? "success" : "warning"}
          split={[{ label: "HEMIS kabineti ulangan", value: formatNumber(o.coverage.tutorApi) }]}
          href="/tutors"
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <ChartPanel title="Yashash joyi (turar joy turi)" source="HEMIS student-list · accommodation">
          <ShareBar label="Yashash joyi" data={o.living} />
        </ChartPanel>
        <ChartPanel
          title="Yashash holati (yashil / sariq / qizil)"
          source="HEMIS tyutor kabineti (Tutor API)"
          footer={o.livingStatus.value ? <p className="text-xs text-muted">Ma&apos;lumot {formatNumber(o.livingStatus.value.covered)} / {formatNumber(o.livingStatus.value.of)} talabada bor</p> : undefined}
        >
          {o.livingStatus.value ? <ShareBar label="Yashash holati" data={o.livingStatus.value.slices} /> : <NotSynced reason={o.livingStatus.reason} canSync={canSync} />}
        </ChartPanel>
        <ChartPanel title="Ijtimoiy toifa" source="HEMIS student-list · socialCategory">
          <ShareBar label="Ijtimoiy toifa" data={o.social} />
        </ChartPanel>
        <ChartPanel title="GPA oraliqlari (5 ballik)" source="HEMIS student-list · avg_gpa">
          <ShareBar label="GPA oraliqlari" data={o.gpaBands} />
        </ChartPanel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartPanel
          title="Kontrakt to'lov darajasi"
          source="HEMIS contract-list"
          footer={
            o.contract.value ? (
              <p className="text-xs text-muted">
                {formatNumber(o.contract.value.students)} ta talaba · {o.contract.value.educationYear} o&apos;quv yili · umumiy to&apos;langan:{" "}
                <span className="font-semibold text-fg">{formatPercent(o.contract.value.paidPct)}</span> (Σ to&apos;langan / Σ shartnoma summasi)
              </p>
            ) : undefined
          }
        >
          {o.contract.value ? <BarList data={o.contract.value.slices} /> : <NotSynced reason={o.contract.reason} canSync={canSync} />}
        </ChartPanel>
        <ChartPanel
          title="Davomat: yashil / sariq / qizil hudud"
          source="HEMIS attendance-stat"
          footer={
            o.attendance.value ? (
              <p className="text-xs text-muted">
                Talabalar soni, guruhining o&apos;quv yili boshidan qatnashish foizi bo&apos;yicha · o&apos;rtacha:{" "}
                <span className="font-semibold text-fg">{formatPercent(o.attendance.value.avgPct)}</span> · {formatNumber(o.attendance.value.days)} kunlik ma&apos;lumot
                {o.attendance.value.lastDay ? ` (oxirgi: ${o.attendance.value.lastDay.split("-").reverse().join(".")})` : ""}
              </p>
            ) : undefined
          }
        >
          {o.attendance.value ? <BarList data={o.attendance.value.zones} /> : <NotSynced reason={o.attendance.reason} canSync={canSync} />}
        </ChartPanel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartPanel title="Fakultetlar bo'yicha talabalar" source="HEMIS student-list · department">
          <BarList data={o.faculties} />
        </ChartPanel>
        <ChartPanel title="Hududlar kesimi (top 15)" source="HEMIS student-list · province">
          <BarList data={o.regions} />
        </ChartPanel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <ChartPanel title="Jins" source="HEMIS student-list · gender">
          <ShareBar label="Jins" data={o.gender} />
        </ChartPanel>
        <ChartPanel title="To'lov shakli" source="HEMIS student-list · paymentForm">
          <ShareBar label="To'lov shakli" data={o.payment} />
        </ChartPanel>
        <ChartPanel title="Kurslar kesimida grant va kontrakt" source="HEMIS student-list · level × paymentForm">
          <Table caption="Kurslar kesimida grant va kontrakt" columns={COURSE_COLUMNS} rows={o.courses} getRowId={(r) => r.course} density="compact" />
        </ChartPanel>
      </div>
    </div>
  );
}
