/**
 * `GET /api/v1/reports/:type/export?format=xlsx|csv&faculty=&course=&group=&tutor=&from=&to=` — server eksporti (oqim).
 * RBAC scope (`reports.export`), flag `export.excel`, rate-limit 20/soat, ≤ 20 000 qator, audit `export.report` (D-85, D-92).
 */
import { apiRoute, NotFoundError, ValidationError } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { EXPORT_FORMATS, exportReport, isReportType, parseReportParams, type ExportFormat } from "@/server/reports";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = apiRoute<{ type: string }>(async ({ req, url, params, actor, requestId }) => {
  if (!isReportType(params.type)) throw new NotFoundError();
  const format = url.searchParams.get("format") ?? "xlsx";
  if (!(EXPORT_FORMATS as readonly string[]).includes(format)) throw new ValidationError("So'rov parametri noto'g'ri", { format: "xlsx | csv" });
  const p = parseReportParams(url.searchParams);
  const r = await exportReport(actor, params.type, p, format as ExportFormat, requestMeta(req, requestId));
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
