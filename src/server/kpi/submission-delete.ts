/**
 * D-128 · KPI dalilini o'chirish (savatga). Flag `kpi.tutor_delete` (seed: yoqilgan). Faqat o'z dalili (tyutor), `type` evidence|dispute,
 * holat `draft|returned`; tasdiqlangan/rad etilgan — 409 "Tasdiqlangan/rad etilgan hujjatni o'chirib bo'lmaydi"; yakunlangan davr — 409;
 * ko'rib chiqilayotgan (`submitted|in_review`) — 409. Yumshoq: `deleted_at/by/reason`, fayllar va tarix saqlanadi (tiklash — `/trash`).
 */
import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { kpiPeriods } from "../../db/schema/kpi";
import { kpiSubmissionEvents, kpiSubmissions } from "../../db/schema/kpi-evidence";
import { ConflictError, FeatureDisabledError, NotFoundError, ValidationError } from "../http/errors";
import { assertVersion } from "../http/lock";
import { assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { requirePermission } from "../rbac";
import { isFeatureEnabled } from "../settings";
import { submissionDeleteBlock } from "../trash/rules";

export async function deleteSubmission(actor: Actor, id: string, input: { version?: number; reason?: string | null } = {}, meta: RequestMeta = {}, now = new Date()): Promise<void> {
  requirePermission(actor, "kpi.evidence.manage_own");
  const sid = assertUuid(id);
  const [row] = await db.select().from(kpiSubmissions).where(and(eq(kpiSubmissions.id, sid), isNull(kpiSubmissions.deletedAt))).limit(1);
  if (!row || !actor.tutorId || row.tutorId !== actor.tutorId) throw new NotFoundError();
  if (row.type === "appeal") throw new ValidationError("Yakuniy e'tiroz o'chirilmaydi");
  const [p] = await db.select({ status: kpiPeriods.status }).from(kpiPeriods).where(eq(kpiPeriods.id, row.periodId)).limit(1);
  const blocked = submissionDeleteBlock(row.status, p?.status);
  if (blocked) throw new ConflictError(blocked, { reason: "locked", status: row.status });
  if (!(await isFeatureEnabled("kpi.tutor_delete"))) throw new FeatureDisabledError("Dalilni o'chirish vaqtincha o'chirilgan");
  if (input.version !== undefined) assertVersion(input.version, { version: row.version });
  const note = (input.reason ?? "").trim().slice(0, 500) || null;
  const upd = await db
    .update(kpiSubmissions)
    .set({ deletedAt: now, deletedBy: actor.userId, deletedReason: note, version: sql`${kpiSubmissions.version} + 1`, updatedAt: now })
    .where(and(eq(kpiSubmissions.id, row.id), isNull(kpiSubmissions.deletedAt), eq(kpiSubmissions.version, row.version)))
    .returning({ id: kpiSubmissions.id });
  if (!upd.length) throw new ConflictError();
  await db.insert(kpiSubmissionEvents).values({ submissionId: row.id, actorId: actor.userId, fromStatus: row.status, toStatus: row.status, comment: "savatga o'chirildi" });
  await audit(actor, { action: "kpi.submission.delete", entity: "kpi_submission", entityId: row.id, before: { status: row.status, criterionId: row.criterionId, periodId: row.periodId }, after: { trash: true, reason: note } }, meta);
}
