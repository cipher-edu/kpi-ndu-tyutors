/**
 * K1 · Dalil fayllari (ARCH §12): allowlist magic bytes (PDF/JPEG/PNG/WebP/DOCX/XLSX), ≤ `UPLOAD_MAX_BYTES` (10 MB),
 * dalilga ≤ 10 fayl, `UPLOAD_DIR` (public'dan tashqari, standart `.data/uploads`), uuid nom, sha256.
 * ClamAV ulanmagan → `scan_status = skipped` (rost holat). Berish faqat `GET /api/v1/files/:id` (scope zanjiri).
 */
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, count, eq, isNull, ne } from "drizzle-orm";
import { db } from "../../db/client";
import { files, kpiEvidenceItems, kpiSubmissions } from "../../db/schema/kpi-evidence";
import { ForbiddenError, InvalidTransitionError, NotFoundError, PayloadTooLargeError, UnsupportedMediaTypeError, ValidationError } from "../http/errors";
import { audit, type Actor, type RequestMeta } from "../http/service";
import { isFeatureEnabled } from "../settings";
import { requirePermission } from "../rbac";

/** Foydalanuvchi qarori (2026-12-11): dalilga 4 tagacha fayl, har biri ≤ 5 MB, har faylga tavsif majburiy. */
export const MAX_FILES_PER_SUBMISSION = 4;
export const EVIDENCE_MAX_BYTES = 5 * 1024 * 1024;
export const FILE_NOTE_MIN = 3;
export const FILE_NOTE_MAX = 300;
export function uploadMaxBytes(): number {
  const v = Number(process.env.UPLOAD_MAX_BYTES);
  return Number.isFinite(v) && v > 0 ? v : 10 * 1024 * 1024;
}
function uploadDir(): string {
  return path.resolve(process.cwd(), process.env.UPLOAD_DIR?.trim() || ".data/uploads");
}

