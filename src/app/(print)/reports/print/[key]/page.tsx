import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getRequestInfo, requirePageUser } from "@/server/auth";
import { AppError } from "@/server/http/errors";
import { isOfficialReport, isReportType, parseReportParams, printableReport, reportAllowed, type PrintableReport, type ReportColumn, type ReportRow } from "@/server/reports";
import { formatDateTime, formatNumber, formatPercent, formatScore } from "@/components/ui";
import { PrintButton } from "./PrintButton";

export const metadata: Metadata = { title: "Hisobot — chop etish" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;

function cell(c: ReportColumn, v: ReportRow[string]): string {
  if (v === null || v === undefined || v === "") return "—";
  if (c.kind === "text") return String(v);
  const n = Number(v);
  if (c.kind === "num2") return formatScore(n);
  if (c.kind === "pct") return formatPercent(n);
  if (c.kind === "money") return formatNumber(Math.round(n));
  if (c.kind === "num1") return formatNumber(n, { maximumFractionDigits: 1 });
  return formatNumber(n);
}

/**
 * `/reports/print/[key]` (D-122): vazirlik shaklidagi hisobotning chop etishga mo'ljallangan HTML ko'rinishi — brauzer print CSS
 * (A4 albom), paketsiz PDF ("PDF sifatida saqlash"). Sarlavha: universitet, hisobot nomi, davr, fakultet, yaratilgan sana;
 * pastida imzo joylari (Sozlamalar → Hisobot rekvizitlari). Ruxsat: `reports.export` (dekan — o'z fakulteti), flag `export.pdf`, audit.
 */
export default async function PrintReportPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<SP> }) {
  const { key } = await params;
  const ctx = await requirePageUser("reports.export", `/reports/print/${key}`);
  if (!isReportType(key) || !isOfficialReport(key) || !reportAllowed(ctx, key)) notFound();
  const sp = await searchParams;

  let data: PrintableReport | null = null;
  let error: string | null = null;
  try {
    data = await printableReport(ctx, key, parseReportParams(sp), await getRequestInfo());
  } catch (e) {
    if (e instanceof AppError) error = e.message;
    else throw e;
  }
  const backQs = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  backQs.set("type", key);
  const back = `/reports?${backQs}`;

  if (!data) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <h1 className="text-lg font-semibold text-fg">Hisobotni chop etib bo&apos;lmadi</h1>
        <p className="mt-2 text-sm text-muted">{error}</p>
        <Link href={back} className="mt-4 inline-block text-sm text-primary hover:underline">
          ← Hisobotlarga qaytish
        </Link>
      </main>
    );
  }

  const { def, preview } = data;
  const rows = preview.rows;
  // "Hisobot davri" sarlavhada bor — izohlarda takrorlanmaydi.
  const notes = preview.notes.filter((n) => !n.startsWith("Hisobot davri:"));
  return (
    <main className="te-print mx-auto max-w-[1180px] bg-white p-6 text-[#111] print:max-w-none print:p-0">
      <style>{`@page { size: A4 landscape; margin: 12mm 10mm; }
@media print { html, body { background: #fff !important; } .te-print table { font-size: 8.5pt; } .te-print thead { display: table-header-group; } .te-print tr { break-inside: avoid; } }`}</style>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#d0d5dd] bg-[#f6f7f9] p-3 print:hidden">
        <Link href={back} className="text-sm text-[#1d4ed8] hover:underline">
          ← Hisobotlarga qaytish
        </Link>
        <span className="text-xs text-[#555]">Chop etish oynasida &quot;PDF sifatida saqlash&quot;ni tanlang · {formatNumber(preview.total)} qator</span>
        <PrintButton />
      </div>

      <header className="mb-4 text-center">
        <p className="text-sm font-semibold uppercase tracking-wide">{data.university}</p>
        <h1 className="mt-2 text-lg font-bold">{def.title}</h1>
        <p className="mt-1 text-sm">Hisobot davri: {preview.period?.label ?? "—"}</p>
      </header>
      <div className="mb-3 flex flex-wrap justify-between gap-2 text-xs">
        <span>
          Fakultet: <b>{data.facultyLabel}</b>
          {data.courseLabel ? (
            <>
              {" "}
              · Kurs: <b>{data.courseLabel}</b>
            </>
          ) : null}
        </span>
        <span>Yaratilgan sana: {formatDateTime(data.generatedAt)}</span>
      </div>
      {preview.stats.length ? (
        <p className="mb-3 text-xs">
          {preview.stats.map((s, i) => (
            <span key={s.label}>
              {i ? " · " : ""}
              {s.label}: <b>{s.value}</b>
            </span>
          ))}
        </p>
      ) : null}

      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr>
            {def.columns.map((c) => (
              <th key={c.key} scope="col" className="border border-[#555] bg-[#eef0f4] px-1.5 py-1 text-center align-middle font-semibold">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((r, i) => (
              <tr key={i}>
                {def.columns.map((c) => (
                  <td key={c.key} className={c.kind === "text" ? "border border-[#999] px-1.5 py-0.5" : "border border-[#999] px-1.5 py-0.5 text-right tabular-nums"}>
                    {c.key === "n" ? i + 1 : cell(c, r[c.key] ?? null)}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={def.columns.length} className="border border-[#999] p-3 text-center">
                Ma&apos;lumot yo&apos;q
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {notes.length ? (
        <ul className="mt-3 list-disc pl-5 text-[10px] text-[#444]">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}

      <section aria-label="Imzolar" className="mt-10 flex flex-col gap-8 break-inside-avoid text-sm">
        {data.signers.map((s) => (
          <div key={s.position} className="grid grid-cols-[minmax(0,1fr)_200px_minmax(0,220px)] items-end gap-4">
            <span className="font-medium">{s.position}</span>
            <span className="border-b border-[#111]" aria-label="imzo joyi" />
            <span>{s.name || <span className="text-[#888]">(F.I.O.)</span>}</span>
          </div>
        ))}
      </section>
    </main>
  );
}
