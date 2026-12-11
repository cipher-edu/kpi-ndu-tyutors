import type { Metadata } from "next";
import Link from "next/link";
import { hasPermission, requirePageUser } from "@/server/auth";
import { resolveScope } from "@/server/rbac";
import { GPA_BANDS, REGISTRY_SORTS, getStudentRegistry, registryOptions, type GpaBand, type RegistryRow, type RegistrySort } from "@/server/students/registry";
import { Alert, ButtonLink, EmptyState, PageHeader, Pagination, StatCard, Table, cn, controlClasses, formatDateTime, formatNumber, type Column, formatScore, formatPercent } from "@/components/ui";
import { DataMeta } from "@/components/dashboard/PageBits";
import { lastSync, PAGE_SOURCES } from "@/components/dashboard/freshness.server";
import { canSetZone, normCodeOptions } from "@/server/visits";
import { ZoneForm, ZoneSelectAll, ZONE_FORM_ID } from "@/components/students/ZoneForm";
import { setZoneAction } from "./zone-actions";
import { RiskBadge } from "@/components/students/RiskBlock";
import type { RiskLevel } from "@/server/risk";

export const metadata: Metadata = { title: "Talabalar" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) || undefined;

const GPA_LABEL: Record<GpaBand, string> = {
  none: "Hali hisoblanmagan",
  lt3: "3.0 dan past",
  "3-3.5": "3.0–3.49",
  "3.5-4": "3.5–3.99",
  "4-4.5": "4.0–4.49",
  "ge4.5": "4.5–5.0",
};
const SORT_LABEL: Record<RegistrySort, string> = {
  name: "F.I.O. (A→Z)",
  contract_debt_desc: "Kontrakt qarzi (ko'p)",
  gpa_desc: "GPA (yuqoridan)",
  gpa_asc: "GPA (pastdan)",
  att_asc: "Davomat (pastdan)",
  att_desc: "Davomat (yuqoridan)",
  absent_desc: "Sababsiz qoldirish (ko'p)",
  debt_desc: "Qarzdor fanlar (ko'p)",
  group: "Guruh",
  risk_desc: "Xavf balli (yuqoridan)",
};

function gpaTone(g: number | null): string {
  if (g == null) return "text-subtle";
  if (g < 3) return "text-danger font-semibold";
  if (g < 3.5) return "text-warning font-medium";
  return "text-fg";
}
function attTone(p: number | null): string {
  if (p == null) return "text-subtle";
  if (p < 75) return "text-danger font-semibold";
  if (p < 85) return "text-warning font-medium";
  return "text-success";
}
const dash = <span className="text-subtle">—</span>;
const som = (n: number) => `${formatNumber(Math.round(n))} so'm`;
/** D-130: kontrakt filtri (`contract=debt` — qarzdorlar; qolganlari DQ-01 to'lov bucketlari). */
const CONTRACT_OPTS: [string, string][] = [
  ["debt", "Kontrakt qarzdorlari"],
  ["p0", "0% to'langan"],
  ["lt25", "0–25% to'langan"],
  ["p25", "25–50% to'langan"],
  ["p50", "50–75% to'langan"],
  ["p75", "75–99% to'langan"],
  ["p100", "To'liq to'langan"],
];
const shortPay = (p: string | null) => (!p ? "—" : /shartnoma|kontrakt/i.test(p) ? "Kontrakt" : /grant/i.test(p) ? "Grant" : p);

