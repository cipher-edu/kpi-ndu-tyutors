/**
 * D-129 · Dalil yozuvlari (tadbir/hujjat) CRUD: faqat o'z `evidence` dalili, holat `draft|returned`, davr tahrirga ochiq
 * (`assertTutorCanEdit`: open; review — faqat returned), flag `kpi.tutor_upload`. Tasdiqlangan/rad etilgan dalil yozuvi va fayllari
 * O'CHIRILMAYDI (D-128 `submissionDeleteBlock` → 409). O'chirish — yumshoq: yozuv `deleted_at/by/reason` (savat turi `kpi_entry`,
 * tiklash — `src/server/trash/service.ts`); fayllar yozuv bilan birga yashirinadi.
 */
import "server-only";
import { and, count, eq, isNull, max } from "drizzle-orm";
import { db } from "../../db/client";
import { appSettings } from "../../db/schema/settings";
import { files, kpiEvidenceEntries, kpiEvidenceItems, kpiSubmissions } from "../../db/schema/kpi-evidence";
import { ConflictError, InvalidTransitionError, NotFoundError, ValidationError } from "../http/errors";
import { assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { requirePermission } from "../rbac";
import { submissionDeleteBlock } from "../trash/rules";
import { assertTutorCanEdit, entryAliveSql, getSubmission, loadSubCtx, type SubCtx, type SubmissionDto } from "./submissions";
import { checkEntryInput, entryLockReason, maxEntriesFor } from "./evidence-rules";
import type { KpiSubmissionStatus } from "../../db/schema/kpi-evidence";

/** `app_settings['kpi.evidence'] = { maxEntries }` (ixtiyoriy). */
export async function evidenceMaxEntriesSetting(): Promise<number | null> {
  const [r] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "kpi.evidence")).limit(1);
  const v = Number((r?.value as { maxEntries?: unknown } | undefined)?.maxEntries);
  return Number.isFinite(v) && v >= 1 ? Math.floor(v) : null;
}

export async function maxEntriesForCriterion(c: { kind: string; config: Record<string, unknown> }): Promise<number> {
  return maxEntriesFor(c.kind, c.config, await evidenceMaxEntriesSetting());
}

/** O'z dalili + tahrir ruxsati (holat, davr, flag). Holat taqiqi — 409 (qaror qilingan) / 422 (yuborilgan). */
export async function ownEditableSubmission(actor: Actor, submissionId: string, op: "edit" | "delete" = "edit"): Promise<SubCtx> {
  requirePermission(actor, "kpi.evidence.manage_own");
  const ctx = await loadSubCtx(submissionId);
  if (!actor.tutorId || ctx.row.tutorId !== actor.tutorId) throw new NotFoundError();
  if (ctx.row.type !== "evidence") throw new ValidationError("Yozuvlar faqat mezon dalilida bo'ladi");
  const status = ctx.row.status as KpiSubmissionStatus;
  if (op === "delete") {
    const blocked = submissionDeleteBlock(status, ctx.period.status);
    if (blocked) throw new ConflictError(blocked, { reason: "locked", status });
  } else if (status === "approved" || status === "rejected") {
    throw new ConflictError(entryLockReason(status)!, { reason: "locked", status });
  }
  if (status !== "draft" && status !== "returned") throw new InvalidTransitionError(status, op, [], entryLockReason(status) ?? undefined);
  await assertTutorCanEdit(ctx.period.status, status);
  return ctx;
}

async function activeEntryCount(submissionId: string): Promise<number> {
  const [{ n }] = await db
    .select({ n: count() })
    .from(kpiEvidenceEntries)
    .where(and(eq(kpiEvidenceEntries.submissionId, submissionId), entryAliveSql()));
  return Number(n ?? 0);
}

async function entryOf(submissionId: string, entryId: string) {
  const eid = assertUuid(entryId);
  const [e] = await db
    .select()
    .from(kpiEvidenceEntries)
    .where(and(eq(kpiEvidenceEntries.id, eid), eq(kpiEvidenceEntries.submissionId, submissionId), entryAliveSql()))
    .limit(1);
  if (!e) throw new NotFoundError();
  return e;
}

function rangeOf(ctx: SubCtx) {
  return { from: ctx.period.startsOn, to: ctx.period.endsOn };
}

export type EntryRaw = { title?: unknown; note?: unknown; eventDate?: unknown };

