/**
 * D-120 · Tashrif normalari (admin sozlaydi): kategoriyalar, kategoriya × chorak matritsasi, ball va avto-qabul sozlamalari,
 * talaba hududi (ERP qo'lda belgisi). Hisob (sof) — `norms-calc.ts`.
 *
 *  - Sozlamalar `app_settings`: `visits.norms` = { resolve, fullThresholdPct, zeroNorm }, `visits.review` = avto-qabul,
 *    `visits.far_km` (mavjud D-94 kaliti — "uzoq" chegarasi, avto-qabulda ham shu).
 *  - Choraklar — `kpi_periods` (kind=quarter). Yopilgan/arxiv chorak normalari O'ZGARMAYDI (qulf). Har o'zgarish — audit.
 *  - Ruxsat: `settings.manage` yoki `kpi.models.manage` (superadmin/admin).
 */
import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { kpiPeriods } from "../../db/schema/kpi";
import { classifiers } from "../../db/schema/org";
import { appSettings } from "../../db/schema/settings";
import { students } from "../../db/schema/students";
import { studentZones, visitNormCategories, visitNorms, type VisitNormMatch } from "../../db/schema/visits";
import { ForbiddenError, NotFoundError, PeriodClosedError, ValidationError } from "../http/errors";
import { audit, type Actor, type RequestMeta } from "../http/service";
import { hasPermission, requirePermission, resolveScope } from "../rbac";
import { AUTO_APPROVE_DEFAULTS, normFulfillment, resolveStudentNorm, countedVisits, type AutoApproveSettings, type NormCategory, type NormCell, type NormResolveMode } from "./norms-calc";
import { clearVisitSettingsCache, visitFarKm } from "./service";

export const LIVING_STATUS_CLASSIFIER = "h_student_living_status";
export const ACCOMMODATION_CLASSIFIER = "h_accommodation";

/* ───────────────────────── Sozlamalar ───────────────────────── */

export type VisitNormSettings = {
  /** Talaba bir nechta kategoriyaga tushsa: `max` — eng katta norma (standart), `priority` — eng yuqori ustuvorlik. */
  resolve: NormResolveMode;
  /** To'liq ball chegarasi, % (standart 80): ball = max × min(1, bajarilish / chegara). */
  fullThresholdPct: number;
  /** Σ norma = 0: `na` — "qo'llanilmaydi" (standart, ball berilmaydi, izoh bilan), `full` — to'liq ball. */
  zeroNorm: "na" | "full";
};
export const NORM_SETTINGS_DEFAULTS: VisitNormSettings = { resolve: "max", fullThresholdPct: 80, zeroNorm: "na" };

const NormSettingsInput = z
  .object({
    resolve: z.enum(["max", "priority"]),
    fullThresholdPct: z.number().int().min(1, "1–100").max(100, "1–100"),
    zeroNorm: z.enum(["na", "full"]),
  })
  .strict();
const ReviewSettingsInput = z
  .object({
    enabled: z.boolean(),
    maxAccuracyM: z.number().int().min(5, "5–1000 m").max(1000, "5–1000 m"),
    farKm: z.number().min(0.1, "0.1–100 km").max(100, "0.1–100 km"),
    noStudentGeo: z.enum(["pending", "approve"]),
    requirePhoto: z.boolean(),
    requireNoFlags: z.boolean(),
  })
  .strict();
export const VisitSettingsInput = z.object({ norms: NormSettingsInput, review: ReviewSettingsInput }).strict();
export type VisitSettingsInput = z.infer<typeof VisitSettingsInput>;

let normCache: { v: VisitNormSettings; at: number } | null = null;
let reviewCache: { v: Omit<AutoApproveSettings, "farKm">; at: number } | null = null;

