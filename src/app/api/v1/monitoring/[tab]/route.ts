/**
 * `GET /api/v1/monitoring/:tab` (9 tab) — tyutor kesimida jadval, FAQAT lokal baza (snapshot yoki jonli hisob).
 * Javob: `{ data: rows, meta: { page, size, total, asOf, tab, columns(+reason), totals, source: snapshot|live, coverage } }`;
 * manbasiz katak `{ value: null, reason }`.
 */
import { apiRoute, json, NotFoundError, parseListQuery } from "@/server/http";
import { getMonitoringTab, isMonitoringTab, monitoringColumns, monitoringListOptions } from "@/server/monitoring";

export const dynamic = "force-dynamic";

export const GET = apiRoute<{ tab: string }>(async ({ url, params, actor }) => {
  if (!isMonitoringTab(params.tab)) throw new NotFoundError();
  const columns = await monitoringColumns(params.tab);
  const q = parseListQuery(url.searchParams, monitoringListOptions(columns));
  const r = await getMonitoringTab(actor, params.tab, q, columns);
  return json({ data: r.items, meta: { page: q.page, size: q.size, total: r.total, asOf: r.asOf ?? undefined, tab: r.tab, columns: r.columns, totals: r.totals, source: r.source, coverage: r.coverage } });
});