export async function createEntry(actor: Actor, submissionId: string, raw: EntryRaw, meta: RequestMeta = {}): Promise<SubmissionDto> {
  const ctx = await ownEditableSubmission(actor, submissionId);
  const chk = checkEntryInput(raw, rangeOf(ctx));
  if (!chk.ok) throw new ValidationError("Ma'lumotlar noto'g'ri", chk.fields);
  const limit = await maxEntriesForCriterion(ctx.criterion);
  if ((await activeEntryCount(ctx.row.id)) >= limit) throw new ValidationError(`Ko'pi bilan ${limit} ta yozuv`, { title: `Yozuvlar chegarasi: ${limit}` });
  const [{ m }] = await db.select({ m: max(kpiEvidenceEntries.sort) }).from(kpiEvidenceEntries).where(eq(kpiEvidenceEntries.submissionId, ctx.row.id));
  const [e] = await db
    .insert(kpiEvidenceEntries)
    .values({ submissionId: ctx.row.id, title: chk.value.title, note: chk.value.note, eventDate: chk.value.eventDate, sort: Number(m ?? 0) + 1, createdBy: actor.userId })
    .returning({ id: kpiEvidenceEntries.id });
  await touch(ctx.row.id);
  await audit(actor, { action: "kpi.submission.entry_add", entity: "kpi_submission", entityId: ctx.row.id, after: { entryId: e.id, title: chk.value.title, eventDate: chk.value.eventDate } }, meta);
  return getSubmission(actor, ctx.row.id);
}

export async function updateEntry(actor: Actor, submissionId: string, entryId: string, raw: EntryRaw, meta: RequestMeta = {}): Promise<SubmissionDto> {
  const ctx = await ownEditableSubmission(actor, submissionId);
  const e = await entryOf(ctx.row.id, entryId);
  const chk = checkEntryInput(raw, rangeOf(ctx));
  if (!chk.ok) throw new ValidationError("Ma'lumotlar noto'g'ri", chk.fields);
  await db
    .update(kpiEvidenceEntries)
    .set({ title: chk.value.title, note: chk.value.note, eventDate: chk.value.eventDate, updatedAt: new Date() })
    .where(eq(kpiEvidenceEntries.id, e.id));
  await touch(ctx.row.id);
  await audit(actor, { action: "kpi.submission.entry_update", entity: "kpi_submission", entityId: ctx.row.id, before: { entryId: e.id, title: e.title, note: e.note, eventDate: e.eventDate }, after: chk.value }, meta);
  return getSubmission(actor, ctx.row.id);
}

/**
 * Yozuv savatga (D-128/D-129): `deleted_at/by/reason`; fayllari o'z holicha qoladi, lekin yozuv bilan birga yashirinadi va
 * tiklanganda qaytadi (savat turi `kpi_entry`). Qaror qilingan/ko'rib chiqilayotgan/yakunlangan davr — 409.
 */
export async function deleteEntry(actor: Actor, submissionId: string, entryId: string, reason: string | null = null, meta: RequestMeta = {}): Promise<void> {
  const ctx = await ownEditableSubmission(actor, submissionId, "delete");
  const e = await entryOf(ctx.row.id, entryId);
  const now = new Date();
  const note = (reason ?? "").trim().slice(0, 500) || null;
  const fileIds = (
    await db
      .select({ id: files.id })
      .from(kpiEvidenceItems)
      .innerJoin(files, and(eq(files.id, kpiEvidenceItems.fileId), isNull(files.deletedAt)))
      .where(eq(kpiEvidenceItems.entryId, e.id))
  ).map((r) => r.id);
  await db.update(kpiEvidenceEntries).set({ deletedAt: now, deletedBy: actor.userId, deletedReason: note, updatedAt: now }).where(and(eq(kpiEvidenceEntries.id, e.id), isNull(kpiEvidenceEntries.deletedAt)));
  await touch(ctx.row.id);
  await audit(actor, { action: "kpi.submission.entry_delete", entity: "kpi_submission", entityId: ctx.row.id, before: { entryId: e.id, title: e.title, files: fileIds }, after: { trash: true, reason: note } }, meta);
}

/** Dalil `updated_at` (ro'yxatlar tartibi); versiya o'zgarmaydi — qoralama formasi 409 olmasin. */
async function touch(id: string) {
  await db.update(kpiSubmissions).set({ updatedAt: new Date() }).where(eq(kpiSubmissions.id, id));
}

/** Fayl yuklash uchun: yozuv shu dalilniki va faol; faol fayllar soni. */
export async function entryForUpload(submissionId: string, entryId: unknown): Promise<{ id: string; title: string; fileCount: number }> {
  if (typeof entryId !== "string" || !entryId) throw new ValidationError("Yozuv tanlanmagan", { entryId: "Avval yozuv qo'shing, so'ng unga fayl biriktiring" });
  const e = await entryOf(submissionId, entryId);
  const [{ n }] = await db
    .select({ n: count() })
    .from(kpiEvidenceItems)
    .innerJoin(files, and(eq(files.id, kpiEvidenceItems.fileId), isNull(files.deletedAt)))
    .where(eq(kpiEvidenceItems.entryId, e.id));
  return { id: e.id, title: e.title, fileCount: Number(n ?? 0) };
}