async function readSetting(key: string): Promise<Record<string, unknown> | null> {
  try {
    const [r] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, key)).limit(1);
    return r?.value && typeof r.value === "object" ? (r.value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function getVisitNormSettings(): Promise<VisitNormSettings> {
  if (normCache && Date.now() - normCache.at < 60_000) return normCache.v;
  const raw = await readSetting("visits.norms");
  const p = NormSettingsInput.partial().safeParse(raw ?? {});
  const v = { ...NORM_SETTINGS_DEFAULTS, ...(p.success ? p.data : {}) };
  normCache = { v, at: Date.now() };
  return v;
}

export async function getAutoApproveSettings(): Promise<AutoApproveSettings> {
  if (!reviewCache || Date.now() - reviewCache.at >= 60_000) {
    const raw = await readSetting("visits.review");
    const p = ReviewSettingsInput.omit({ farKm: true }).partial().safeParse(raw ?? {});
    const { farKm: _f, ...base } = AUTO_APPROVE_DEFAULTS;
    void _f;
    reviewCache = { v: { ...base, ...(p.success ? p.data : {}) }, at: Date.now() };
  }
  return { ...reviewCache.v, farKm: await visitFarKm() };
}

export function clearNormSettingsCache(): void {
  normCache = null;
  reviewCache = null;
  clearVisitSettingsCache();
}

export function canManageNorms(actor: Actor): boolean {
  return hasPermission(actor, "settings.manage") || hasPermission(actor, "kpi.models.manage");
}
function needManage(actor: Actor): void {
  if (!canManageNorms(actor)) throw new ForbiddenError("Tashrif normalarini sozlash huquqi yo'q");
}

async function upsertSetting(key: string, value: unknown, userId: string): Promise<void> {
  await db
    .insert(appSettings)
    .values({ key, value, updatedBy: userId })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: userId, updatedAt: new Date() } });
}

export async function saveVisitSettings(actor: Actor, input: unknown, meta: RequestMeta = {}): Promise<void> {
  needManage(actor);
  const p = VisitSettingsInput.safeParse(input);
  if (!p.success) {
    const fields: Record<string, string> = {};
    for (const i of p.error.issues) fields[i.path.join(".")] ??= i.message;
    throw new ValidationError("Sozlamalarni tekshiring", fields);
  }
  const before = { norms: await getVisitNormSettings(), review: await getAutoApproveSettings() };
  const { farKm, ...review } = p.data.review;
  await upsertSetting("visits.norms", p.data.norms, actor.userId);
  await upsertSetting("visits.review", review, actor.userId);
  await upsertSetting("visits.far_km", { km: farKm }, actor.userId);
  clearNormSettingsCache();
  await audit(actor, { action: "visits.settings.update", entity: "app_settings", entityId: "visits.norms", before, after: p.data }, meta);
}

/* ───────────────────────── Klassifikatorlar ───────────────────────── */

export type CodeOption = { code: string; name: string };

export async function normCodeOptions(): Promise<{ accommodation: CodeOption[]; livingStatus: CodeOption[] }> {
  const rows = await db
    .select({ classifier: classifiers.classifier, code: classifiers.code, name: sql<string>`coalesce(${classifiers.name}->>'uz', ${classifiers.code})` })
    .from(classifiers)
    .where(inArray(classifiers.classifier, [ACCOMMODATION_CLASSIFIER, LIVING_STATUS_CLASSIFIER]))
    .orderBy(asc(classifiers.code));
  const pick = (c: string) => rows.filter((r) => r.classifier === c).map((r) => ({ code: r.code, name: r.name }));
  return { accommodation: pick(ACCOMMODATION_CLASSIFIER), livingStatus: pick(LIVING_STATUS_CLASSIFIER) };
}

/* ───────────────────────── Kategoriyalar ───────────────────────── */

export type NormCategoryDto = NormCategory & { active: boolean; version: number };

export async function listNormCategories(opts: { includeInactive?: boolean } = {}): Promise<NormCategoryDto[]> {
  const rows = await db
    .select()
    .from(visitNormCategories)
    .where(and(isNull(visitNormCategories.deletedAt), opts.includeInactive ? undefined : eq(visitNormCategories.active, true)))
    .orderBy(asc(visitNormCategories.sortOrder), asc(visitNormCategories.code));
  return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, sortOrder: r.sortOrder, match: r.match ?? {}, active: r.active, version: r.version }));
}

