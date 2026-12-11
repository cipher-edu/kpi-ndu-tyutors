/**
 * B3 · Tashrif fayllari (D-94, people-visits P5): foto (≤ 5, JPEG/PNG/WebP) va akt skani (≤ 3, PDF/JPEG/PNG).
 * Saqlash — K1 umumiy fayl infratuzilmasi (`storeFile`, `files`, `UPLOAD_DIR`), hajm ≤ `UPLOAD_MAX_BYTES` (route: `readFormDataLimited`).
 * Turi — magic bytes; rasmlar EXIF/GPS'dan tozalanadi (`image.ts`), `taken_at` tozalashdan oldin o'qiladi.
 * D-119: foto FAQAT jonli kameradan (`source=live_camera`, `capturedAt` oynasi, bir martalik capture token — `capture.ts`).
 * Yuklash/o'chirish — faqat muallif tyutor: foto 24 soat, akt 7 kun ichida (imzolangan skan keyin keladi).
 * Ko'rish — tashrif scope (`visits.read`) + `students.read_sensitive` scope; har ko'rish audit (`visit.photo.view` / `visit.act.view`).
 */
import "server-only";
import { and, asc, count, eq, inArray, isNull, notInArray } from "drizzle-orm";
import { db } from "../../db/client";
import { files } from "../../db/schema/kpi-evidence";
import { VISIT_FILE_KINDS, visitFiles, visits, type VisitFileKind } from "../../db/schema/visits";
import { ConflictError, ForbiddenError, NotFoundError, PayloadTooLargeError, UnsupportedMediaTypeError, ValidationError } from "../http/errors";
import { assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { readStoredFile, sniffMime, storeFile, uploadMaxBytes } from "../kpi/files";
import { hasPermission, requirePermission, resolveScope } from "../rbac";
import { checkPhotoCapture, distanceM, PHOTO_SOURCE_LIVE, type PhotoCaptureInput } from "./capture";
import { sanitizeImage } from "./image";
import { autoReviewVisits } from "./review";
import { VISIT_EDIT_WINDOW_MS } from "./constants";
import { assertEditable, loadVisitRow } from "./service";
import { visitDeleteBlock } from "../trash/rules";

/** D-120: xonadon tashrifi qatorlari (fayllar bitta marta saqlanadi va hammasiga bog'lanadi). Yolg'iz → [id]. */
async function householdIds(v: { id: unknown; householdId?: unknown }): Promise<string[]> {
  if (!v.householdId) return [v.id as string];
  const rows = await db
    .select({ id: visits.id })
    .from(visits)
    .where(and(eq(visits.householdId, v.householdId as string), isNull(visits.deletedAt)));
  return rows.length ? rows.map((r) => r.id) : [v.id as string];
}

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
  /** D-119: `live_camera` — ilova ichidagi jonli kamera; eski yozuvlarda null. */
  source: string | null;
  /** D-119: suratga olish paytidagi GPS aniqligi (m) va tashrif nuqtasigacha masofa (m); koordinata o'zi qaytarilmaydi. */
  captureAccuracyM: number | null;
  captureDistanceM: number | null;
  /** D-119: `photo_far` (> 300 m), `photo_no_gps` — "shubhali", rad emas. */
  captureFlags: string[];
};

export type VisitFilesView = {
  items: VisitFileDto[];
  /** Ko'rish/yuklab olish huquqi (`students.read_sensitive` scope). */
  canView: boolean;
  /** Muallif hozir qo'sha oladi (tur bo'yicha oyna va limit). */
  canAdd: Record<VisitFileKind, boolean>;
  /** Muallif hozir o'chira oladi (tur bo'yicha oyna). */
  canDelete: Record<VisitFileKind, boolean>;
  /** D-128: muallif uchun o'chirish taqiqi izohi (tasdiqlangan/rad etilgan tashrif); taqiq yo'q → null. */
  deleteBlocked: string | null;
  limits: Record<VisitFileKind, number>;
  maxBytes: number;
};

/** Talaba sezgir ma'lumoti (foto) scope'i: global / fakultet / o'z tashrifi (tyutor). */
export function canViewSensitive(actor: Actor, v: { tutorId: unknown; facultyId: unknown }): boolean {
  if (!hasPermission(actor, "students.read_sensitive")) return false;
  const s = resolveScope(actor, "students.read_sensitive");
  if (s.kind === "all") return true;
  if (s.kind === "none") return false;
  if (s.self && actor.tutorId && v.tutorId === actor.tutorId) return true;
  return typeof v.facultyId === "string" && s.facultyIds.includes(v.facultyId);
}