const COLUMNS: Column<RegistryRow>[] = [
  {
    id: "name",
    header: "F.I.O.",
    sticky: "start",
    minWidth: 230,
    cell: (r) => (
      <div className="flex flex-col">
        <Link href={`/students/${r.id}`} className="font-medium text-fg hover:text-primary hover:underline">
          {r.fullName}
        </Link>
        <span className="text-2xs text-muted">{[r.gender, r.social && r.social !== "Boshqa" ? r.social : null].filter(Boolean).join(" · ")}</span>
      </div>
    ),
  },
  {
    id: "group",
    header: "Fakultet / guruh",
    minWidth: 220,
    cell: (r) => (
      <div className="flex flex-col">
        <span>{r.groupName ?? dash}</span>
        <span className="text-2xs text-muted">{r.facultyName ?? "—"}</span>
      </div>
    ),
  },
  {
    id: "risk",
    header: "Xavf",
    align: "end",
    cell: (r) =>
      r.riskScore == null ? (
        <span className="text-xs text-subtle" title="Xavf balli tungi sinxrondan keyin hisoblanadi">—</span>
      ) : (
        <RiskBadge score={r.riskScore} level={(r.riskLevel ?? "stable") as RiskLevel} critical={r.riskCritical} />
      ),
  },
  {
    id: "living",
    header: "Yashash",
    cell: (r) =>
      r.livingComplete ? (
        <span className="whitespace-nowrap text-xs text-success" title="ERP: yashash turi va xarita nuqtasi kiritilgan">to&apos;ldirilgan</span>
      ) : (
        <span className="whitespace-nowrap text-xs text-warning" title="ERP'da yashash turi yoki xarita nuqtasi yo'q">yo&apos;q</span>
      ),
  },
  { id: "course", header: "Kurs", cell: (r) => <span className="whitespace-nowrap">{r.course ?? "—"}</span> },
  { id: "payment", header: "To'lov", cell: (r) => <span className="whitespace-nowrap">{shortPay(r.payment)}</span> },
  { id: "gpa", header: "GPA", align: "end", cell: (r) => <span className={gpaTone(r.gpa)} title={r.gpa == null ? "HEMIS GPA'ni semestr yopilgach hisoblaydi" : undefined}>{r.gpa == null || r.gpa <= 0 ? (r.semester && /^1-/.test(r.semester) ? "1-semestr" : "hisoblanmagan") : formatScore(r.gpa)}</span> },
  { id: "att", header: "Davomat", align: "end", cell: (r) => r.attendancePct == null ? (
        <span className="whitespace-nowrap text-xs text-subtle" title="HEMIS attendance-stat: guruhda o'quv yili davomida dars davomati qayd etilmagan">qayd yo&apos;q</span>
      ) : (
        <span className={attTone(r.attendancePct)}>{formatPercent(r.attendancePct)}</span>
      ) },
  {
    id: "absent",
    header: "Qoldirgan soat",
    align: "end",
    cell: (r) =>
      r.absentExcused == null && r.absentUnexcused == null ? (
        dash
      ) : (
        <span>
          {formatNumber(r.absentExcused ?? 0)} / <span className={(r.absentUnexcused ?? 0) > 0 ? "font-semibold text-danger" : ""}>{formatNumber(r.absentUnexcused ?? 0)}</span>
        </span>
      ),
  },
  { id: "debt", header: "Qarzdor fan", align: "end", cell: (r) => (r.debtSubjects == null ? (r.semester && /^1-/.test(r.semester) ? <span className="whitespace-nowrap text-xs text-subtle" title="Birinchi semestr hali yopilmagan — akademik qarz shakllanmagan">1-semestr</span> : dash) : <span className={r.debtSubjects > 0 ? "font-semibold text-danger" : ""}>{r.debtSubjects}</span>) },
  {
    id: "contract",
    header: "Kontrakt qarzi",
    align: "end",
    minWidth: 150,
    cell: (r) =>
      r.contractAmount == null ? (
        /grant/i.test(r.payment ?? "") ? <span className="text-success">Grant</span> : <span className="text-subtle" title="HEMIS contract-list'da shartnoma yozuvi yo'q">shartnoma yo&apos;q</span>
      ) : (
        <div className="flex flex-col items-end whitespace-nowrap">
          <span className={(r.contractDebt ?? 0) > 0 ? "font-semibold text-danger" : "text-success"}>{(r.contractDebt ?? 0) > 0 ? som(r.contractDebt!) : "To'langan"}</span>
          <span className="text-2xs text-muted">{r.contractAmount > 0 ? `${Math.round(((r.contractPaid ?? 0) / r.contractAmount) * 100)}% to'langan` : ""}</span>
        </div>
      ),
  },
  { id: "visits", header: "Tashrif", align: "end", cell: (r) => (r.visits ? <span title={r.lastVisitAt ? `Oxirgi: ${formatDateTime(r.lastVisitAt)}` : undefined}>{r.visits}</span> : <span className="text-subtle">0</span>) },
  { id: "tutor", header: "Tyutor", minWidth: 170, cell: (r) => r.tutorName ?? <span className="whitespace-nowrap text-xs text-warning" title="HEMIS'da bu guruhga tyutor tayinlanmagan (employee-list tutorGroups). Admin tyutor kartochkasidan qo'lda biriktirishi mumkin.">HEMIS&apos;da tayinlanmagan</span> },
];

/** `/monitoring/students` — talabalar reyestri: real HEMIS ma'lumoti (D-62), GPA 5 ballik (D-65), nomlar (D-66). */
const ZONE_COL: Column<RegistryRow> = {
  id: "zoneSel",
  header: <ZoneSelectAll />,
  cell: (r) => <input type="checkbox" name="sid" value={r.id} form={ZONE_FORM_ID} aria-label={`Belgilash: ${r.fullName}`} />,
};