const CategoryInput = z
  .object({
    name: z.string().trim().min(2, "Kamida 2 belgi").max(80, "Ko'pi bilan 80 belgi"),
    accommodation: z.array(z.string().trim().min(1).max(16)).max(30).default([]),
    livingStatus: z.array(z.string().trim().min(1).max(16)).max(30).default([]),
    fallback: z.boolean().default(false),
    active: z.boolean().default(true),
  })
  .strict();
export type CategoryInput = z.input<typeof CategoryInput>;

async function parseCategory(input: unknown): Promise<{ name: string; match: VisitNormMatch; active: boolean }> {
  const p = CategoryInput.safeParse(input);
  if (!p.success) throw new ValidationError("Kategoriyani tekshiring", Object.fromEntries(p.error.issues.map((i) => [String(i.path[0] ?? "name"), i.message])));
  const opts = await normCodeOptions();
  const okAcc = new Set(opts.accommodation.map((o) => o.code));
  const okLiv = new Set(opts.livingStatus.map((o) => o.code));
  const acc = [...new Set(p.data.accommodation)];
  const liv = [...new Set(p.data.livingStatus)];
  if (acc.some((c) => !okAcc.has(c))) throw new ValidationError(undefined, { accommodation: "Turar joy turi kodi noto'g'ri" });
  if (liv.some((c) => !okLiv.has(c))) throw new ValidationError(undefined, { livingStatus: "Hudud kodi noto'g'ri" });
  if (!p.data.fallback && !acc.length && !liv.length) {
    throw new ValidationError("Kamida bitta turar joy turi yoki hudud tanlang (yoki \"qolganlar\" belgisini qo'ying)", { match: "Shart tanlanmagan" });
  }
  const match: VisitNormMatch = p.data.fallback ? { fallback: true } : { ...(acc.length ? { accommodation: acc } : {}), ...(liv.length ? { livingStatus: liv } : {}) };
  return { name: p.data.name, match, active: p.data.active };
}

