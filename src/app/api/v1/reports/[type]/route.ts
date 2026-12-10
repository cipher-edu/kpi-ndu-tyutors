/** `GET /api/v1/reports/:type?faculty=&course=&group=&tutor=&from=&to=` — oldindan ko'rish (≤ 100 qator) + jami + statistika. */
import { apiRoute, NotFoundError, ok } from "@/server/http";
import { isReportType, parseReportParams, previewReport } from "@/server/reports";

export const dynamic = "force-dynamic";

export const GET = apiRoute<{ type: string }>(async ({ url, params, actor }) => {
  if (!isReportType(params.type)) throw new NotFoundError();
  const p = parseReportParams(url.searchParams);
  const r = await previewReport(actor, params.type, p, 100);
  return ok({ type: r.def.type, title: r.def.title, columns: r.def.columns, availability: r.availability, total: r.total, rows: r.rows, stats: r.stats, notes: r.notes });
});
