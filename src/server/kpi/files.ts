/**
 * K1 · Dalil fayllari (ARCH §12): allowlist magic bytes (PDF/JPEG/PNG/WebP/DOCX/XLSX), D-129: ≤ 2 MB (va `UPLOAD_MAX_BYTES`),
 * yozuvga ≤ 5 fayl (e'tirozga ≤ 5), `UPLOAD_DIR` (public'dan tashqari, standart `.data/uploads`), uuid nom, sha256.
 * ClamAV ulanmagan → `scan_status = skipped` (rost holat). Berish faqat `GET /api/v1/files/:id` (scope zanjiri).
 */
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, count, eq, isNull, ne } from "drizzle-orm";
import { db } from "../../db/client";
import { files, kpiEvidenceItems, kpiSubmissions } from "../../db/schema/kpi-evidence";
import { ConflictError, ForbiddenError, NotFoundError, PayloadTooLargeError, UnsupportedMediaTypeError, ValidationError } from "../http/errors";
import { audit, type Actor, type RequestMeta } from "../http/service";
import { isFeatureEnabled } from "../settings";
import { requirePermission } from "../rbac";
import { submissionDeleteBlock } from "../trash/rules";
import { itemEntryAliveSql } from "./submissions";
import { checkFile, FILE_TITLE_MAX, fileTitle, fileTooLargeMessage, MAX_FILES_PER_APPEAL } from "./evidence-rules";
import { getEvidenceFileLimits } from "./evidence-settings";

/**
 * D-129 (foydalanuvchi talabi, 2026-12-11; 1b120a2 o'rniga): dalil — yozuvlar, yozuvga 1–5 fayl, har fayl ≤ 2 MB,
 * fayl sarlavhasi ixtiyoriy (standart — asl nom). Qiymatlar `./evidence-rules` da (klient bilan umumiy).
 * `MAX_FILES_PER_SUBMISSION` — e'tiroz (yozuvsiz) uchun, eski import nomi saqlangan.
 */
export { EVIDENCE_MAX_BYTES, MAX_FILES_PER_ENTRY } from "./evidence-rules";
export const MAX_FILES_PER_SUBMISSION = MAX_FILES_PER_APPEAL;
export const FILE_NOTE_MIN = 0;
export const FILE_NOTE_MAX = FILE_TITLE_MAX;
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

/**
 * D-129: fayl YOZUVGA biriktiriladi (`entryId` majburiy). Faqat o'z `draft`/`returned` dalili; davr `open` (returned — `review` ham).
 * Yozuvga ≤ 5 faol fayl, fayl ≤ 2 MB, tur — magic bytes; `title` ixtiyoriy (bo'sh → asl fayl nomi) → `text_value`.
 */
export async function uploadEvidenceFile(actor: Actor, submissionId: string, file: File, meta: RequestMeta = {}, title?: string | null, entryId?: string | null): Promise<UploadResult & { entryId: string }> {
  requirePermission(actor, "kpi.evidence.manage_own");
  if (!(await isFeatureEnabled("kpi.tutor_upload"))) throw new ForbiddenError("Dalil yuklash vaqtincha o'chirilgan", "feature_disabled");
  const { ownEditableSubmission, entryForUpload } = await import("./entries");
  const ctx = await ownEditableSubmission(actor, submissionId);
  const entry = await entryForUpload(ctx.row.id, entryId);
  // D-131: yozuvga fayl soni — sozlama (1–5); kamaytirilsa mavjud fayllar saqlanadi, faqat yangisi bloklanadi.
  const { filesPerEntry } = await getEvidenceFileLimits();
  if (entry.fileCount >= filesPerEntry) throw new ValidationError(`Yozuvga ko'pi bilan ${filesPerEntry} ta fayl`, { file: `Ko'pi bilan ${filesPerEntry} ta fayl` });
  const { buf, mime } = await checkedBytes(file);
  const label = fileTitle(title, file.name);
  const f = await storeFile(actor, buf, file.name, mime, "kpi");
  await db.insert(kpiEvidenceItems).values({ submissionId: ctx.row.id, entryId: entry.id, kind: "file", fileId: f.id, textValue: label });
  await db.update(kpiSubmissions).set({ updatedAt: new Date() }).where(eq(kpiSubmissions.id, ctx.row.id));
  await audit(actor, { action: "kpi.submission.file_add", entity: "kpi_submission", entityId: ctx.row.id, after: { fileId: f.id, entryId: entry.id, mime, size: buf.length, title: label } }, meta);
  return { ...f, entryId: entry.id };
}