export async function createNormCategory(actor: Actor, input: unknown, meta: RequestMeta = {}): Promise<{ id: string }> {
  needManage(actor);
  const c = await parseCategory(input);
  const [{ next }] = (await db.select({ next: sql<number>`coalesce(max(${visitNormCategories.sortOrder}), 0)::int + 1` }).from(visitNormCategories).where(isNull(visitNormCategories.deletedAt))) as [{ next: number }];
  const code = `c_${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
  const [row] = await db.insert(visitNormCategories).values({ code, name: c.name, match: c.match, active: c.active, sortOrder: next }).returning({ id: visitNormCategories.id });
  await audit(actor, { action: "visits.norm_category.create", entity: "visit_norm_category", entityId: row.id, after: { code, ...c } }, meta);
  return row;
}

async function categoryRow(id: string) {
  const [r] = await db
    .select()
    .from(visitNormCategories)
    .where(and(eq(visitNormCategories.id, id), isNull(visitNormCategories.deletedAt)))
    .limit(1);
  if (!r) throw new NotFoundError("Kategoriya topilmadi");
  return r;
}

export async function updateNormCategory(actor: Actor, id: string, input: unknown, meta: RequestMeta = {}): Promise<void> {
  needManage(actor);
  const cur = await categoryRow(id);
  const c = await parseCategory(input);
  await db.update(visitNormCategories).set({ name: c.name, match: c.match, active: c.active, version: sql`${visitNormCategories.version} + 1`, updatedAt: new Date() }).where(eq(visitNormCategories.id, id));
  await audit(actor, { action: "visits.norm_category.update", entity: "visit_norm_category", entityId: id, before: { name: cur.name, match: cur.match, active: cur.active }, after: c }, meta);
}

/** Yumshoq o'chirish: yopilgan choraklardagi normalar tarixda qoladi. */
export async function deleteNormCategory(actor: Actor, id: string, meta: RequestMeta = {}): Promise<void> {
  needManage(actor);
  const cur = await categoryRow(id);
  await db.update(visitNormCategories).set({ deletedAt: new Date(), active: false, version: sql`${visitNormCategories.version} + 1` }).where(eq(visitNormCategories.id, id));
  await audit(actor, { action: "visits.norm_category.delete", entity: "visit_norm_category", entityId: id, before: { code: cur.code, name: cur.name, match: cur.match } }, meta);
}

/** Ustuvorlik (tartib) — yuqoriga/pastga bir pog'ona. */
export async function moveNormCategory(actor: Actor, id: string, dir: "up" | "down", meta: RequestMeta = {}): Promise<void> {
  needManage(actor);
  const list = await listNormCategories({ includeInactive: true });
  const i = list.findIndex((c) => c.id === id);
  if (i < 0) throw new NotFoundError("Kategoriya topilmadi");
  const j = dir === "up" ? i - 1 : i + 1;
  if (j < 0 || j >= list.length) return;
  const order = list.map((c) => c.id);
  [order[i], order[j]] = [order[j], order[i]];
  await db.transaction(async (tx) => {
    for (let k = 0; k < order.length; k++) await tx.update(visitNormCategories).set({ sortOrder: k + 1 }).where(eq(visitNormCategories.id, order[k]));
  });
  await audit(actor, { action: "visits.norm_category.reorder", entity: "visit_norm_category", entityId: id, after: { dir, order: order.map((x) => list.find((c) => c.id === x)?.code) } }, meta);
}

/* ───────────────────────── Choraklar va matritsa ───────────────────────── */

export type QuarterDto = { id: string; name: string; startsOn: string; endsOn: string; status: string; locked: boolean; no: number };
export type NormYearDto = { key: string; name: string; quarters: QuarterDto[] };

export const LOCKED_PERIOD_STATUSES = ["closed", "archived"] as const;
const isLocked = (status: string) => (LOCKED_PERIOD_STATUSES as readonly string[]).includes(status);

/** O'quv yillari (kind=year davrlar yoki boshlanish sanasidan) va ularning 1..4-choraklari. */
export async function listNormYears(): Promise<NormYearDto[]> {
  const rows = await db
    .select({ id: kpiPeriods.id, name: kpiPeriods.name, kind: kpiPeriods.kind, parentId: kpiPeriods.parentId, startsOn: kpiPeriods.startsOn, endsOn: kpiPeriods.endsOn, status: kpiPeriods.status })
    .from(kpiPeriods)
    .where(isNull(kpiPeriods.deletedAt))
    .orderBy(asc(kpiPeriods.startsOn));
  const years = new Map(rows.filter((r) => r.kind === "year").map((r) => [r.id, r]));
  const out = new Map<string, NormYearDto>();
  for (const q of rows.filter((r) => r.kind === "quarter")) {
    const y = q.parentId ? years.get(q.parentId) : undefined;
    const [yy, mm] = q.startsOn.split("-").map(Number);
    const ey = mm >= 9 ? yy : yy - 1;
    const key = y ? y.id : `ey:${ey}`;
    const name = y ? y.name : `${ey}/${ey + 1} o'quv yili`;
    const cur = out.get(key) ?? { key, name, quarters: [] };
    cur.quarters.push({ id: q.id, name: q.name, startsOn: q.startsOn, endsOn: q.endsOn, status: q.status, locked: isLocked(q.status), no: 0 });
    out.set(key, cur);
  }
  const list = [...out.values()];
  for (const y of list) y.quarters.forEach((q, i) => (q.no = i + 1));
  return list.sort((a, b) => (b.quarters[0]?.startsOn ?? "").localeCompare(a.quarters[0]?.startsOn ?? ""));
}

export type NormMatrix = {
  year: NormYearDto | null;
  years: { key: string; name: string }[];
  categories: NormCategoryDto[];
  /** periodId → categoryId → katak (qator yo'q → saqlanmagan). */
  cells: Record<string, Record<string, NormCell>>;
};

/** Tanlangan yil (yo'q → bugungi sanani o'z ichiga olgan yoki eng yangi) matritsasi. */
export async function getNormMatrix(yearKey?: string | null, today = new Date().toISOString().slice(0, 10)): Promise<NormMatrix> {
  const years = await listNormYears();
  const year =
    years.find((y) => y.key === yearKey) ??
    years.find((y) => y.quarters.some((q) => q.startsOn <= today && q.endsOn >= today)) ??
    years[0] ??
    null;
  const categories = await listNormCategories({ includeInactive: true });
  const cells: NormMatrix["cells"] = {};
  if (year?.quarters.length) {
    const rows = await db.select().from(visitNorms).where(inArray(visitNorms.periodId, year.quarters.map((q) => q.id)));
    for (const r of rows) (cells[r.periodId] ??= {})[r.categoryId] = { count: r.requiredCount, offline: r.offlineRequired };
  }
  return { year, years: years.map((y) => ({ key: y.key, name: y.name })), categories, cells };
}

