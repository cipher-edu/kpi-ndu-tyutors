import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { hasPermission, requirePageUser } from "@/server/auth";
import { HemisRefresh } from "@/components/hemis/HemisRefresh";
import { refreshStudentAction } from "./actions";
import { canSetZone, studentZone } from "@/server/visits";
import { ZoneForm } from "@/components/students/ZoneForm";
import { setZoneAction } from "../zone-actions";
import { getStudentDetail } from "@/server/students/registry";
import { getLessonAbsences, type LessonAbsence } from "@/server/students/lesson-absences";
import { Suspense } from "react";
import { Alert, Avatar, Badge, PageHeader, StatCard, Table, formatDateTime, formatNumber, type Column, formatScore, formatPercent } from "@/components/ui";
import { DataMeta } from "@/components/dashboard/PageBits";
import { lastSync, PAGE_SOURCES } from "@/components/dashboard/freshness.server";
import { LivingBlock } from "@/components/students/LivingBlock";
import { ParentContacts } from "@/components/parents/ParentContacts";
import { RiskBlock } from "@/components/students/RiskBlock";
import { db } from "@/db/client";
import { sql } from "drizzle-orm";

export const metadata: Metadata = { title: "Talaba kartochkasi" };
export const dynamic = "force-dynamic";

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-2xs uppercase tracking-wide text-subtle">{label}</dt>
      <dd className="text-sm text-fg">{value ?? <span className="text-subtle">—</span>}</dd>
    </div>
  );
}

const yearLabel = (y: string) => (/^\d{4}$/.test(y) ? `${y}-${Number(y) + 1}` : y);
const som = (n: number) => `${formatNumber(Math.round(n))} so'm`;
const KIND: Record<string, string> = { home: "Uyiga", dorm: "Yotoqxonaga", rent: "Ijara uyiga", online: "Onlayn", other: "Boshqa" };
type Contract = { educationYear: string; amount: number; paid: number; debt: number };
type Visit = { id: string; visitedAt: string; kind: string; tutorName: string | null; result: string | null };
const CONTRACT_COLS: Column<Contract>[] = [
  { id: "y", header: "O'quv yili", cell: (c) => yearLabel(c.educationYear) },
  { id: "a", header: "Shartnoma summasi", align: "end", cell: (c) => som(c.amount) },
  { id: "p", header: "To'langan", align: "end", cell: (c) => `${som(c.paid)} (${c.amount > 0 ? Math.round((c.paid / c.amount) * 100) : 0}%)` },
  { id: "d", header: "Qoldiq (qarz)", align: "end", cell: (c) => <span className={c.debt > 0 ? "font-semibold text-danger" : "text-success"}>{c.debt > 0 ? som(c.debt) : "To'langan"}</span> },
];
const VISIT_COLS: Column<Visit>[] = [
  { id: "d", header: "Sana", cell: (v) => formatDateTime(v.visitedAt) },
  { id: "k", header: "Turi", cell: (v) => KIND[v.kind] ?? v.kind },
  { id: "t", header: "Tyutor", cell: (v) => v.tutorName ?? "—" },
  { id: "r", header: "Natija", cell: (v) => v.result ?? "—" },
];

const LESSON_COLS: Column<LessonAbsence>[] = [
  { id: "d", header: "Sana", cell: (l) => <span className="whitespace-nowrap font-medium">{l.date.split("-").reverse().join(".")}</span> },
  { id: "p", header: "Para / vaqt", cell: (l) => <span className="whitespace-nowrap">{[l.pair, l.time].filter(Boolean).join(" · ") || "—"}</span> },
  { id: "s", header: "Fan", minWidth: 220, cell: (l) => l.subject ?? "—" },
  { id: "t", header: "Mashg'ulot", cell: (l) => l.trainingType ?? "—" },
  { id: "e", header: "O'qituvchi", minWidth: 180, cell: (l) => l.teacher ?? "—" },
  {
    id: "h",
    header: "Holat (soat)",
    align: "end",
    cell: (l) =>
      l.unexcused > 0 ? <span className="whitespace-nowrap font-semibold text-danger">Sababsiz · {l.unexcused}</span> : <span className="whitespace-nowrap text-warning">Sababli · {l.excused}</span>,
  },
];