/** Umumiy fayl tekshiruvi (dalil va e'tiroz): bo'sh, ≤ sozlama (≤ 2 MB) (va `UPLOAD_MAX_BYTES`), magic bytes. */
export async function checkedBytes(file: File): Promise<{ buf: Uint8Array; mime: string }> {
  // D-131: fayl hajmi — sozlama (0.5–2 MB), 2 MB dan oshmaydi.
  const { maxBytes, maxMb } = await getEvidenceFileLimits();
  if (file.size > Math.min(maxBytes, uploadMaxBytes())) throw new PayloadTooLargeError(fileTooLargeMessage(maxMb));
  const c = checkFile({ name: file.name, size: file.size, type: file.type }, maxBytes);
  if (!c.ok && c.code === "empty") throw new ValidationError("Fayl bo'sh", { file: "Fayl bo'sh" });
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf.length > maxBytes) throw new PayloadTooLargeError(fileTooLargeMessage(maxMb));
  const mime = sniffMime(buf, file.name);
  if (!mime) throw new UnsupportedMediaTypeError("Fayl turi qo'llab-quvvatlanmaydi (PDF, JPG, PNG, WebP, DOCX, XLSX)");
  return { buf, mime };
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

/**
 * D-128: fayl savatga — `kpi_evidence_items` qatori SAQLANADI, `files.deleted_at/by/reason` belgilanadi (o'qishlar filtrlaydi).
 * Tasdiqlangan/rad etilgan dalil yoki yakunlangan davr — 409 (`submissionDeleteBlock`).
 */
export async function deleteEvidenceFile(actor: Actor, submissionId: string, fileId: string, meta: RequestMeta = {}, reason: string | null = null): Promise<void> {
  requirePermission(actor, "kpi.evidence.manage_own");
  const [sub] = await db.select().from(kpiSubmissions).where(and(eq(kpiSubmissions.id, submissionId), isNull(kpiSubmissions.deletedAt))).limit(1);
  if (!sub || !actor.tutorId || sub.tutorId !== actor.tutorId) throw new NotFoundError();
  const { kpiPeriods } = await import("../../db/schema/kpi");
  const [p] = await db.select({ status: kpiPeriods.status }).from(kpiPeriods).where(eq(kpiPeriods.id, sub.periodId)).limit(1);
  const blocked = submissionDeleteBlock(sub.status, p?.status);
  if (blocked) throw new ConflictError(blocked, { reason: "locked", status: sub.status });
  if (!p || !(p.status === "open" || (p.status === "review" && sub.status === "returned"))) throw new ForbiddenError("Topshirish muddati tugagan — faylni o'chirib bo'lmaydi", "period_closed");
  const [item] = await db
    .select({ id: kpiEvidenceItems.id })
    .from(kpiEvidenceItems)
    .innerJoin(files, and(eq(files.id, kpiEvidenceItems.fileId), isNull(files.deletedAt)))
    .where(and(eq(kpiEvidenceItems.submissionId, sub.id), eq(kpiEvidenceItems.fileId, fileId), itemEntryAliveSql('"kpi_evidence_items"')))
    .limit(1);
  if (!item) throw new NotFoundError();
  const note = (reason ?? "").trim().slice(0, 500) || null;
  await db.update(files).set({ deletedAt: new Date(), deletedBy: actor.userId, deletedReason: note }).where(eq(files.id, fileId));
  await audit(actor, { action: "kpi.submission.file_delete", entity: "kpi_submission", entityId: sub.id, before: { fileId }, after: { trash: true, reason: note } }, meta);
}

/** D-128: savatdan butunlay o'chirishda diskdagi faylni olib tashlash (yo'l `UPLOAD_DIR` ichida bo'lsa). */
export async function removeStoredFile(f: { storageKey: string }): Promise<void> {
  const full = path.join(uploadDir(), f.storageKey);
  if (!full.startsWith(uploadDir() + path.sep)) return;
  await unlink(full).catch(() => undefined);
}

export async function readStoredFile(f: { storageKey: string }): Promise<Buffer> {
  const full = path.join(uploadDir(), f.storageKey);
  if (!full.startsWith(uploadDir() + path.sep)) throw new NotFoundError();
  return readFile(full);
}