const CellInput = z
  .object({ categoryId: z.string().uuid(), periodId: z.string().uuid(), count: z.number().int().min(0, "0–10").max(10, "0–10"), offline: z.boolean() })
  .strict();
export const MatrixInput = z.array(CellInput).max(400);

/** Matritsani saqlash (faqat o'zgargan kataklar yoziladi). Yopilgan/arxiv chorak → 403 (`period_closed`). */
export async function saveNormMatrix(actor: Actor, input: unknown, meta: RequestMeta = {}): Promise<{ changed: number }> {
  needManage(actor);
  const p = MatrixInput.safeParse(input);
  if (!p.success) throw new ValidationError("Normalar 0 dan 10 gacha butun son bo'lishi kerak", { matrix: p.error.issues[0]?.message ?? "Noto'g'ri" });
  if (!p.data.length) return { changed: 0 };
  const pids = [...new Set(p.data.map((c) => c.periodId))];
  const cids = [...new Set(p.data.map((c) => c.categoryId))];
  const periods = await db.select({ id: kpiPeriods.id, kind: kpiPeriods.kind, status: kpiPeriods.status, name: kpiPeriods.name }).from(kpiPeriods).where(and(inArray(kpiPeriods.id, pids), isNull(kpiPeriods.deletedAt)));
  const pm = new Map(periods.map((x) => [x.id, x]));
  const cats = await db.select({ id: visitNormCategories.id }).from(visitNormCategories).where(and(inArray(visitNormCategories.id, cids), isNull(visitNormCategories.deletedAt)));
  const cm = new Set(cats.map((x) => x.id));
  const existing = await db.select().from(visitNorms).where(inArray(visitNorms.periodId, pids));
  const ex = new Map(existing.map((r) => [`${r.categoryId}:${r.periodId}`, r]));
  const changes: { categoryId: string; periodId: string; before: NormCell | null; after: NormCell }[] = [];
  for (const c of p.data) {
    const per = pm.get(c.periodId);
    if (!per || per.kind !== "quarter") throw new ValidationError("Chorak topilmadi", { matrix: "Chorak noto'g'ri" });
    if (!cm.has(c.categoryId)) throw new ValidationError("Kategoriya topilmadi", { matrix: "Kategoriya noto'g'ri" });
    const old = ex.get(`${c.categoryId}:${c.periodId}`);
    const offline = c.count > 0 ? c.offline : old?.offlineRequired ?? c.offline;
    if (old && old.requiredCount === c.count && old.offlineRequired === offline) continue;
    if (isLocked(per.status)) throw new PeriodClosedError(`"${per.name}" yopilgan — uning normalarini o'zgartirib bo'lmaydi`);
    changes.push({ categoryId: c.categoryId, periodId: c.periodId, before: old ? { count: old.requiredCount, offline: old.offlineRequired } : null, after: { count: c.count, offline } });
  }
  if (!changes.length) return { changed: 0 };
  await db.transaction(async (tx) => {
    for (const ch of changes) {
      await tx
        .insert(visitNorms)
        .values({ categoryId: ch.categoryId, periodId: ch.periodId, requiredCount: ch.after.count, offlineRequired: ch.after.offline, updatedBy: actor.userId })
        .onConflictDoUpdate({ target: [visitNorms.categoryId, visitNorms.periodId], set: { requiredCount: ch.after.count, offlineRequired: ch.after.offline, updatedBy: actor.userId, updatedAt: new Date() } });
    }
  });
  await audit(actor, { action: "visits.norms.update", entity: "visit_norms", entityId: pids.length === 1 ? pids[0] : null, after: { changes } }, meta);
  return { changed: changes.length };
}

/* ───────────────────────── Talaba hududi ───────────────────────── */

export function canSetZone(actor: Actor): boolean {
  return hasPermission(actor, "settings.manage");
}