export default async function StudentsRegistryPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser("students.read", "/students");
  const sp = await searchParams;
  const gpa = GPA_BANDS.find((b) => b === one(sp, "gpa"));
  const sort = REGISTRY_SORTS.find((s) => s === one(sp, "sort")) ?? "name";
  const filter = {
    q: one(sp, "q"),
    facultyId: one(sp, "faculty"),
    groupId: one(sp, "group"),
    contract: one(sp, "contract"),
    contractYear: one(sp, "cyear"),
    etype: one(sp, "etype"),
    tutor: one(sp, "tutor"),
    att: one(sp, "att"),
    course: one(sp, "course"),
    payment: one(sp, "payment"),
    gender: one(sp, "gender"),
    tutorId: one(sp, "tutorId"),
    living: ["filled", "missing"].includes(one(sp, "living") ?? "") ? one(sp, "living") : undefined,
    risk: ["red", "yellow", "green", "none"].includes(one(sp, "risk") ?? "") ? one(sp, "risk") : undefined,
    gpa,
    sort,
    page: Number(one(sp, "page") ?? 1) || 1,
    size: Number(one(sp, "size") ?? 50) || 50,
  };
  const [{ rows, summary, page, size }, opts] = await Promise.all([getStudentRegistry(ctx, filter), registryOptions(ctx, filter.facultyId)]);
  // D-120: hududni ommaviy belgilash (`settings.manage`).
  const zoneOpts = canSetZone(ctx) ? (await normCodeOptions()).livingStatus : null;
  const sel = cn(controlClasses, "h-9 px-2.5 text-sm text-fg");
  const syncedAt = await lastSync(PAGE_SOURCES.students);
  const scope = resolveScope(ctx, "students.read");
  // I-QZ09: tavsif rol doirasiga mos ("Barcha" faqat global ko'rinishda).
  const scopeLabel =
    scope.kind === "all"
      ? "Barcha talabalar"
      : scope.kind === "limited" && scope.facultyIds.length === 0
        ? "Sizga biriktirilgan talabalar"
        : scope.kind === "limited" && !scope.self
          ? scope.facultyIds.length === 1 ? "Fakultetingiz talabalari" : "Fakultetlaringiz talabalari"
          : "Ko'rish doirangizdagi talabalar";
  const qs = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" && v ? [[k, v]] : [])));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Talabalar"
        description={`${scopeLabel}: GPA, davomat, qoldirilgan soatlar (sababli / sababsiz) va akademik qarzdorlik — HEMIS ma'lumoti asosida. Talaba nomini bosib alohida kartochkasini oching.`}
        meta={<DataMeta asOf={syncedAt}>{`${formatNumber(summary.total)} ta talaba`}</DataMeta>}
        actions={hasPermission(ctx, "sync.run") ? <ButtonLink href="/settings/sync" size="sm" variant="secondary">Sinxronlash</ButtonLink> : undefined}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="Talabalar (filtr bo'yicha)" value={formatNumber(summary.total)} icon="graduation" />
        <StatCard label="O'rtacha GPA" value={summary.avgGpa == null ? "—" : formatScore(summary.avgGpa)} unit="/ 5" icon="star" tone="violet" split={[{ label: "Hisoblanmagan", value: formatNumber(summary.gpaNone) }]} />
        <StatCard label="Past GPA (< 3.0)" value={formatNumber(summary.lowGpa)} icon="alert" tone="danger" href={`?${new URLSearchParams({ ...Object.fromEntries(qs), gpa: "lt3", page: "1" })}`} />
        <StatCard label="O'rtacha davomat" value={summary.avgAttendance == null ? "—" : formatPercent(summary.avgAttendance)} icon="calendar" tone="warning" unit={summary.attendanceSynced ? undefined : "sinxronlanmagan"} />
        <StatCard label="Kontrakt qarzdorlari" value={summary.contractDebtors == null ? "—" : formatNumber(summary.contractDebtors)} icon="fileText" tone="danger" split={summary.contractDebtSum == null ? undefined : [{ label: "Jami qarz", value: som(summary.contractDebtSum) }]} href={summary.contractDebtors == null ? undefined : `?${new URLSearchParams({ ...Object.fromEntries(qs), sort: "contract_debt_desc", page: "1" })}`} />
        <StatCard label="Qarzdor fanli talabalar" value={summary.withDebt == null ? "—" : formatNumber(summary.withDebt)} icon="xCircle" tone="danger" unit={summary.academicSynced ? undefined : "sinxronlanmagan"} href={summary.academicSynced ? `?${new URLSearchParams({ ...Object.fromEntries(qs), sort: "debt_desc", page: "1" })}` : undefined} />
      </div>

      {!summary.attendanceSynced || !summary.academicSynced ? (
        <Alert tone="info">
          {!summary.attendanceSynced ? "Davomat " : ""}
          {!summary.attendanceSynced && !summary.academicSynced ? "va " : ""}
          {!summary.academicSynced ? "akademik qarzdorlik " : ""}
          ma&apos;lumotlari HEMIS&apos;dan hali yuklanmagan — sinxronlangach shu jadvalda avtomatik paydo bo&apos;ladi.
        </Alert>
      ) : null}

      <form method="get" className="grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8" role="search" aria-label="Talabalarni filtrlash">
        <label className="flex flex-col gap-1 text-xs text-muted xl:col-span-2">
          Qidiruv (F.I.O. yoki talaba ID)
          <input name="q" defaultValue={filter.q ?? ""} placeholder="Masalan: Karimova" className={sel} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Fakultet
          <select name="faculty" defaultValue={filter.facultyId ?? ""} className={sel}>
            <option value="">Hammasi</option>
            {opts.faculties.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Guruh
          <select name="group" defaultValue={filter.groupId ?? ""} className={sel} disabled={!opts.groups.length}>
            <option value="">{opts.groups.length ? "Hammasi" : "Avval fakultet"}</option>
            {opts.groups.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Kurs
          <select name="course" defaultValue={filter.course ?? ""} className={sel}>
            <option value="">Hammasi</option>
            {opts.courses.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          To&apos;lov shakli
          <select name="payment" defaultValue={filter.payment ?? ""} className={sel}>
            <option value="">Hammasi</option>
            {opts.payments.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          GPA
          <select name="gpa" defaultValue={filter.gpa ?? ""} className={sel}>
            <option value="">Hammasi</option>
            {GPA_BANDS.map((b) => (
              <option key={b} value={b}>{GPA_LABEL[b]}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Tyutor
          <select name="tutor" defaultValue={filter.tutor ?? ""} className={sel}>
            <option value="">Hammasi</option>
            <option value="yes">Tyutori bor</option>
            <option value="none">Tyutorsiz (HEMIS&apos;da tayinlanmagan)</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Davomat
          <select name="att" defaultValue={filter.att ?? ""} className={sel}>
            <option value="">Hammasi</option>
            <option value="good">Yashil (≥ 85%)</option>
            <option value="warn">Sariq (75–85%)</option>
            <option value="bad">Qizil (&lt; 75%)</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Xavf zonasi
          <select name="risk" defaultValue={filter.risk ?? ""} className={sel}>
            <option value="">Hammasi</option>
            <option value="red">Qizil (yuqori xavf)</option>
            <option value="yellow">Sariq</option>
            <option value="green">Yashil</option>
            <option value="none">Hisoblanmagan</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Yashash ma&apos;lumoti
          <select name="living" defaultValue={filter.living ?? ""} className={sel}>
            <option value="">Hammasi</option>
            <option value="filled">To&apos;ldirilgan</option>
            <option value="missing">Yo&apos;q</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Kontrakt{filter.contractYear ? ` (${filter.contractYear}-${Number(filter.contractYear) + 1})` : ""}
          <select name="contract" defaultValue={filter.contract ?? ""} className={sel}>
            <option value="">Hammasi</option>
            {CONTRACT_OPTS.map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </label>
        {filter.contractYear && /^\d{4}$/.test(filter.contractYear) ? <input type="hidden" name="cyear" value={filter.contractYear} /> : null}
        {filter.etype ? <input type="hidden" name="etype" value={filter.etype} /> : null}
        {filter.tutorId ? <input type="hidden" name="tutorId" value={filter.tutorId} /> : null}
        <label className="flex flex-col gap-1 text-xs text-muted">
          Saralash
          <select name="sort" defaultValue={sort} className={sel}>
            {REGISTRY_SORTS.map((s) => (
              <option key={s} value={s}>{SORT_LABEL[s]}</option>
            ))}
          </select>
        </label>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4 xl:col-span-8">
          <button type="submit" className="rounded-control bg-primary px-4 py-2 text-sm font-medium text-primary-fg hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            Qo&apos;llash
          </button>
          <Link href="/students" className="rounded-control px-3 py-2 text-sm text-muted hover:text-fg">
            Tozalash
          </Link>
        </div>
      </form>

      {rows.length === 0 ? (
        <div className="rounded-card border border-line bg-surface">
          <EmptyState icon="search" title="Talaba topilmadi" description="Filtrlarni o'zgartiring yoki tozalang." />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="overflow-x-auto rounded-card border border-line bg-surface">
            <Table caption="Talabalar ro'yxati" columns={zoneOpts ? [ZONE_COL, ...COLUMNS] : COLUMNS} rows={rows} getRowId={(r) => r.id} />
          </div>
          {zoneOpts ? <ZoneForm action={setZoneAction} options={zoneOpts} bulk /> : null}
          <Pagination page={page} size={size} total={summary.total} />
        </div>
      )}
    </div>
  );
}