type FileRow = {
  id: string;
  kind: string;
  name: string;
  mime: string;
  size: number;
  takenAt: Date | null;
  createdAt: Date;
  source: string | null;
  captureLat: number | null;
  captureLng: number | null;
  captureAccuracyM: number | null;
  captureFlags: string[] | null;
};
type VisitRef = { visitedAt: unknown; geoLat?: unknown; geoLng?: unknown };

const visitGeo = (v: VisitRef): { lat: number; lng: number } | null =>
  v.geoLat != null && v.geoLng != null ? { lat: Number(v.geoLat), lng: Number(v.geoLng) } : null;

const dto = (r: FileRow, v: VisitRef): VisitFileDto => {
  const vg = visitGeo(v);
  const cg = r.captureLat != null && r.captureLng != null ? { lat: Number(r.captureLat), lng: Number(r.captureLng) } : null;
  return {
    id: r.id,
    kind: r.kind as VisitFileKind,
    name: r.name,
    mime: r.mime,
    size: r.size,
    takenAt: r.takenAt ? r.takenAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    takenSuspicious: r.kind === "photo" && !!r.takenAt && Math.abs((v.visitedAt as Date).getTime() - r.takenAt.getTime()) > PHOTO_SUSPICIOUS_MS,
    source: r.source,
    captureAccuracyM: r.captureAccuracyM,
    captureDistanceM: vg && cg ? Math.round(distanceM(cg, vg)) : null,
    captureFlags: r.captureFlags ?? [],
  };
};

async function rowsOf(visitId: string): Promise<FileRow[]> {
  return db
    .select({
      id: files.id,
      kind: visitFiles.kind,
      name: files.originalName,
      mime: files.mime,
      size: files.sizeBytes,
      takenAt: visitFiles.takenAt,
      createdAt: visitFiles.createdAt,
      source: visitFiles.source,
      captureLat: visitFiles.captureLat,
      captureLng: visitFiles.captureLng,
      captureAccuracyM: visitFiles.captureAccuracyM,
      captureFlags: visitFiles.captureFlags,
    })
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
  const items = (await rowsOf(v.id as string)).map((r) => dto(r, v));
  const n = (k: VisitFileKind) => items.filter((x) => x.kind === k).length;
  const editable = Object.fromEntries(VISIT_FILE_KINDS.map((k) => [k, hasPermission(actor, "visits.create") && editableFor(actor, v, k, now)])) as Record<VisitFileKind, boolean>;
  // D-128: tasdiqlangan/rad etilgan tashrif (xonadonda — biror qatori) fayllari o'chirilmaydi.
  const fam = await householdIds(v);
  const deleteBlocked = visitDeleteBlock((await db.select({ s: visits.reviewStatus }).from(visits).where(inArray(visits.id, fam))).map((x) => x.s));
  const canDelete = Object.fromEntries(VISIT_FILE_KINDS.map((k) => [k, editable[k] && !deleteBlocked])) as Record<VisitFileKind, boolean>;
  const canAdd = Object.fromEntries(VISIT_FILE_KINDS.map((k) => [k, editable[k] && n(k) < VISIT_FILE_LIMITS[k]])) as Record<VisitFileKind, boolean>;
  return { items, canView: canViewSensitive(actor, v), canAdd, canDelete, deleteBlocked: Object.values(editable).some(Boolean) ? deleteBlocked : null, limits: VISIT_FILE_LIMITS, maxBytes: uploadMaxBytes() };
}

/**
 * D-119: `kind=photo` → `capture` majburiy (`source=live_camera`, `capturedAt` oynasi, bir martalik token — `capture.ts`);
 * `taken_at` = suratga olish momenti (canvas JPEG'da EXIF yo'q). Surat GPS'i > 300 m → `photo_far` belgisi (rad emas).
 * Akt — fayldan (ixtiyoriy hujjat, "surat" hisoblanmaydi, `photo_required`ni qanoatlantirmaydi).
 */