/** Talaba(lar)ga hudud (ERP) belgilash; `code=null` → ERP belgisi olib tashlanadi (HEMIS qiymati amal qiladi). */
export async function setStudentZones(actor: Actor, studentIds: string[], code: string | null, meta: RequestMeta = {}): Promise<{ updated: number }> {
  requirePermission(actor, "settings.manage");
  const ids = [...new Set(studentIds)].filter((x) => z.string().uuid().safeParse(x).success);
  if (!ids.length) throw new ValidationError("Talaba tanlanmagan", { studentIds: "Kamida bitta talabani belgilang" });
  if (ids.length > 2000) throw new ValidationError("Bir martada ko'pi bilan 2000 talaba", { studentIds: "Juda ko'p" });
  if (code !== null) {
    const opts = await normCodeOptions();
    if (!opts.livingStatus.some((o) => o.code === code)) throw new ValidationError("Hudud noto'g'ri", { code: "Hudud noto'g'ri" });
  }
  const s = resolveScope(actor, "students.read");
  const found = await db
    .select({ id: students.id, facultyId: students.facultyId })
    .from(students)
    .where(and(inArray(students.id, ids), s.kind === "all" ? undefined : s.kind === "none" ? sql`false` : s.facultyIds.length ? inArray(students.facultyId, s.facultyIds) : sql`false`));
  if (!found.length) throw new NotFoundError("Talabalar topilmadi");
  const fid = found.map((f) => f.id);
  if (code === null) await db.delete(studentZones).where(inArray(studentZones.studentId, fid));
  else {
    await db
      .insert(studentZones)
      .values(fid.map((id) => ({ studentId: id, livingStatusCode: code, setBy: actor.userId })))
      .onConflictDoUpdate({ target: studentZones.studentId, set: { livingStatusCode: code, setBy: actor.userId, updatedAt: new Date() } });
  }
  await audit(actor, { action: "student.zone.set", entity: "student", entityId: fid.length === 1 ? fid[0] : null, after: { code, count: fid.length, studentIds: fid.slice(0, 50) } }, meta);
  return { updated: fid.length };
}

export type StudentZoneView = { hemisCode: string | null; erpCode: string | null; effective: string | null; options: CodeOption[] };

export async function studentZone(studentId: string): Promise<StudentZoneView> {
  const [r] = await db
    .select({ hemis: students.livingStatusCode, erp: studentZones.livingStatusCode })
    .from(students)
    .leftJoin(studentZones, eq(studentZones.studentId, students.id))
    .where(eq(students.id, studentId))
    .limit(1);
  const options = (await normCodeOptions()).livingStatus;
  return { hemisCode: r?.hemis ?? null, erpCode: r?.erp ?? null, effective: r?.erp ?? r?.hemis ?? null, options };
}

/* ───────────────────────── Hisob (KPI va progress) ───────────────────────── */

export type QuarterRef = { id: string; name: string; startsOn: string; endsOn: string };

/** `[startsOn, endsOn]` ichidagi choraklar (davr choragi — o'zi; yil — uning choraklari). */
export async function quartersWithin(startsOn: string, endsOn: string): Promise<QuarterRef[]> {
  return db
    .select({ id: kpiPeriods.id, name: kpiPeriods.name, startsOn: kpiPeriods.startsOn, endsOn: kpiPeriods.endsOn })
    .from(kpiPeriods)
    .where(and(isNull(kpiPeriods.deletedAt), eq(kpiPeriods.kind, "quarter"), sql`${kpiPeriods.startsOn} >= ${startsOn}::date`, sql`${kpiPeriods.endsOn} <= ${endsOn}::date`))
    .orderBy(asc(kpiPeriods.startsOn));
}

export type StudentNormRow = {
  tutorId: string;
  periodId: string;
  studentId: string;
  fullName: string;
  groupName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  norm: number;
  offline: boolean;
  approved: number;
  approvedOffline: number;
  pending: number;
  /** min(qabul, norma) — hisobga olingan. */
  counted: number;
};

type RawRow = { tutor_id: string; period_id: string; student_id: string; full_name: string; group_name: string | null; acc: string | null; living: string | null; approved: number; approved_offline: number; pending: number };

