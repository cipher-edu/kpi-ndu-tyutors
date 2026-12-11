import type { Metadata } from "next";
import Link from "next/link";
import { hasPermission, requirePageUser } from "@/server/auth";
import { isFeatureEnabled } from "@/server/settings";
import { EXPORT_MAX_ROWS, REPORT_TYPES, REPORTS, isOfficialReport, isReportType, isTutorOnly, parseReportParams, periodChoices, previewReport, reportAllowed, reportOptions, type ReportColumn, type ReportParams, type ReportRow, type ReportType } from "@/server/reports";
import { Alert, ButtonLink, EmptyState, Icon, LinkTabs, PageHeader, StatCard, Table, buttonClasses, cn, controlClasses, formatNumber, formatPercent, formatScore, type Column } from "@/components/ui";
import { DataMeta } from "@/components/dashboard/PageBits";
import { contractYears, eduYearLabel } from "@/server/finance/contract-debt";
import { lastSync, PAGE_SOURCES } from "@/components/dashboard/freshness.server";

export const metadata: Metadata = { title: "Hisobotlar" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) || undefined;
const PREVIEW = 100;

const dash = <span className="text-subtle">—</span>;

function cellView(c: ReportColumn, v: ReportRow[string]): React.ReactNode {
  if (v === null || v === undefined || v === "") return dash;
  if (c.kind === "text") return String(v);
  const n = Number(v);
  if (c.kind === "num2") return formatScore(n);
  if (c.kind === "pct") return formatPercent(n);
  if (c.kind === "money") return `${formatNumber(Math.round(n))} so'm`;
  if (c.kind === "num1") return formatNumber(n, { maximumFractionDigits: 1 });
  return formatNumber(n);
}

function zoneTone(v: ReportRow[string]): string {
  const s = String(v ?? "");
  return s.startsWith("Qizil") ? "font-semibold text-danger" : s.startsWith("Sariq") ? "font-medium text-warning" : s.startsWith("Yashil") ? "text-success" : "text-subtle";
}

function columnsOf(cols: readonly ReportColumn[]): Column<ReportRow & { __i: number }>[] {
  return cols.map((c) => ({
    id: c.key,
    header: c.header,
    align: c.kind === "text" ? "start" : "end",
    minWidth: c.kind === "text" ? Math.min(Math.max((c.width ?? 16) * 7, 90), 260) : undefined,
    sticky: c.key === "fullName" || (c.key === "tutor" && cols[1]?.key === "tutor") || (c.key === "faculty" && cols[1]?.key === "faculty") ? "start" : undefined,
    cell: (r) => (c.key === "n" ? r.__i : c.key === "zone" ? <span className={zoneTone(r[c.key])}>{String(r[c.key] ?? "—")}</span> : cellView(c, r[c.key] ?? null)),
  }));
}

function query(type: ReportType, p: ReportParams, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams({ type });
  if (p.facultyId) q.set("faculty", p.facultyId);
  if (p.course) q.set("course", p.course);
  if (p.groupId) q.set("group", p.groupId);
  if (p.tutorId) q.set("tutor", p.tutorId);
  if (REPORTS[type].filters.includes("period")) {
    q.set("from", p.from);
    q.set("to", p.to);
  }
  if (REPORTS[type].filters.includes("quarter") && p.quarterId) q.set("quarter", p.quarterId);
  if (REPORTS[type].filters.includes("year") && p.yearKey) q.set("year", p.yearKey);
  if (REPORTS[type].filters.includes("contractYear") && p.contractYear) q.set("cyear", p.contractYear);
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  return q.toString();
}