export async function uploadVisitFile(
  actor: Actor,
  visitId: string,
  kind: VisitFileKind,
  file: File,
  meta: RequestMeta = {},
  now = new Date(),
  capture: PhotoCaptureInput | null = null,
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
  const cap =
    kind === "photo"
      ? checkPhotoCapture(capture, { userId: actor.userId, visit: { id: v.id as string, createdAt: v.createdAt as Date, geo: visitGeo(v), offlineRecordedAt: (v.offlineRecordedAt as Date | null) ?? null }, now })
      : null;
  const family = await householdIds(v);
  if (cap) {
    // Bir martalik: shu nonce boshqa tashrifda (shu xonadondan tashqari) ishlatilgan bo'lsa — rad.
    const [used] = await db
      .select({ id: visitFiles.id })
      .from(visitFiles)
      .where(and(eq(visitFiles.captureNonce, cap.nonce), notInArray(visitFiles.visitId, family)))
      .limit(1);
    if (used) throw new ValidationError("Surat sessiyasi boshqa tashrifda ishlatilgan — sahifani yangilang va suratni qayta oling", { captureToken: "Qayta ishlatilgan" });
  }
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
  const takenAt = cap ? cap.capturedAt : null;
  const row = {
    source: cap ? PHOTO_SOURCE_LIVE : null,
    captureLat: cap?.gps?.lat ?? null,
    captureLng: cap?.gps?.lng ?? null,
    captureAccuracyM: cap?.gps?.accuracyM ?? null,
    captureFlags: cap ? cap.flags : null,
  };
  const stored = await storeFile(actor, clean.buf, file.name, mime, "visits");
  const [vf] = await db
    .insert(visitFiles)
    .values({ visitId: v.id as string, fileId: stored.id, kind, takenAt, ...row, captureNonce: cap?.nonce ?? null })
    .returning({ createdAt: visitFiles.createdAt });
  // D-120: xonadon — shu fayl (bitta nusxa) qolgan qatorlarga ham bog'lanadi.
  const siblings = family.filter((id) => id !== v.id);
  if (siblings.length) {
    await db
      .insert(visitFiles)
      .values(siblings.map((id) => ({ visitId: id, fileId: stored.id, kind, takenAt, ...row, captureNonce: cap?.nonce ?? null })))
      .onConflictDoNothing();
  }
  if (kind === "photo") await autoReviewVisits(family, now);
  await audit(
    actor,
    {
      action: "visit.file.add",
      entity: "visit",
      entityId: v.id as string,
      facultyId: (v.facultyId as string | null) ?? null,
      after: { fileId: stored.id, kind, mime, size: stored.size, takenAt: takenAt?.toISOString() ?? null, source: row.source, captureFlags: row.captureFlags, captureDistanceM: cap?.distanceM ?? null },
    },
    meta,
  );
  return { ...dto({ id: stored.id, kind, name: stored.name, mime, size: stored.size, takenAt, createdAt: vf.createdAt, ...row }, v), duplicate: stored.duplicate };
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

/**
 * D-128: fayl savatga tushadi — `visit_files` bog'lanishi SAQLANADI (tiklash uchun), `files.deleted_at/by/reason` belgilanadi;
 * barcha o'qishlar `files.deleted_at is null` bilan filtrlaydi. Tasdiqlangan/rad etilgan tashrif (xonadonda — biror qatori) fayli
 * o'chirilmaydi (409).
 */
export async function deleteVisitFile(actor: Actor, visitId: string, fileId: string, meta: RequestMeta = {}, now = new Date(), reason: string | null = null): Promise<void> {
  requirePermission(actor, "visits.create");
  const v = await loadVisitRow(actor, visitId);
  const r = await fileOf(v.id as string, fileId);
  assertEditable(actor, v, now, VISIT_FILE_WINDOW_MS[r.kind as VisitFileKind]);
  const family = await householdIds(v);
  const st = await db.select({ s: visits.reviewStatus }).from(visits).where(inArray(visits.id, family));
  const locked = visitDeleteBlock(st.map((x) => x.s));
  if (locked) throw new ConflictError(locked, { reason: "decided" });
  // D-120: xonadonda fayl barcha qatorlardan ko'rinmay qoladi (bitta nusxa — `files` qatori).
  const note = (reason ?? "").trim().slice(0, 500) || null;
  await db.update(files).set({ deletedAt: now, deletedBy: actor.userId, deletedReason: note }).where(and(eq(files.id, r.f.id), isNull(files.deletedAt)));
  if (r.kind === "photo") await autoReviewVisits(family, now);
  await audit(actor, { action: "visit.file.delete", entity: "visit", entityId: v.id as string, facultyId: (v.facultyId as string | null) ?? null, before: { fileId: r.f.id, kind: r.kind }, after: { trash: true, reason: note } }, meta);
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