/** Tyutor(lar) × chorak(lar) talabalari: kategoriya, norma, qabul qilingan/kutilayotgan tashriflar (shu tyutorniki). */
export async function studentNormRows(tutorIds: string[], quarters: QuarterRef[]): Promise<{ rows: StudentNormRow[]; settings: VisitNormSettings }> {
  const settings = await getVisitNormSettings();
  if (!tutorIds.length || !quarters.length) return { rows: [], settings };
  const cats = await listNormCategories();
  const normRows = await db.select().from(visitNorms).where(inArray(visitNorms.periodId, quarters.map((q) => q.id)));
  const byPeriod = new Map<string, Map<string, NormCell>>();
  for (const r of normRows) {
    const m = byPeriod.get(r.periodId) ?? new Map<string, NormCell>();
    m.set(r.categoryId, { count: r.requiredCount, offline: r.offlineRequired });
    byPeriod.set(r.periodId, m);
  }
  const qv = sql.join(
    quarters.map((q) => sql`(${q.id}::uuid, ${q.startsOn}::date, ${q.endsOn}::date)`),
    sql`, `,
  );
  const tv = sql.join(
    tutorIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const res = await db.execute(sql`
    with q(id, starts, ends) as (values ${qv}),
    ts as (
      select distinct q.id period_id, t.tutor_id, t.student_id
        from q join tutor_students t on t.valid_from <= q.ends and (t.valid_to is null or t.valid_to >= q.starts)
       where t.tutor_id in (${tv})
    )
    select ts.tutor_id, ts.period_id, s.id student_id, s.full_name, g.name group_name, coalesce(sl.accommodation_code, s.accommodation_code) acc,
           coalesce(z.living_status_code, s.living_status_code) living,
           count(v.id) filter (where v.review_status = 'approved')::int approved,
           count(v.id) filter (where v.review_status = 'approved' and v.kind <> 'online')::int approved_offline,
           count(v.id) filter (where v.review_status = 'pending')::int pending
      from ts
      join q on q.id = ts.period_id
      join students s on s.id = ts.student_id
      left join groups g on g.id = s.group_id
      left join student_zones z on z.student_id = s.id
      left join student_living sl on sl.student_id = s.id -- D-125: ERP yashash turi ustun
      left join visits v on v.student_id = s.id and v.tutor_id = ts.tutor_id and v.deleted_at is null
           and v.visited_at >= (q.starts)::timestamp - interval '5 hours' and v.visited_at < (q.ends + 1)::timestamp - interval '5 hours'
     group by ts.tutor_id, ts.period_id, s.id, s.full_name, g.name, s.accommodation_code, sl.accommodation_code, z.living_status_code, s.living_status_code
  `);
  const raw = ((res as unknown as { rows?: RawRow[] }).rows ?? []) as RawRow[];
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const rows = raw.map<StudentNormRow>((r) => {
    const n = resolveStudentNorm(cats, byPeriod.get(r.period_id) ?? new Map(), { accommodation: r.acc, livingStatus: r.living }, settings.resolve);
    const base = { norm: n.count, offline: n.offline, approved: Number(r.approved), approvedOffline: Number(r.approved_offline) };
    return {
      tutorId: r.tutor_id,
      periodId: r.period_id,
      studentId: r.student_id,
      fullName: r.full_name,
      groupName: r.group_name,
      categoryId: n.categoryId,
      categoryName: n.categoryId ? (catName.get(n.categoryId) ?? null) : null,
      ...base,
      pending: Number(r.pending),
      counted: countedVisits(base),
    };
  });
  return { rows, settings };
}

export const NORM_METRIC = "visits.norm_fulfillment_pct";
/** Faol (nashr qilingan, o'zgarmas) modeldagi kalit — shu ta'rif bilan qayta aniqlangan (D-120). */
export const NORM_METRIC_ALIASES = [NORM_METRIC, "visits.coverage_pct"] as const;
/** Dvigatel kirishi: admin chegarasi (inputHash'ga kiradi — o'zgarsa qayta hisoblanadi). */
export const NORM_THRESHOLD_METRIC = "visits.norm_threshold_pct";

export type TutorNormMetric = { value: number | null; num: number; den: number; note?: string };

/** KPI metrikasi: tyutorlar bo'yicha bajarilish (davr choraklari bo'yicha). */
export async function normFulfillmentByTutor(tutorIds: string[], startsOn: string, endsOn: string): Promise<{ byTutor: Map<string, TutorNormMetric>; settings: VisitNormSettings }> {
  const quarters = await quartersWithin(startsOn, endsOn);
  const out = new Map<string, TutorNormMetric>();
  const settings0 = await getVisitNormSettings();
  if (!quarters.length) {
    for (const id of tutorIds) out.set(id, { value: null, num: 0, den: 0, note: "davr choraklari topilmadi — tashrif normasi hisoblanmadi" });
    return { byTutor: out, settings: settings0 };
  }
  const { rows, settings } = await studentNormRows(tutorIds, quarters);
  const by = new Map<string, StudentNormRow[]>();
  for (const r of rows) by.set(r.tutorId, [...(by.get(r.tutorId) ?? []), r]);
  for (const id of tutorIds) {
    const f = normFulfillment(by.get(id) ?? []);
    if (f.pct !== null) out.set(id, { value: f.pct, num: f.num, den: f.den });
    else if (settings.zeroNorm === "full") out.set(id, { value: 100, num: 0, den: 0, note: "tashrif normasi belgilanmagan (Σ norma = 0) — sozlama bo'yicha to'liq ball" });
    else out.set(id, { value: null, num: 0, den: 0, note: "qo'llanilmaydi: talabalar uchun bu davrda tashrif normasi belgilanmagan (Σ norma = 0)" });
  }
  return { byTutor: out, settings };
}

export type TutorNormProgress = {
  quarters: QuarterRef[];
  rows: StudentNormRow[];
  totals: { num: number; den: number; pct: number | null; students: number; withNorm: number; done: number; remaining: number };
  settings: VisitNormSettings;
};

/** Tyutor sahifasi / KPI natijasi: talaba kesimida "bajarildi x/norma" (davr choraklari bo'yicha). */
export async function tutorNormProgress(tutorId: string, startsOn: string, endsOn: string): Promise<TutorNormProgress> {
  const quarters = await quartersWithin(startsOn, endsOn);
  const { rows, settings } = await studentNormRows([tutorId], quarters);
  const f = normFulfillment(rows);
  const withNorm = rows.filter((r) => r.norm > 0);
  const done = withNorm.filter((r) => r.counted >= r.norm).length;
  rows.sort((a, b) => a.fullName.localeCompare(b.fullName, "uz") || a.periodId.localeCompare(b.periodId));
  return { quarters, rows, totals: { ...f, students: new Set(rows.map((r) => r.studentId)).size, withNorm: withNorm.length, done, remaining: withNorm.length - done }, settings };
}

/** Joriy (bugungi sanani o'z ichiga olgan) chorak; yo'q → oxirgi boshlangan. */
export async function currentQuarter(today = new Date().toISOString().slice(0, 10)): Promise<QuarterRef | null> {
  const rows = await db
    .select({ id: kpiPeriods.id, name: kpiPeriods.name, startsOn: kpiPeriods.startsOn, endsOn: kpiPeriods.endsOn })
    .from(kpiPeriods)
    .where(and(isNull(kpiPeriods.deletedAt), eq(kpiPeriods.kind, "quarter"), sql`${kpiPeriods.startsOn} <= ${today}::date`))
    .orderBy(sql`${kpiPeriods.startsOn} desc`)
    .limit(1);
  return rows[0] ?? null;
}

/** KPI davri (yil yoki chorak) bo'yicha progress; davr topilmasa null. Ruxsat — chaqiruvchi (sahifa) tekshiradi. */
export async function tutorNormProgressForPeriod(tutorId: string, periodId: string): Promise<TutorNormProgress | null> {
  const [p] = await db.select({ startsOn: kpiPeriods.startsOn, endsOn: kpiPeriods.endsOn }).from(kpiPeriods).where(and(eq(kpiPeriods.id, periodId), isNull(kpiPeriods.deletedAt))).limit(1);
  return p ? tutorNormProgress(tutorId, p.startsOn, p.endsOn) : null;
}