/** Nazorat: talaba eng ko'p qoldirgan fanlar (fan × o'qituvchi), soatlar bo'yicha kamayish tartibida. */
async function TopMissedSubjects({ hemisId }: { hemisId: number }) {
  const { rows, error } = await getLessonAbsences(hemisId);
  if (!rows.length) return error ? null : <p className="text-sm text-muted">Qoldirilgan dars yo&apos;q.</p>;
  const m = new Map<string, { subject: string; teacher: string; lessons: number; exc: number; unexc: number; last: string }>();
  for (const r of rows) {
    const key = `${r.subject ?? "—"}|${r.teacher ?? "—"}`;
    const x = m.get(key) ?? { subject: r.subject ?? "—", teacher: r.teacher ?? "—", lessons: 0, exc: 0, unexc: 0, last: r.date };
    x.lessons++;
    x.exc += r.excused;
    x.unexc += r.unexcused;
    if (r.date > x.last) x.last = r.date;
    m.set(key, x);
  }
  const top = [...m.values()].sort((a, b) => b.unexc + b.exc - (a.unexc + a.exc) || b.unexc - a.unexc).slice(0, 8);
  const max = Math.max(...top.map((t) => t.exc + t.unexc), 1);
  return (
    <ol className="flex flex-col divide-y divide-line">
      {top.map((t, i) => (
        <li key={`${t.subject}|${t.teacher}`} className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-3 py-2.5">
          <span className={i < 3 ? "te-num text-sm font-bold text-danger" : "te-num text-sm text-muted"}>{i + 1}</span>
          <span className="flex min-w-0 flex-col gap-1">
            <span className="truncate font-medium text-fg">{t.subject}</span>
            <span className="truncate text-xs text-muted">O&apos;qituvchi: {t.teacher} · oxirgi: {t.last.split("-").reverse().join(".")}</span>
            <span className="relative h-1.5 rounded-full bg-sunken" aria-hidden>
              <span className="absolute inset-y-0 left-0 rounded-full bg-danger" style={{ width: `${(t.unexc / max) * 100}%` }} />
              <span className="absolute inset-y-0 rounded-full bg-warning" style={{ left: `${(t.unexc / max) * 100}%`, width: `${(t.exc / max) * 100}%` }} />
            </span>
          </span>
          <span className="flex flex-col items-end whitespace-nowrap text-sm">
            <span className="font-semibold text-fg">{formatNumber(t.exc + t.unexc)} soat</span>
            <span className="text-xs text-muted">
              {t.lessons} dars · <span className="text-danger">{t.unexc} sababsiz</span>
              {t.exc ? ` · ${t.exc} sababli` : ""}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

async function LessonAbsences({ hemisId }: { hemisId: number }) {
  const { rows, error } = await getLessonAbsences(hemisId);
  if (error && !rows.length) return <Alert tone="warning">HEMIS&apos;dan darslar ro&apos;yxatini olib bo&apos;lmadi ({error}). Birozdan so&apos;ng sahifani yangilang.</Alert>;
  if (!rows.length) return <p className="text-sm text-muted">HEMIS&apos;da qoldirilgan dars qayd etilmagan.</p>;
  const exc = rows.reduce((a, r) => a + r.excused, 0);
  const unexc = rows.reduce((a, r) => a + r.unexcused, 0);
  const days = new Set(rows.map((r) => r.date)).size;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">
        {formatNumber(rows.length)} ta dars · {formatNumber(days)} kun · sababli <span className="font-medium text-fg">{formatNumber(exc)}</span> soat · sababsiz{" "}
        <span className="font-semibold text-danger">{formatNumber(unexc)}</span> soat
      </p>
      <div className="max-h-[32rem] overflow-auto rounded-card border border-line bg-surface">
        <Table caption="Qoldirilgan darslar" columns={LESSON_COLS} rows={rows} getRowId={(l) => String(l.id)} />
      </div>
    </div>
  );
}

type Acad = { educationYear: string; gpa: number | null; creditSum: number | null; subjects: number | null; debtSubjects: number | null };
type Abs = { educationYear: string; semester: string; excused: number; unexcused: number; total: number };
const ACAD_COLS: Column<Acad>[] = [
  { id: "y", header: "O'quv yili", cell: (a) => yearLabel(a.educationYear) },
  { id: "gpa", header: "GPA", align: "end", cell: (a) => (a.gpa == null || a.gpa <= 0 ? "hisoblanmagan" : formatScore(a.gpa)) },
  { id: "cr", header: "Kredit", align: "end", cell: (a) => (a.creditSum == null ? "—" : formatNumber(a.creditSum)) },
  { id: "sub", header: "Fanlar", align: "end", cell: (a) => (a.subjects == null ? "—" : a.subjects) },
  { id: "debt", header: "Qarzdor fan", align: "end", cell: (a) => (a.debtSubjects == null ? "—" : <span className={a.debtSubjects > 0 ? "font-semibold text-danger" : ""}>{a.debtSubjects}</span>) },
];
const ABS_COLS: Column<Abs>[] = [
  { id: "y", header: "O'quv yili / semestr", cell: (a) => `${yearLabel(a.educationYear)}${a.semester ? ` · ${a.semester}` : ""}` },
  { id: "e", header: "Sababli (soat)", align: "end", cell: (a) => formatNumber(a.excused) },
  { id: "u", header: "Sababsiz (soat)", align: "end", cell: (a) => <span className={a.unexcused > 0 ? "font-semibold text-danger" : ""}>{formatNumber(a.unexcused)}</span> },
  { id: "t", header: "Jami", align: "end", cell: (a) => formatNumber(a.total) },
];

/** `/students/[id]` — talaba kartochkasi, REAL HEMIS ma'lumoti (D-62). Scope tashqarisi → 404. PII ko'rsatilmaydi. */
export default async function StudentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePageUser("students.read", `/students/${id}`);
  const s = await getStudentDetail(ctx, id);
  if (!s) notFound();
  // D-65d: GPA 0 = hali hisoblanmagan (o'rtacha/past GPA'ga kirmaydi)
  if (s.gpa != null && s.gpa <= 0) s.gpa = null;
  const gpaTone = s.gpa == null ? "neutral" : s.gpa < 3 ? "danger" : s.gpa < 3.5 ? "warning" : "success";
  const syncedAt = await lastSync(PAGE_SOURCES.student);
  const zone = await studentZone(s.id);
  const zoneName = (c: string | null) => (c ? (zone.options.find((o) => o.code === c)?.name ?? c) : null);
  // D-125: avtomatik (xavf modeli) zona — `student_zones.set_by IS NULL`; qo'lda belgi ustun.
  const zoneAuto = zone.erpCode
    ? (((await db.execute(sql`select (set_by is null) auto from student_zones where student_id = ${s.id}`)) as unknown as { rows?: { auto: boolean }[] }).rows?.[0]?.auto ?? false)
    : false;

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Yo'l" className="text-sm text-muted">
        <Link href="/students" className="hover:text-fg hover:underline">Talabalar</Link> <span aria-hidden>›</span> <span className="text-fg">{s.fullName}</span>
      </nav>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <Avatar name={s.fullName} size="lg" />
            <span>{s.fullName}</span>
          </span>
        }
        description={[s.facultyName, s.groupName, s.course].filter(Boolean).join(" · ")}
        meta={<DataMeta asOf={syncedAt} />}
        actions={
          <span className="flex flex-wrap items-start gap-2">
            {s.status ? <Badge tone={/o.qimoqda|обуч/i.test(s.status) ? "success" : "warning"}>{s.status}</Badge> : null}
            <HemisRefresh entity="student" id={s.id} allowed={hasPermission(ctx, "sync.run")} action={refreshStudentAction} />
          </span>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="GPA" value={s.gpa == null ? "—" : formatScore(s.gpa)} unit={s.gpa == null ? "hisoblanmagan" : "/ 5"} icon="star" tone={gpaTone} />
        <StatCard
          label="Guruh davomati (2026/2027 o'quv yili)"
          value={s.attendancePct == null ? "—" : formatPercent(s.attendancePct)}
          unit={s.attendancePct == null ? "sinxronlanmagan" : "guruh bo'yicha (HEMIS)"}
          split={s.attendancePct == null ? undefined : [{ label: "Qoldirish", value: formatPercent(100 - s.attendancePct) }]}
          icon="calendar"
          tone={s.attendancePct == null ? "neutral" : s.attendancePct < 75 ? "danger" : s.attendancePct < 85 ? "warning" : "success"}
        />
        <StatCard
          label="Qoldirgan soat"
          value={s.absentUnexcused == null ? "—" : formatNumber((s.absentExcused ?? 0) + (s.absentUnexcused ?? 0))}
          unit={s.absentUnexcused == null ? "sinxronlanmagan" : undefined}
          split={s.absentUnexcused == null ? undefined : [{ label: "Sababli", value: formatNumber(s.absentExcused ?? 0) }, { label: "Sababsiz", value: formatNumber(s.absentUnexcused) }]}
          icon="alert"
          tone={(s.absentUnexcused ?? 0) > 0 ? "warning" : "neutral"}
        />
        <StatCard
          label={s.debtYear ? `Qarzdor fanlar (${yearLabel(s.debtYear)})` : "Qarzdor fanlar"}
          value={s.debtSubjects == null ? "—" : formatNumber(s.debtSubjects)}
          unit={s.debtSubjects == null ? (s.debtReason === "semester_not_closed" ? "semestr hali yopilmagan" : "sinxronlanmagan") : undefined}
          icon="xCircle"
          tone={s.debtSubjects == null ? "neutral" : s.debtSubjects ? "danger" : "success"}
        />
        <StatCard
          label="Kontrakt qarzi"
          value={s.contractAmount == null ? "—" : (s.contractDebt ?? 0) > 0 ? som(s.contractDebt!) : "Yo'q"}
          unit={s.contractAmount == null ? (s.payment && /grant/i.test(s.payment) ? "davlat granti" : "shartnoma topilmadi") : undefined}
          split={s.contractAmount == null ? undefined : [{ label: "To'langan", value: `${s.contractAmount > 0 ? Math.round(((s.contractPaid ?? 0) / s.contractAmount) * 100) : 0}%` }]}
          icon="fileText"
          tone={(s.contractDebt ?? 0) > 0 ? "danger" : "success"}
        />
        <StatCard
          label="Tyutor tashriflari"
          value={formatNumber(s.visits)}
          split={[{ label: "Oxirgi", value: s.lastVisitAt ? formatDateTime(s.lastVisitAt) : "bo'lmagan" }]}
          icon="mapPin"
          tone={s.visits ? "success" : "warning"}
        />
      </div>

      <RiskBlock studentId={s.id} canConfigure={hasPermission(ctx, "settings.manage")} />

      <section className="rounded-card border border-danger/30 bg-surface p-5" aria-labelledby="sec-top-missed">
        <h2 id="sec-top-missed" className="mb-1 text-base font-semibold text-fg">Eng ko&apos;p qoldirilgan fanlar (nazorat)</h2>
        <p className="mb-3 text-xs text-muted">Fan va o&apos;qituvchi bo&apos;yicha, qoldirilgan soatlar kamayish tartibida · manba: HEMIS attendance-list</p>
        <Suspense fallback={<p className="text-sm text-muted">HEMIS&apos;dan yuklanmoqda…</p>}>
          <TopMissedSubjects hemisId={s.hemisId} />
        </Suspense>
      </section>

      <p className="text-sm text-muted">
        Tyutor: {s.tutorName ? <Link className="font-medium text-fg hover:underline" href={`/tutors/${s.tutorId}`}>{s.tutorName}</Link> : <span className="text-fg">biriktirilmagan</span>}
      </p>

      <section className="rounded-card border border-line bg-surface p-5" aria-labelledby="sec-main">
        <h2 id="sec-main" className="mb-4 text-base font-semibold text-fg">Asosiy ma&apos;lumotlar</h2>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Talaba ID" value={s.studentIdNumber} />
          <Field label="Jinsi" value={s.gender} />
          <Field label="Tug'ilgan yili" value={s.birthYear} />
          <Field label="Hudud" value={s.province} />
          <Field label="Fakultet" value={s.facultyName} />
          <Field label="Guruh" value={s.groupName} />
          <Field label="Kurs / semestr" value={[s.course, s.semester].filter(Boolean).join(" · ") || null} />
          <Field label="Ta'lim shakli" value={[s.educationType, s.educationForm].filter(Boolean).join(" · ") || null} />
          <Field label="To'lov shakli" value={s.payment} />
          <Field label="Ijtimoiy toifa" value={s.social} />
          <Field label="Yashash holati" value={s.living ?? "HEMIS'da ko'rsatilmagan"} />
          <Field label="Turar joy" value={s.accommodation ?? "HEMIS'da ko'rsatilmagan"} />
          <Field label="Hudud (tashrif normasi)" value={zone.effective ? `${zoneName(zone.effective)}${zone.erpCode ? (zoneAuto ? " · xavf modeli (avtomatik)" : " · ERP belgisi") : " · HEMIS"}` : "Belgilanmagan"} />
        </dl>
        {canSetZone(ctx) ? (
          <div className="mt-4 border-t border-line-subtle pt-4">
            <ZoneForm action={setZoneAction} options={zone.options} studentId={s.id} value={zone.erpCode} />
          </div>
        ) : null}
      </section>

      <LivingBlock actor={ctx} studentId={s.id} />

      {/* D-126: ota-ona bilan aloqa jurnali (talaba scope'i; telefon — read_sensitive + audit) */}
      <section className="rounded-card border border-line bg-surface p-5" aria-labelledby="sec-parents">
        <h2 id="sec-parents" className="mb-3 text-base font-semibold text-fg">Ota-ona bilan aloqa jurnali</h2>
        <ParentContacts studentId={s.id} />
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="sec-contract">
        <h2 id="sec-contract" className="text-base font-semibold text-fg">Kontrakt to&apos;lovi</h2>
        {s.contractHistory.length ? (
          <div className="overflow-x-auto rounded-card border border-line bg-surface">
            <Table caption="Kontrakt tarixi" columns={CONTRACT_COLS} rows={s.contractHistory} getRowId={(c) => c.educationYear} />
          </div>
        ) : (
          <p className="text-sm text-muted">{s.payment && /grant/i.test(s.payment) ? "Davlat granti asosida o'qiydi — kontrakt yo'q." : "HEMIS'da bu talaba uchun shartnoma yozuvi topilmadi."}</p>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="sec-visits">
        <h2 id="sec-visits" className="text-base font-semibold text-fg">Tyutor tashriflari ({formatNumber(s.visits)})</h2>
        {s.visitList.length ? (
          <div className="overflow-x-auto rounded-card border border-line bg-surface">
            <Table caption="Tashriflar" columns={VISIT_COLS} rows={s.visitList} getRowId={(v) => v.id} />
          </div>
        ) : (
          <p className="text-sm text-muted">Tyutor bu talaba bilan hali uchrashmagan (tashrif qayd etilmagan).</p>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="sec-acad">
        <h2 id="sec-acad" className="text-base font-semibold text-fg">O&apos;zlashtirish (yillar bo&apos;yicha)</h2>
        {s.academicHistory.length ? (
          <div className="overflow-x-auto rounded-card border border-line bg-surface">
            <Table caption="O'zlashtirish tarixi" columns={ACAD_COLS} rows={s.academicHistory} getRowId={(a) => a.educationYear} />
          </div>
        ) : (
          <Alert tone="info">Yillar bo&apos;yicha GPA va qarzdorlik HEMIS&apos;dan hali yuklanmagan (student-gpa-list). Hozirgi GPA: {s.gpa == null ? "hisoblanmagan" : formatScore(s.gpa)}.</Alert>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="sec-lessons">
        <h2 id="sec-lessons" className="text-base font-semibold text-fg">Qoldirilgan darslar (kun bo&apos;yicha)</h2>
        <Suspense fallback={<p className="text-sm text-muted">HEMIS&apos;dan yuklanmoqda…</p>}>
          <LessonAbsences hemisId={s.hemisId} />
        </Suspense>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="sec-abs">
        <h2 id="sec-abs" className="text-base font-semibold text-fg">Davomat (qoldirilgan soatlar)</h2>
        {s.absenceHistory.length ? (
          <div className="overflow-x-auto rounded-card border border-line bg-surface">
            <Table caption="Davomat tarixi" columns={ABS_COLS} rows={s.absenceHistory} getRowId={(a) => `${a.educationYear}-${a.semester}`} />
          </div>
        ) : s.absenceReason == null ? (
          // I-QW21: semestr sinxronlangan, talaba HEMIS qoldirishlar ro'yxatida yo'q — 0 soat (yuqoridagi kartalar bilan bir xil)
          <p className="text-sm text-muted">Joriy semestrda qoldirilgan soat qayd etilmagan (HEMIS davomat ro&apos;yxatida bu talaba yo&apos;q — sababli 0, sababsiz 0).</p>
        ) : (
          <Alert tone="info">Davomat ma&apos;lumotlari HEMIS&apos;dan hali yuklanmagan — sinxronlangach shu yerda semestrlar bo&apos;yicha ko&apos;rinadi.</Alert>
        )}
      </section>
    </div>
  );
}
