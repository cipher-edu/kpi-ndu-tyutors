/**
 * `GET /api/v1/students/unassigned/export?format=xlsx|csv&<sahifa filtrlari>` — tyutorsiz talabalar eksporti (oqim).
 * `students.read` scope + `reports.export`, flag `export.excel`, rate-limit, ≤ 20 000 qator, audit `export.report` (D-92, D-117).
 * PII (telefon/manzil/pasport/PINFL) yo'q.
 */
import { apiRoute, ValidationError } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { EXPORT_FORMATS, type ExportFormat } from "@/server/reports/catalog";
import { exportUnassigned, type UnassignedFilter } from "@/server/students/unassigned";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = apiRoute(async ({ req, url, actor, requestId }) => {
  const format = url.searchParams.get("format") ?? "xlsx";
  if (!(EXPORT_FORMATS as readonly string[]).includes(format)) throw new ValidationError("So'rov parametri noto'g'ri", { format: "xlsx | csv" });
  const sp = url.searchParams;
  const g = (k: string) => sp.get(k) ?? undefined;
  const filter: UnassignedFilter = {
    q: g("q"),
    faculty: g("faculty"),
    group: g("group"),
    etype: g("etype"),
    eform: g("eform"),
    course: g("course"),
    year: g("year"),
    payment: g("payment"),
    lang: g("lang"),
    reason: g("reason"),
    gender: g("gender"),
    sort: g("sort") as UnassignedFilter["sort"],
  };
  const r = await exportUnassigned(actor, filter, format as ExportFormat, requestMeta(req, requestId));
  const ascii = r.filename.replace(/[^A-Za-z0-9._-]/g, "_");
  return new Response(r.body, {
    status: 200,
    headers: {
      "Content-Type": r.contentType,
      "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(r.filename)}`,
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
      "X-Report-Rows": String(r.rows),
    },
  });
});
