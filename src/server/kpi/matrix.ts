/**
 * K1 · `/kpi/results?view=matrix` — mezonlar matritsasi (tyutor × mezon) va CSV/XLSX eksport (`reports/xlsx.ts`, `reports/csv.ts`).
 * Eksport: `kpi.read` scope, flag `export.excel`, rate-limit (`RATE_RULES.export`), audit `export.kpi_results` (fail-closed, D-92).
 * Katak: ball yoki holat — "manba yo'q" (modeldagi avtomatik metrika tizimda hisoblanmaydi), "ma'lumot yo'q", "kutilmoqda".
 */
import "server-only";
import { db } from "../../db/client";
import { auditLog } from "../../db/schema/auth";
import { FeatureDisabledError, RateLimitError, ValidationError } from "../http/errors";
import { tashkentDate, type Actor, type RequestMeta } from "../http/service";
import { CSV_BOM, CSV_MIME, csvLine } from "../reports/csv";
import { XLSX_MIME, xlsxStream, type XlsxColumn } from "../reports/xlsx";
import { hitRateLimit, RATE_RULES } from "../security/rate-limit";
import { isFeatureEnabled } from "../settings";
import { metricHasSource, METRIC_SOURCES } from "./metrics";
import { listCriteria } from "./model";
import { listResults, type ResultRowDto } from "./results";

export type MatrixCriterion = { code: string; name: string; max: number; part: "A" | "B"; blockCode: string; kind: string; metric: string | null; noSource: boolean; sourceLabel: string | null };

export type CellView = { text: string; points: number | null; state: "ok" | "no_source" | "missing" | "pending" | "override" };

/** Bitta katak ko'rinishi (UI va eksport uchun bir xil). */
export function cellView(row: ResultRowDto, c: MatrixCriterion): CellView {
  const x = row.cells[c.code];
  if (c.noSource && (!x || x.status === "missing")) return { text: "manba yo'q", points: null, state: "no_source" };
  if (!x) return { text: "—", points: null, state: "missing" };
  if (x.status === "pending") return { text: "kutilmoqda", points: null, state: "pending" };
  if (x.status === "missing" || x.points === null) return { text: "ma'lumot yo'q", points: null, state: "missing" };
  return { text: String(x.points), points: x.points, state: x.source === "override" ? "override" : "ok" };
}

export async function matrixCriteria(aVersionId: string | null, bVersionId: string | null): Promise<MatrixCriterion[]> {
  const crit = await listCriteria({ a: aVersionId, b: bVersionId });
  return crit.map((c) => {
    const metric = c.kind === "auto_metric" ? String((c.config as { metric?: string }).metric ?? "") || null : null;
    const noSource = c.kind === "auto_metric" && !metricHasSource(metric);
    return { code: c.code, name: c.name, max: c.maxScore, part: c.part, blockCode: c.blockCode, kind: c.kind, metric, noSource, sourceLabel: metric && !noSource ? METRIC_SOURCES[metric].source : null };
  });
}

export type ExportFormat = "csv" | "xlsx";