/** Magic bytes → mime (allowlist). Mos kelmasa `null`. */
export function sniffMime(buf: Uint8Array, name: string): string | null {
  const b = (i: number) => buf[i];
  if (buf.length >= 5 && b(0) === 0x25 && b(1) === 0x50 && b(2) === 0x44 && b(3) === 0x46 && b(4) === 0x2d) return "application/pdf";
  if (buf.length >= 3 && b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image/jpeg";
  if (buf.length >= 8 && b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return "image/png";
  if (buf.length >= 12 && b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return "image/webp";
  if (buf.length >= 4 && b(0) === 0x50 && b(1) === 0x4b && b(2) === 0x03 && b(3) === 0x04) {
    const ext = name.toLowerCase().split(".").pop();
    if (ext === "docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    if (ext === "xlsx") return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  return null;
}

function safeName(name: string): string {
  return (
    name
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
      .trim()
      .slice(0, 180) || "fayl"
  );
}

export type UploadResult = { id: string; name: string; size: number; mime: string; duplicate: boolean };

/** Faqat o'z `draft`/`returned` dalili; davr `open` (returned — `review` ham). */
export async function uploadEvidenceFile(actor: Actor, submissionId: string, file: File, meta: RequestMeta = {}, description?: string | null): Promise<UploadResult> {
  const note = (description ?? "").trim().replace(/\s+/g, " ");
  if (note.length < FILE_NOTE_MIN) throw new ValidationError("Fayl tavsifini yozing", { description: `Kamida ${FILE_NOTE_MIN} belgi` });
  if (note.length > FILE_NOTE_MAX) throw new ValidationError("Tavsif juda uzun", { description: `Ko'pi bilan ${FILE_NOTE_MAX} belgi` });
  requirePermission(actor, "kpi.evidence.manage_own");
  if (!(await isFeatureEnabled("kpi.tutor_upload"))) throw new ForbiddenError("Dalil yuklash vaqtincha o'chirilgan", "feature_disabled");
  const [sub] = await db.select().from(kpiSubmissions).where(and(eq(kpiSubmissions.id, submissionId), isNull(kpiSubmissions.deletedAt))).limit(1);
  if (!sub || !actor.tutorId || sub.tutorId !== actor.tutorId) throw new NotFoundError();
  if (sub.status !== "draft" && sub.status !== "returned") throw new InvalidTransitionError(sub.status, "upload", [], "Yuborilgan dalilga fayl qo'shib bo'lmaydi");
  const { kpiPeriods } = await import("../../db/schema/kpi");
  const [p] = await db.select({ status: kpiPeriods.status }).from(kpiPeriods).where(eq(kpiPeriods.id, sub.periodId)).limit(1);
  if (!p || !(p.status === "open" || (p.status === "review" && sub.status === "returned"))) throw new ForbiddenError("Davr yopilgan — o'zgartirish mumkin emas", "period_closed");
  const [{ n }] = await db
    .select({ n: count() })
    .from(kpiEvidenceItems)
    .innerJoin(files, and(eq(files.id, kpiEvidenceItems.fileId), isNull(files.deletedAt)))
    .where(eq(kpiEvidenceItems.submissionId, sub.id));
  if (n >= MAX_FILES_PER_SUBMISSION) throw new ValidationError(`Ko'pi bilan ${MAX_FILES_PER_SUBMISSION} ta fayl`, { file: `Ko'pi bilan ${MAX_FILES_PER_SUBMISSION} ta fayl` });
  if (file.size > Math.min(EVIDENCE_MAX_BYTES, uploadMaxBytes())) throw new PayloadTooLargeError("Fayl 5 MB dan katta");
  if (file.size === 0) throw new ValidationError("Fayl bo'sh", { file: "Fayl bo'sh" });
  const buf = new Uint8Array(await file.arrayBuffer());
  const mime = sniffMime(buf, file.name);
  if (!mime) throw new UnsupportedMediaTypeError("Fayl turi qo'llab-quvvatlanmaydi (PDF, JPG, PNG, WebP, DOCX, XLSX)");
  const f = await storeFile(actor, buf, file.name, mime, "kpi");
  await db.insert(kpiEvidenceItems).values({ submissionId: sub.id, kind: "file", fileId: f.id, textValue: note });
  await audit(actor, { action: "kpi.submission.file_add", entity: "kpi_submission", entityId: sub.id, after: { fileId: f.id, mime, size: buf.length, description: note } }, meta);
  return f;
}

/**
 * Umumiy saqlash (KPI dalili, tashrif fayllari — D-94): `UPLOAD_DIR/<prefix>/<uuid>` (0600), sha256, `files` qatori.
 * `duplicate` — xuddi shu sha256 boshqa foydalanuvchida bor (`evidence_duplicate_file` signali). Tekshiruvlar (hajm, tur, scope) — chaqiruvchida.
 */
export async function storeFile(actor: Actor, buf: Uint8Array, originalName: string, mime: string, prefix: "kpi" | "visits"): Promise<UploadResult> {
  const sha256 = createHash("sha256").update(buf).digest("hex");
  const [dup] = await db.select({ n: count() }).from(files).where(and(eq(files.sha256, sha256), isNull(files.deletedAt), ne(files.uploadedBy, actor.userId)));
  const key = `${prefix}/${randomUUID()}`;
  const full = path.join(uploadDir(), key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, buf, { mode: 0o600 });
  const name = safeName(originalName);
  const [f] = await db
    .insert(files)
    .values({ storageKey: key, originalName: name, mime, sizeBytes: buf.length, sha256, scanStatus: "skipped", uploadedBy: actor.userId })
    .returning({ id: files.id });
  return { id: f.id, name, size: buf.length, mime, duplicate: (dup?.n ?? 0) > 0 };
}

export async function deleteEvidenceFile(actor: Actor, submissionId: string, fileId: string, meta: RequestMeta = {}): Promise<void> {
  requirePermission(actor, "kpi.evidence.manage_own");
  const [sub] = await db.select().from(kpiSubmissions).where(and(eq(kpiSubmissions.id, submissionId), isNull(kpiSubmissions.deletedAt))).limit(1);
  if (!sub || !actor.tutorId || sub.tutorId !== actor.tutorId) throw new NotFoundError();
  if (sub.status !== "draft" && sub.status !== "returned") throw new InvalidTransitionError(sub.status, "delete_file", [], "Yuborilgan dalildan fayl o'chirib bo'lmaydi");
  const [item] = await db
    .select({ id: kpiEvidenceItems.id })
    .from(kpiEvidenceItems)
    .where(and(eq(kpiEvidenceItems.submissionId, sub.id), eq(kpiEvidenceItems.fileId, fileId)))
    .limit(1);
  if (!item) throw new NotFoundError();
  await db.delete(kpiEvidenceItems).where(eq(kpiEvidenceItems.id, item.id));
  await db.update(files).set({ deletedAt: new Date() }).where(eq(files.id, fileId));
  await audit(actor, { action: "kpi.submission.file_delete", entity: "kpi_submission", entityId: sub.id, before: { fileId } }, meta);
}

export async function readStoredFile(f: { storageKey: string }): Promise<Buffer> {
  const full = path.join(uploadDir(), f.storageKey);
  if (!full.startsWith(uploadDir() + path.sep)) throw new NotFoundError();
  return readFile(full);
}
