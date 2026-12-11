/**
 * B3 · Tashrif fayllari (D-94, people-visits P5): foto (≤ 5, JPEG/PNG/WebP) va akt skani (≤ 3, PDF/JPEG/PNG).
 * Saqlash — K1 umumiy fayl infratuzilmasi (`storeFile`, `files`, `UPLOAD_DIR`), hajm ≤ `UPLOAD_MAX_BYTES` (route: `readFormDataLimited`).
 * Turi — magic bytes; rasmlar EXIF/GPS'dan tozalanadi (`image.ts`), `taken_at` tozalashdan oldin o'qiladi.
 * Yuklash/o'chirish — faqat muallif tyutor: foto 24 soat, akt 7 kun ichida (imzolangan skan keyin keladi).
 * Ko'rish — tashrif scope (`visits.read`) + `students.read_sensitive` scope; har ko'rish audit (`visit.photo.view` / `visit.act.view`).
 */
import "server-only";
import { and, asc, count, eq, isNull } from "drizzle-orm";
import { db } from "../../db/client";
import { files } from "../../db/schema/kpi-evidence";
import { VISIT_FILE_KINDS, visitFiles, type VisitFileKind } from "../../db/schema/visits";
import { ForbiddenError, NotFoundError, PayloadTooLargeError, UnsupportedMediaTypeError, ValidationError } from "../http/errors";
import { assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { readStoredFile, sniffMime, storeFile, uploadMaxBytes } from "../kpi/files";
import { hasPermission, requirePermission, resolveScope } from "../rbac";
import { sanitizeImage } from "./image";
import { assertEditable, loadVisitRow, VISIT_EDIT_WINDOW_MS } from "./service";

export const VISIT_FILE_LIMITS: Record<VisitFileKind, number> = { photo: 5, act: 3 };
export const VISIT_FILE_WINDOW_MS: Record<VisitFileKind, number> = { photo: VISIT_EDIT_WINDOW_MS, act: 7 * 24 * 3600_000 };
const MIMES: Record<VisitFileKind, string[]> = {
  photo: ["image/jpeg", "image/png", "image/webp"],
  act: ["application/pdf", "image/jpeg", "image/png"],
};
/** D-118: foto vaqti (`taken_at`) tashrif vaqtidan shuncha (har ikki tomonga) farq qilsa — "shubhali". */
export const PHOTO_SUSPICIOUS_MS = 48 * 3600_000;

export function isVisitFileKind(v: unknown): v is VisitFileKind {
  return typeof v === "string" && (VISIT_FILE_KINDS as readonly string[]).includes(v);
}

export type VisitFileDto = {
  id: string;
  kind: VisitFileKind;
  name: string;
  mime: string;
  size: number;
  takenAt: string | null;
  createdAt: string;
  /** D-118: foto `taken_at` tashrif vaqtidan > 48 soat farq qiladi (oldin yoki keyin) — "shubhali". */
  takenSuspicious: boolean;
};

export type VisitFilesView = {
  items: VisitFileDto[];
  /** Ko'rish/yuklab olish huquqi (`students.read_sensitive` scope). */
  canView: boolean;
  /** Muallif hozir qo'sha oladi (tur bo'yicha oyna va limit). */
  canAdd: Record<VisitFileKind, boolean>;
  /** Muallif hozir o'chira oladi (tur bo'yicha oyna). */
  canDelete: Record<VisitFileKind, boolean>;
  limits: Record<VisitFileKind, number>;
  maxBytes: number;
};

/** Talaba sezgir ma'lumoti (foto) scope'i: global / fakultet / o'z tashrifi (tyutor). */
function canViewSensitive(actor: Actor, v: { tutorId: unknown; facultyId: unknown }): boolean {
  if (!hasPermission(actor, "students.read_sensitive")) return false;
  const s = resolveScope(actor, "students.read_sensitive");
  if (s.kind === "all") return true;
  if (s.kind === "none") return false;
  if (s.self && actor.tutorId && v.tutorId === actor.tutorId) return true;
  return typeof v.facultyId === "string" && s.facultyIds.includes(v.facultyId);
}

const dto = (r: { id: string; kind: string; name: string; mime: string; size: number; takenAt: Date | null; createdAt: Date }, visitedAt: Date): VisitFileDto => ({
  id: r.id,
  kind: r.kind as VisitFileKind,
  name: r.name,
  mime: r.mime,
  size: r.size,
  takenAt: r.takenAt ? r.takenAt.toISOString() : null,
  createdAt: r.createdAt.toISOString(),
  takenSuspicious: r.kind === "photo" && !!r.takenAt && Math.abs(visitedAt.getTime() - r.takenAt.getTime()) > PHOTO_SUSPICIOUS_MS,
});

async function rowsOf(visitId: string) {
  return db
    .select({ id: files.id, kind: visitFiles.kind, name: files.originalName, mime: files.mime, size: files.sizeBytes, takenAt: visitFiles.takenAt, createdAt: visitFiles.createdAt })
    .from(visitFiles)
    .innerJoin(files, and(eq(files.id, visitFiles.fileId), isNull(files.deletedAt)))
    .where(eq(visitFiles.visitId, visitId))
    .orderBy(asc(visitFiles.createdAt));
}

function editableFor(actor: Actor, v: Parameters<typeof assertEditable>[1], kind: VisitFileKind, now: Date): boolean {
  try {
    assertEditable(actor, v, now, VISIT_FILE_WINDOW_MS[kind]);
    return true;
  } catch {
    return false;
  }
}

export async function listVisitFiles(actor: Actor, visitId: string, now = new Date()): Promise<VisitFilesView> {
  requirePermission(actor, "visits.read");
  const v = await loadVisitRow(actor, visitId);
  const items = (await rowsOf(v.id as string)).map((r) => dto(r, v.visitedAt as Date));
  const n = (k: VisitFileKind) => items.filter((x) => x.kind === k).length;
  const canDelete = Object.fromEntries(VISIT_FILE_KINDS.map((k) => [k, hasPermission(actor, "visits.create") && editableFor(actor, v, k, now)])) as Record<VisitFileKind, boolean>;
  const canAdd = Object.fromEntries(VISIT_FILE_KINDS.map((k) => [k, canDelete[k] && n(k) < VISIT_FILE_LIMITS[k]])) as Record<VisitFileKind, boolean>;
  return { items, canView: canViewSensitive(actor, v), canAdd, canDelete, limits: VISIT_FILE_LIMITS, maxBytes: uploadMaxBytes() };
}

/**
 * `clientTakenAt` — D-118: klient rasmni canvas bilan kichraytirganda EXIF yo'qoladi; brauzer ASL fayl EXIF `DateTimeOriginal`
 * ini o'qib yuboradi. Faqat fayldagi EXIF vaqti bo'lmasa ishlatiladi (ishonch darajasi EXIF bilan bir xil — ikkalasi ham klientdan).
 */
export async function uploadVisitFile(
  actor: Actor,
  visitId: string,
  kind: VisitFileKind,
  file: File,
  meta: RequestMeta = {},
  now = new Date(),
  clientTakenAt: Date | null = null,
): Promise<VisitFileDto & { duplicate: boolean }> {
  requirePermission(actor, "visits.create");
  if (!isVisitFileKind(kind)) throw new ValidationError(undefined, { kind: "photo | act" });
  const v = await loadVisitRow(actor, visitId);
  assertEditable(actor, v, now, VISIT_FILE_WINDOW_MS[kind]);
  const [{ n }] = await db
    .select({ n: count() })
    .from(visitFiles)
    .innerJoin(files, and(eq(files.id, visitFiles.fileId), isNull(files.deletedAt)))
    .where(and(eq(visitFiles.visitId, v.id as string), eq(visitFiles.kind, kind)));
  const limit = VISIT_FILE_LIMITS[kind];
  if (n >= limit) throw new ValidationError(`Ko'pi bilan ${limit} ta ${kind === "photo" ? "foto" : "akt fayli"}`, { file: `Ko'pi bilan ${limit} ta` });
  const max = uploadMaxBytes();
  if (file.size > max) throw new PayloadTooLargeError(`Fayl ${Math.round(max / 1024 / 1024)} MB dan katta`);
  if (file.size === 0) throw new ValidationError("Fayl bo'sh", { file: "Fayl bo'sh" });
  const raw = new Uint8Array(await file.arrayBuffer());
  const mime = sniffMime(raw, file.name);
  if (!mime || !MIMES[kind].includes(mime)) {
    throw new UnsupportedMediaTypeError(kind === "photo" ? "Foto faqat JPG, PNG yoki WebP bo'lishi kerak" : "Akt faqat PDF, JPG yoki PNG bo'lishi kerak");
  }
  const clean = sanitizeImage(raw, mime);
  if (!clean) throw new UnsupportedMediaTypeError("Rasm fayli buzilgan — boshqa fayl tanlang");
  const declared = kind === "photo" && clientTakenAt && !Number.isNaN(clientTakenAt.getTime()) && clientTakenAt.getTime() <= now.getTime() + 5 * 60_000 ? clientTakenAt : null;
  const takenAt = clean.takenAt ?? declared;
  const stored = await storeFile(actor, clean.buf, file.name, mime, "visits");
  const [vf] = await db
    .insert(visitFiles)
    .values({ visitId: v.id as string, fileId: stored.id, kind, takenAt })
    .returning({ createdAt: visitFiles.createdAt });
  await audit(
    actor,
    { action: "visit.file.add", entity: "visit", entityId: v.id as string, facultyId: (v.facultyId as string | null) ?? null, after: { fileId: stored.id, kind, mime, size: stored.size, takenAt: takenAt?.toISOString() ?? null, takenAtSource: clean.takenAt ? "exif" : declared ? "client" : null } },
    meta,
  );
  return { ...dto({ id: stored.id, kind, name: stored.name, mime, size: stored.size, takenAt, createdAt: vf.createdAt }, v.visitedAt as Date), duplicate: stored.duplicate };
}

async function fileOf(visitId: string, fileId: string) {
  const fid = assertUuid(fileId);
  const [r] = await db
    .select({ f: files, kind: visitFiles.kind })
    .from(visitFiles)
    .innerJoin(files, and(eq(files.id, visitFiles.fileId), isNull(files.deletedAt)))
    .where(and(eq(visitFiles.visitId, visitId), eq(visitFiles.fileId, fid)))
    .limit(1);
  if (!r) throw new NotFoundError();
  return r;
}

export async function deleteVisitFile(actor: Actor, visitId: string, fileId: string, meta: RequestMeta = {}, now = new Date()): Promise<void> {
  requirePermission(actor, "visits.create");
  const v = await loadVisitRow(actor, visitId);
  const r = await fileOf(v.id as string, fileId);
  assertEditable(actor, v, now, VISIT_FILE_WINDOW_MS[r.kind as VisitFileKind]);
  await db.delete(visitFiles).where(eq(visitFiles.fileId, r.f.id));
  await db.update(files).set({ deletedAt: now }).where(eq(files.id, r.f.id));
  await audit(actor, { action: "visit.file.delete", entity: "visit", entityId: v.id as string, facultyId: (v.facultyId as string | null) ?? null, before: { fileId: r.f.id, kind: r.kind } }, meta);
}

/** Ko'rish: tashrif scope + sezgir ma'lumot scope; audit majburiy. Yo'q/scope tashqarisi → 404, sezgir huquq yo'q → 403. */
export async function readVisitFile(actor: Actor, visitId: string, fileId: string, meta: RequestMeta = {}) {
  requirePermission(actor, "visits.read");
  const v = await loadVisitRow(actor, visitId);
  const r = await fileOf(v.id as string, fileId);
  if (!canViewSensitive(actor, v)) throw new ForbiddenError("Tashrif fayllarini ko'rish huquqi yo'q");
  const buf = await readStoredFile(r.f);
  await audit(actor, { action: r.kind === "photo" ? "visit.photo.view" : "visit.act.view", entity: "visit", entityId: v.id as string, facultyId: (v.facultyId as string | null) ?? null, after: { fileId: r.f.id } }, meta);
  return { file: r.f, buf };
}