/** `/reports` — hisobotlar (admin-reports-auth §13, D-85): real ma'lumot (D-62), nomlar (D-66), GPA 5 ballik (D-65). */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePageUser("reports.export", "/reports");
  const sp = await searchParams;
  const tutorOnly = isTutorOnly(ctx);
  const types = REPORT_TYPES.filter((t) => reportAllowed(ctx, t));
  const rawType = one(sp, "type");
  const type: ReportType = isReportType(rawType) && types.includes(rawType) ? rawType : types[0]!;
  const def = REPORTS[type];

  let params: ReportParams;
  let paramError: string | null = null;
  try {
    params = parseReportParams(sp);
  } catch {
    paramError = "Filtr qiymatlari noto'g'ri edi — standart qiymatlar qo'llandi.";
    params = parseReportParams({});
  }

  const official = isOfficialReport(type);
  const [preview, opts, exportOn, syncedAt, pdfOn, periods, cYears] = await Promise.all([
    previewReport(ctx, type, params, PREVIEW),
    reportOptions(ctx, params.facultyId),
    isFeatureEnabled("export.excel"),
    lastSync(PAGE_SOURCES.students),
    official ? isFeatureEnabled("export.pdf") : Promise.resolve(false),
    official ? periodChoices().catch(() => []) : Promise.resolve([]),
    def.filters.includes("contractYear") ? contractYears().catch(() => [] as string[]) : Promise.resolve([] as string[]),
  ]);
  // Rasmiy hisobotda tanlangan davr — serverda aniqlangani (URL bo'sh bo'lsa ham), havolalar shu bilan.
  if (preview.period?.quarter) params = { ...params, quarterId: preview.period.quarter.id };
  if (preview.period?.year && def.filters.includes("year")) params = { ...params, yearKey: preview.period.year.key };
  const canSync = hasPermission(ctx, "sync.run");
  const sel = cn(controlClasses, "h-9 px-2.5 text-sm text-fg");
  const title = tutorOnly ? "Mening hisobotlarim" : "Hisobotlar";
  const reportTitle = tutorOnly && def.tutorTitle ? def.tutorTitle : def.title;
  const rows = preview.rows.map((r, i) => ({ ...r, __i: i + 1 }));

  const exportBlock = (() => {
    if (!exportOn) return { ok: false, why: "Eksport o'chirilgan (Sozlamalar → Funksiya kalitlari: export.excel)." };
    if (preview.availability) return { ok: false, why: "Ma'lumot sinxronlanmaguncha eksport mavjud emas." };
    if (preview.total === 0) return { ok: false, why: "Eksport uchun qator yo'q." };
    if (preview.total > EXPORT_MAX_ROWS) return { ok: false, why: `Bir faylda ko'pi bilan ${formatNumber(EXPORT_MAX_ROWS)} qator — filtrlarni toraytiring.` };
    return { ok: true, why: null };
  })();
  const exportHref = (format: "xlsx" | "csv") => `/api/v1/reports/${type}/export?${query(type, params, { format })}`;
  const printHref = `/reports/print/${type}?${query(type, params)}`;
  const has = (k: (typeof def.filters)[number]) => def.filters.includes(k);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={title}
        description={
          tutorOnly
            ? "Sizga biriktirilgan talabalar bo'yicha hisobotlar — ko'rish va Excel (XLSX) yoki CSV ko'rinishida yuklab olish."
            : "Tayyor hisobotlar: filtrlang, oldindan ko'ring va Excel (XLSX) yoki CSV ko'rinishida yuklab oling. Ma'lumot — HEMIS sinxroni asosida, ruxsat doirangiz bo'yicha."
        }
        meta={<DataMeta asOf={syncedAt} />}
        tabs={
          <LinkTabs
            aria-label="Hisobot turlari"
            value={type}
            variant="pill"
            overflow="wrap"
            items={types.map((t) => ({ id: t, label: tutorOnly && REPORTS[t].tutorTitle ? REPORTS[t].tutorTitle! : REPORTS[t].title, href: `/reports?type=${t}` }))}
          />
        }
      />

      {paramError ? <Alert tone="warning">{paramError}</Alert> : null}

      <section className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4" aria-labelledby="report-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary-soft-fg">
              <Icon name={def.icon} size={18} />
            </span>
            <div className="min-w-0">
              <h2 id="report-title" className="text-base font-semibold text-fg">
                {reportTitle}
              </h2>
              <p className="text-sm text-muted">{def.description}</p>
            </div>
          </div>
          <div className="flex flex-col items-end gap-1">
            <div className="flex flex-wrap items-center gap-2">
              {exportBlock.ok ? (
                <>
                  <a href={exportHref("xlsx")} download className={buttonClasses({ variant: "primary", size: "sm" })}>
                    <Icon name="download" size={16} />
                    Excel (XLSX)
                  </a>
                  <a href={exportHref("csv")} download className={buttonClasses({ variant: "secondary", size: "sm" })}>
                    <Icon name="download" size={16} />
                    CSV
                  </a>
                  {official && pdfOn ? (
                    <a href={printHref} target="_blank" rel="noopener" className={buttonClasses({ variant: "secondary", size: "sm" })}>
                      <Icon name="fileText" size={16} />
                      PDF (chop etish)
                    </a>
                  ) : null}
                </>
              ) : (
                <>
                  <span aria-disabled="true" className={cn(buttonClasses({ variant: "primary", size: "sm" }), "pointer-events-none opacity-50")}>
                    <Icon name="download" size={16} />
                    Excel (XLSX)
                  </span>
                  <span aria-disabled="true" className={cn(buttonClasses({ variant: "secondary", size: "sm" }), "pointer-events-none opacity-50")}>
                    CSV
                  </span>
                </>
              )}
            </div>
            <p className="text-2xs text-subtle">
              {exportBlock.why ?? `${formatNumber(preview.total)} qator · telefon va manzil kiritilmaydi`}
              {official && exportBlock.ok ? (pdfOn ? " · rasmiy shakl: sarlavha va imzo joylari bilan" : " · PDF o'chirilgan (export.pdf)") : ""}
            </p>
          </div>
        </div>

        <form method="get" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6" role="search" aria-label="Hisobotni filtrlash">
          <input type="hidden" name="type" value={type} />
          {has("faculty") ? (
            <label className="flex flex-col gap-1 text-xs text-muted">
              Fakultet
              <select name="faculty" defaultValue={params.facultyId ?? ""} className={sel}>
                <option value="">Hammasi</option>
                {opts.faculties.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {has("course") ? (
            <label className="flex flex-col gap-1 text-xs text-muted">
              Kurs
              <select name="course" defaultValue={params.course ?? ""} className={sel}>
                <option value="">Hammasi</option>
                {opts.courses.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {has("group") ? (
            <label className="flex flex-col gap-1 text-xs text-muted">
              Guruh
              <select name="group" defaultValue={params.groupId ?? ""} className={sel} disabled={!opts.groups.length} title={opts.groups.length ? undefined : "Avval fakultetni tanlang va qo'llang"}>
                <option value="">{opts.groups.length ? "Hammasi" : "Avval fakultet"}</option>
                {opts.groups.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {has("tutor") && !tutorOnly ? (
            <label className="flex flex-col gap-1 text-xs text-muted">
              Tyutor
              <select name="tutor" defaultValue={params.tutorId ?? ""} className={sel}>
                <option value="">Hammasi</option>
                {opts.tutors.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {has("contractYear") && cYears.length ? (
            <label className="flex flex-col gap-1 text-xs text-muted">
              O&apos;quv yili (kontrakt)
              <select name="cyear" defaultValue={params.contractYear ?? cYears[0]} className={sel}>
                {cYears.map((y) => (
                  <option key={y} value={y}>
                    {eduYearLabel(y)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {has("year") ? (
            <label className="flex flex-col gap-1 text-xs text-muted">
              O&apos;quv yili
              <select name="year" defaultValue={params.yearKey ?? ""} className={sel}>
                {periods.map((y) => (
                  <option key={y.key} value={y.key}>
                    {y.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {has("quarter") ? (
            <label className="flex flex-col gap-1 text-xs text-muted sm:col-span-2">
              Chorak
              <select name="quarter" defaultValue={params.quarterId ?? ""} className={sel}>
                {periods.map((y) => (
                  <optgroup key={y.key} label={y.name}>
                    {y.quarters.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          ) : null}
          {has("period") ? (
            <>
              <label className="flex flex-col gap-1 text-xs text-muted">
                Davr boshi
                <input type="date" name="from" defaultValue={params.from} className={sel} />
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted">
                Davr oxiri
                <input type="date" name="to" defaultValue={params.to} className={sel} />
              </label>
            </>
          ) : null}
          <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4 xl:col-span-6">
            <button type="submit" className={buttonClasses({ variant: "primary", size: "sm" })}>
              Qo&apos;llash
            </button>
            <Link href={`/reports?type=${type}`} className="rounded-control px-3 py-2 text-sm text-muted hover:text-fg">
              Tozalash
            </Link>
          </div>
        </form>
      </section>

      {preview.availability ? (
        <div className="rounded-card border border-line bg-surface">
          <EmptyState
            icon="refresh"
            title={preview.availability.reason}
            description={canSync ? preview.availability.hint : "Ma'lumot HEMIS'dan sinxronlangach hisobot avtomatik to'ladi. Kerak bo'lsa administratorga murojaat qiling."}
            action={canSync ? <ButtonLink href="/settings/sync" size="sm" variant="primary">Sinxronlash holati</ButtonLink> : undefined}
          />
        </div>
      ) : (
        <>
          {preview.stats.length ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
              {preview.stats.map((s) => (
                <StatCard key={s.label} label={s.label} value={s.value} tone={s.tone} split={s.split} />
              ))}
            </div>
          ) : null}
          {preview.notes.map((n) => (
            <Alert key={n} tone="info" role="status">
              {n}
            </Alert>
          ))}
          {rows.length === 0 ? (
            <div className="rounded-card border border-line bg-surface">
              <EmptyState icon="search" title="Bu filtr bo'yicha ma'lumot topilmadi" description="Filtrlarni o'zgartiring yoki tozalang." />
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="overflow-x-auto rounded-card border border-line bg-surface">
                <Table caption={reportTitle} columns={columnsOf(def.columns)} rows={rows} getRowId={(r) => String(r.__i)} />
              </div>
              <p className="text-xs text-subtle">
                {preview.total > rows.length
                  ? `Oldindan ko'rish: ${formatNumber(rows.length)} / ${formatNumber(preview.total)} qator. To'liq ro'yxat — Excel yoki CSV faylida.`
                  : `Jami: ${formatNumber(preview.total)} qator.`}{" "}
                CSV UTF-8 kodlashida; Excel&apos;da noto&apos;g&apos;ri ochilsa: Ma&apos;lumotlar → Matndan/CSV&apos;dan → UTF-8.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