export async function exportResultsMatrix(
  actor: Actor,
  opts: { periodId?: string | null; facultyId?: string | null; q?: string | null; category?: string | null; forced?: boolean },
  format: ExportFormat,
  meta: RequestMeta = {},
): Promise<{ filename: string; contentType: string; body: ReadableStream<Uint8Array>; rows: number }> {
  if (!(await isFeatureEnabled("export.excel"))) throw new FeatureDisabledError("Eksport o'chirilgan (Sozlamalar → Funksiya kalitlari: export.excel)");
  const data = await listResults(actor, opts);
  if (data.state === "forbidden") throw new FeatureDisabledError("Ruxsat yo'q");
  if (data.state === "not_configured") throw new ValidationError(data.message);
  const rows = [...data.rows, ...data.notEvaluated];
  if (!rows.length) throw new ValidationError("Eksport uchun natija yo'q — avval qayta hisoblang");
  const rl = await hitRateLimit(RATE_RULES.export, actor.userId);
  if (rl.limited) throw new RateLimitError(`Soatiga ${RATE_RULES.export.max} ta eksport chegarasi. ${Math.ceil(rl.retryAfterMs / 60_000)} daqiqadan so'ng urining.`, rl.retryAfterMs / 1000);
  const crit = await matrixCriteria(data.period.aVersionId, data.period.bVersionId);
  await db.insert(auditLog).values({
    action: "export.kpi_results",
    entity: "kpi_period",
    entityId: data.period.id,
    actorUserId: actor.userId,
    actorLabel: actor.user?.name ?? actor.user?.login ?? null,
    actorRoles: [...new Set(actor.grants.map((g) => g.role))],
    facultyId: opts.facultyId ?? null,
    after: { format, rows: rows.length, filters: { faculty: opts.facultyId ?? null, category: opts.category ?? null, q: opts.q ? "***" : null } },
    ip: meta.ip?.slice(0, 64) ?? null,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
    requestId: meta.requestId?.slice(0, 64) ?? null,
  });

  const head = ["O'rin", "Tyutor", "Fakultet", "Talabalar", ...crit.map((c) => `${c.code} (max ${c.max})`), "A", "B", "Jami", "Toifa", "Holat"];
  const line = (r: ResultRowDto): (string | number | null)[] => [
    r.rank === null ? "—" : r.rankLabel,
    r.fullName,
    r.facultyName ?? "",
    r.studentCount,
    ...crit.map((c) => {
      const v = cellView(r, c);
      return v.points ?? v.text;
    }),
    r.A,
    r.B,
    r.total,
    r.categoryLabel + (r.categoryForced ? " (majburiy)" : ""),
    r.status === "final" ? "Yakuniy" : "Oraliq",
  ];
  const slug = data.period.name.replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "").slice(0, 60);
  const filename = `KPI_natijalar_${slug}_${tashkentDate(new Date())}.${format}`;
  const te = new TextEncoder();
  if (format === "csv") {
    const gen = (async function* () {
      yield te.encode(CSV_BOM + csvLine(head));
      yield te.encode(rows.map((r) => csvLine(line(r))).join(""));
    })();
    return { filename, contentType: CSV_MIME, body: toStream(gen), rows: rows.length };
  }
  const columns: XlsxColumn[] = [
    { header: "O'rin", kind: "text", width: 7 },
    { header: "Tyutor", kind: "text", width: 34 },
    { header: "Fakultet", kind: "text", width: 30 },
    { header: "Talabalar", kind: "int", width: 10 },
    ...crit.map((c): XlsxColumn => ({ header: `${c.code} (max ${c.max})`, kind: "num2", width: 11 })),
    { header: "A", kind: "num2", width: 9 },
    { header: "B", kind: "num2", width: 9 },
    { header: "Jami", kind: "num2", width: 9 },
    { header: "Toifa", kind: "text", width: 16 },
    { header: "Holat", kind: "text", width: 10 },
  ];
  const legend = crit.map((c) => [c.code, c.name, c.part === "B" ? "B-blok" : "A-blok", c.max, c.noSource ? `manba yo'q (${c.metric})` : (c.sourceLabel ?? (c.kind === "survey" ? "so'rovnoma" : "dalil / komissiya"))]);
  const gen = xlsxStream([
    { name: "Matritsa", columns, rows: [rows.map(line)] },
    {
      name: "Mezonlar",
      columns: [
        { header: "Kod", kind: "text", width: 8 },
        { header: "Mezon", kind: "text", width: 60 },
        { header: "Qism", kind: "text", width: 8 },
        { header: "Max", kind: "num2", width: 8 },
        { header: "Manba", kind: "text", width: 50 },
      ],
      rows: [legend],
    },
    {
      name: "Ma'lumot",
      columns: [
        { header: "Maydon", kind: "text", width: 22 },
        { header: "Qiymat", kind: "text", width: 70 },
      ],
      rows: [
        [
          ["Hisobot", "KPI natijalari — mezonlar matritsasi"],
          ["Davr", data.period.name],
          ["Qatorlar soni", String(rows.length)],
          ["Hisob vaqti", data.asOf ?? "—"],
          ["Dvigatel", data.engineVersion],
          ["Belgilar", "“manba yo'q” — metrika tizimda hisoblanmaydi; “ma'lumot yo'q” — 0 ball (siyosat); “kutilmoqda” — dalil baholanmagan"],
        ],
      ],
    },
  ]);
  return { filename, contentType: XLSX_MIME, body: toStream(gen), rows: rows.length };
}

function toStream(gen: AsyncGenerator<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      const { value, done } = await gen.next();
      if (done) ctrl.close();
      else ctrl.enqueue(value);
    },
    async cancel() {
      await gen.return(undefined);
    },
  });
}
