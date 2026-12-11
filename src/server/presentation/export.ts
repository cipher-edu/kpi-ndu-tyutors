/**
 * D-132 · Taqdimot eksporti: XLSX (har bo'lim — alohida varaq) yoki CSV (bo'limlar ketma-ket, sarlavha qatori bilan).
 * `reports.export` + flag `export.excel`, rate-limit, audit `export.report` (fail-closed, D-92). Faqat agregat.
 */
import "server-only";
import { db } from "../../db/client";
import { auditLog } from "../../db/schema/auth";
import { FeatureDisabledError, RateLimitError } from "../http/errors";
import { tashkentDate, type Actor, type RequestMeta } from "../http/service";
import { requirePermission } from "../rbac";
import { CSV_BOM, CSV_MIME, csvLine } from "../reports/csv";
import type { ExportFormat } from "../reports/catalog";
import { XLSX_MIME, xlsxStream } from "../reports/xlsx";
import { redact } from "../security/redact";
import { hitRateLimit, RATE_RULES } from "../security/rate-limit";
import { isFeatureEnabled } from "../settings";
import { presentationAccess } from "./access";
import { getPresentation, normalizeFilters, type PresentationFilters } from "./service";
import { presentationSections } from "./tables";

function toStream(gen: AsyncGenerator<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      try {
        const { value, done } = await gen.next();
        if (done) ctrl.close();
        else ctrl.enqueue(value);
      } catch (e) {
        ctrl.error(e);
      }
    },
    async cancel() {
      await gen.return(undefined);
    },
  });
}

export class PresentationNotFound extends Error {
  readonly code = "NOT_FOUND" as const;
  readonly status = 404 as const;
}

export async function exportPresentation(actor: Actor, raw: PresentationFilters, format: ExportFormat, meta: RequestMeta = {}) {
  const access = presentationAccess(actor.grants);
  if (access.kind === "none") throw new PresentationNotFound("Topilmadi");
  requirePermission(actor, "reports.export");
  if (!(await isFeatureEnabled("export.excel"))) throw new FeatureDisabledError("Eksport o'chirilgan (Sozlamalar → Funksiya kalitlari: export.excel)");
  const rl = await hitRateLimit(RATE_RULES.export, actor.userId);
  if (rl.limited) throw new RateLimitError(`Soatiga ${RATE_RULES.export.max} ta eksport chegarasi. ${Math.ceil(rl.retryAfterMs / 60_000)} daqiqadan so'ng urining.`, rl.retryAfterMs / 1000);
  const f = normalizeFilters(raw);
  const dto = await getPresentation(actor, f);
  const sections = presentationSections(dto);
  await db.insert(auditLog).values({
    action: "export.report",
    entity: "report",
    entityId: "presentation",
    actorUserId: actor.userId,
    actorLabel: actor.user?.name ?? actor.user?.login ?? null,
    actorRoles: [...new Set(actor.grants.map((g) => g.role))],
    facultyId: dto.selectedFacultyId,
    after: redact({ type: "presentation", format, scope: access.kind, filters: Object.fromEntries(Object.entries(f).filter(([, v]) => v)) }),
    ip: meta.ip?.slice(0, 64) ?? null,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
    requestId: meta.requestId?.slice(0, 64) ?? null,
  });
  const now = new Date();
  const filename = `taqdimot_${tashkentDate(now)}.${format}`;
  if (format === "csv") {
    const te = new TextEncoder();
    const gen = (async function* () {
      yield te.encode(CSV_BOM);
      for (const s of sections) {
        yield te.encode(csvLine([s.name]) + csvLine(s.columns.map((c) => c.header)) + s.rows.map((r) => csvLine(r)).join("") + "\r\n");
      }
    })();
    return { filename, contentType: CSV_MIME, body: toStream(gen) };
  }
  const gen = xlsxStream(
    sections.map((s) => ({ name: s.name, columns: s.columns, rows: [s.rows] })),
    now,
  );
  return { filename, contentType: XLSX_MIME, body: toStream(gen) };
}
