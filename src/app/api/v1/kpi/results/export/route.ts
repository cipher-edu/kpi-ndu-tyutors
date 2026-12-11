/**
 * `GET /api/v1/kpi/results/export?format=xlsx|csv&periodId=&faculty=&category=&forced=1&q=` — KPI natijalari mezonlar matritsasi
 * (tyutor × mezon). `kpi.read` scope, flag `export.excel`, rate-limit, audit `export.kpi_results` (servis: `@/server/kpi/matrix`).
 */
import { apiRoute, ValidationError } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { exportResultsMatrix } from "@/server/kpi";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = apiRoute(async ({ req, url, actor, requestId }) => {
  const format = url.searchParams.get("format") ?? "xlsx";
  if (format !== "xlsx" && format !== "csv") throw new ValidationError("So'rov parametri noto'g'ri", { format: "xlsx | csv" });
  const g = (k: string) => url.searchParams.get(k) || null;
  const r = await exportResultsMatrix(actor, { periodId: g("periodId"), facultyId: g("faculty"), category: g("category"), forced: g("forced") === "1", q: g("q") }, format, requestMeta(req, requestId));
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
