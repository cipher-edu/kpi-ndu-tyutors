/**
 * `GET /api/v1/presentation/export?format=xlsx|csv&<sahifa filtrlari>` — taqdimot bo'limlari jadvallari (D-132).
 * Ruxsat: taqdimot doirasi (superadmin, rahbariyat, komissiya raisi, dekan — o'z fakulteti); boshqalarga 404.
 */
import { apiRoute, NotFoundError, ValidationError } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { EXPORT_FORMATS, type ExportFormat } from "@/server/reports/catalog";
import { exportPresentation, PresentationNotFound } from "@/server/presentation/export";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = apiRoute(async ({ req, url, actor, requestId }) => {
  const format = url.searchParams.get("format") ?? "xlsx";
  if (!(EXPORT_FORMATS as readonly string[]).includes(format)) throw new ValidationError("So'rov parametri noto'g'ri", { format: "xlsx | csv" });
  const g = (k: string) => url.searchParams.get(k);
  let r;
  try {
    r = await exportPresentation(actor, { year: g("year"), quarter: g("quarter"), faculty: g("faculty"), course: g("course"), gender: g("gender"), compare: g("compare") }, format as ExportFormat, requestMeta(req, requestId));
  } catch (e) {
    if (e instanceof PresentationNotFound) throw new NotFoundError();
    throw e;
  }
  const ascii = r.filename.replace(/[^A-Za-z0-9._-]/g, "_");
  return new Response(r.body, {
    status: 200,
    headers: {
      "Content-Type": r.contentType,
      "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(r.filename)}`,
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
