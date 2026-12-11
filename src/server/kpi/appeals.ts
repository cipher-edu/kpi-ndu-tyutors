/**
 * D-123 · E'tiroz (apellyatsiya) — yakuniy natija e'lon qilingandan keyin (davr yopilgan, `kpi_results.status = final`).
 *
 *   draft ─submit (N kun ichida)─▶ submitted ─rais: approve (yangi ball + sabab)─▶ approved → qayta hisob + snapshot (seq+1)
 *                                            └─rais: reject (sabab)──────────────────▶ rejected
 *
 * - Tyutor: natija e'lon qilingandan (`kpi_periods.closed_at`) keyin `fileDays` (standart 5) kalendar kun ichida, ballangan
 *   mezon bo'yicha (A — Nizom, B — Ish beruvchi), bitta mezonga bitta e'tiroz. Sabab (≥ 20 belgi) + ≤ 4 fayl (har biri ≤ 5 MB,
 *   tavsif majburiy) — dalil fayl qoidasi (`files.ts`).
 * - Komissiya raisi (`commission_chair`): `decideDays` (standart 5) kalendar kun ichida; muddat o'tsa — "muddati o'tgan" ogohlantirish.
 * - Qanoatlantirilsa: `recalcTutors(..., { appeal: true })` — yakuniy natija saqlangan kirish + override bilan qayta hisoblanadi,
 *   reyting snapshoti yangi versiya (`reason = appeal`). Tyutorga bildirishnoma (`@/server/notify`).
 * Ma'lumot: `kpi_submissions.type = 'appeal'` (+ `kpi_evidence_items`, `kpi_reviews`, `kpi_submission_events`) — tarix o'zgarmas.
 */
import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { users } from "../../db/schema/auth";
import { kpiPeriods } from "../../db/schema/kpi";
import { files, kpiEvidenceItems, kpiReviews, kpiSubmissionEvents, kpiSubmissions, type KpiSubmissionStatus } from "../../db/schema/kpi-evidence";
import { departments } from "../../db/schema/org";
import { employees, tutors } from "../../db/schema/people";
import { appSettings } from "../../db/schema/settings";
import { ConflictError, ForbiddenError, InvalidTransitionError, NotFoundError, PayloadTooLargeError, UnsupportedMediaTypeError, ValidationError } from "../http/errors";
import { assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { hasPermission, requirePermission } from "../rbac";
import { EVIDENCE_MAX_BYTES, FILE_NOTE_MAX, FILE_NOTE_MIN, MAX_FILES_PER_SUBMISSION, sniffMime, storeFile, uploadMaxBytes } from "./files";
import { listCriteria, type CriterionRow } from "./model";
import { toDtos, type SubmissionDto } from "./submissions";

export const APPEAL_SETTINGS_KEY = "kpi.appeals";
export type AppealSettings = { fileDays: number; decideDays: number };
export const APPEAL_DEFAULTS: AppealSettings = { fileDays: 5, decideDays: 5 };
const DAY = 86_400_000;

export const APPEAL_STATUS_LABEL: Record<string, string> = {
  draft: "Qoralama",
  submitted: "Ko'rib chiqilmoqda",
  in_review: "Ko'rib chiqilmoqda",
  approved: "Qanoatlantirildi",
  rejected: "Rad etildi",
  returned: "Qaytarildi",
};

export async function getAppealSettings(): Promise<AppealSettings> {
  const [r] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, APPEAL_SETTINGS_KEY)).limit(1);
  const v = (r?.value ?? {}) as Partial<Record<keyof AppealSettings, unknown>>;
  const int = (x: unknown, d: number) => (typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= 60 ? x : d);
  return { fileDays: int(v.fileDays, APPEAL_DEFAULTS.fileDays), decideDays: int(v.decideDays, APPEAL_DEFAULTS.decideDays) };
}

export async function saveAppealSettings(actor: Actor, input: { fileDays: unknown; decideDays: unknown }, meta: RequestMeta = {}): Promise<AppealSettings> {
  requirePermission(actor, "kpi.models.manage");
  const int = (x: unknown, label: string, field: string) => {
    const n = typeof x === "number" ? x : Number(String(x ?? "").trim());
    if (!Number.isInteger(n) || n < 1 || n > 60) throw new ValidationError(`${label}: 1–60 kun`, { [field]: "1–60 kun" });
    return n;
  };
  const value: AppealSettings = { fileDays: int(input.fileDays, "E'tiroz berish muddati", "fileDays"), decideDays: int(input.decideDays, "Ko'rib chiqish muddati", "decideDays") };
  const before = await getAppealSettings();
  await db
    .insert(appSettings)
    .values({ key: APPEAL_SETTINGS_KEY, value, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actor.userId, updatedAt: new Date() } });
  await audit(actor, { action: "kpi.appeals.settings", entity: "app_settings", entityId: null, before, after: value }, meta);
  return value;
}

/* ═════════════════════ Muddat ═════════════════════ */

export type AppealWindow = { state: "not_final" | "open" | "expired"; announcedAt: string | null; until: string | null; daysLeft: number | null };

/** E'tiroz oynasi: natija e'lon qilingan (davr yopilgan) + `fileDays` kalendar kun. */
export function appealWindow(period: { status: string; closedAt: Date | string | null }, settings: AppealSettings, now = new Date()): AppealWindow {
  if (!(period.status === "closed" || period.status === "archived") || !period.closedAt) return { state: "not_final", announcedAt: null, until: null, daysLeft: null };
  const at = new Date(period.closedAt);
  const until = new Date(at.getTime() + settings.fileDays * DAY);
  const left = until.getTime() - now.getTime();
  return { state: left > 0 ? "open" : "expired", announcedAt: at.toISOString(), until: until.toISOString(), daysLeft: left > 0 ? Math.ceil(left / DAY) : 0 };
}

export type DecisionSla = { state: "normal" | "soon" | "overdue"; daysLeft: number; label: string };

/** Rais muddati holati (ogohlantirish): ≤ 1 kun — "soon", o'tgan — "overdue". */
export function decisionSla(dueAt: Date | string | null, now = new Date()): DecisionSla | null {
  if (!dueAt) return null;
  const ms = new Date(dueAt).getTime() - now.getTime();
  if (ms <= 0) {
    const late = Math.max(1, Math.floor(-ms / DAY) + (-ms % DAY ? 1 : 0));
    return { state: "overdue", daysLeft: -late, label: `Muddat o'tgan (${late} kun)` };
  }
  const d = Math.ceil(ms / DAY);
  return { state: d <= 1 ? "soon" : "normal", daysLeft: d, label: d <= 1 ? "Bugun/ertaga tugaydi" : `${d} kun qoldi` };
}

/* ═════════════════════ Ichki yordamchilar ═════════════════════ */

function isChair(actor: Actor): boolean {
  return actor.grants.some((g) => g.role === "commission_chair");
}

/** Navbatni ko'rish: rais (qaror), superadmin (faqat o'qish). */
export function appealAccess(actor: Actor): "decide" | "read" | null {
  if (isChair(actor)) return "decide";
  if (actor.grants.some((g) => g.role === "superadmin")) return "read";
  return null;
}

async function periodRow(id: string) {
  const [p] = await db.select().from(kpiPeriods).where(and(eq(kpiPeriods.id, id), isNull(kpiPeriods.deletedAt))).limit(1);
  if (!p) throw new NotFoundError();
  return p;
}

async function criterionOf(p: typeof kpiPeriods.$inferSelect, criterionId: string): Promise<CriterionRow> {
  const crit = await listCriteria({ a: p.aVersionId, b: p.bVersionId });
  const c = crit.find((x) => x.id === criterionId);
  if (!c) throw new NotFoundError();
  return c;
}

async function scoreOf(periodId: string, tutorId: string, c: CriterionRow): Promise<{ score: number | null; status: string; resultStatus: string | null } | null> {
  const r = (await db.execute(
    sql`select s.score, s.status, r.status as result_status from kpi_scores s left join kpi_results r on r.period_id = s.period_id and r.tutor_id = s.tutor_id
        where s.period_id = ${periodId} and s.tutor_id = ${tutorId} and s.part = ${c.part} and s.criterion_code = ${c.code} limit 1`,
  )) as unknown as { rows?: { score: string | null; status: string; result_status: string | null }[] };
  const x = r.rows?.[0];
  return x ? { score: x.score === null ? null : Number(x.score), status: x.status, resultStatus: x.result_status } : null;
}

async function ownAppeal(actor: Actor, id: string) {
  requirePermission(actor, "kpi.evidence.manage_own");
  const sid = assertUuid(id);
  const [row] = await db.select().from(kpiSubmissions).where(and(eq(kpiSubmissions.id, sid), isNull(kpiSubmissions.deletedAt), eq(kpiSubmissions.type, "appeal"))).limit(1);
  if (!row || !actor.tutorId || row.tutorId !== actor.tutorId) throw new NotFoundError();
  return row;
}

async function assertWindowOpen(p: typeof kpiPeriods.$inferSelect) {
  const w = appealWindow(p, await getAppealSettings());
  if (w.state === "not_final") throw new ForbiddenError("E'tiroz yakuniy natija e'lon qilingandan (davr yopilgandan) keyin beriladi", "period_closed");
  if (w.state === "expired") throw new ForbiddenError("E'tiroz berish muddati tugagan", "period_closed");
  return w;
}

/* ═════════════════════ Tyutor ═════════════════════ */

export type AppealDraftInput = { periodId: unknown; criterionId: unknown; note: unknown };

/** Qoralama yaratish/yangilash (sabab). Fayllar alohida (`uploadAppealFile`). */
export async function saveAppealDraft(actor: Actor, input: AppealDraftInput, meta: RequestMeta = {}): Promise<SubmissionDto> {
  requirePermission(actor, "kpi.evidence.manage_own");
  if (!actor.tutorId) throw new ForbiddenError("Faqat tyutor e'tiroz beradi");
  const p = await periodRow(assertUuid(String(input.periodId ?? "")));
  const c = await criterionOf(p, assertUuid(String(input.criterionId ?? "")));
  const note = String(input.note ?? "").trim();
  if (note.length < 20) throw new ValidationError("E'tiroz sababini batafsil yozing", { note: "Kamida 20 belgi" });
  if (note.length > 4000) throw new ValidationError("Sabab juda uzun", { note: "Ko'pi bilan 4000 belgi" });
  await assertWindowOpen(p);
  const sc = await scoreOf(p.id, actor.tutorId, c);
  if (!sc || sc.resultStatus !== "final") throw new ValidationError("Bu mezon bo'yicha yakuniy natija yo'q — e'tiroz berib bo'lmaydi", { criterionId: "Yakuniy natija yo'q" });
  const [ex] = await db
    .select()
    .from(kpiSubmissions)
    .where(and(eq(kpiSubmissions.periodId, p.id), eq(kpiSubmissions.tutorId, actor.tutorId), eq(kpiSubmissions.criterionId, c.id), eq(kpiSubmissions.type, "appeal"), isNull(kpiSubmissions.deletedAt)))
    .limit(1);
  let id: string;
  if (ex) {
    if (ex.status !== "draft") throw new ConflictError("Bu mezon bo'yicha e'tiroz allaqachon yuborilgan");
    await db.update(kpiSubmissions).set({ note, version: ex.version + 1, updatedAt: new Date() }).where(eq(kpiSubmissions.id, ex.id));
    id = ex.id;
  } else {
    const [row] = await db
      .insert(kpiSubmissions)
      .values({ periodId: p.id, tutorId: actor.tutorId, criterionId: c.id, type: "appeal", status: "draft", note, fields: { scoreAtFiling: sc.score, statusAtFiling: sc.status, part: c.part } })
      .returning({ id: kpiSubmissions.id });
    id = row.id;
    await db.insert(kpiSubmissionEvents).values({ submissionId: id, actorId: actor.userId, fromStatus: null, toStatus: "draft", comment: "e'tiroz (yakuniy natija)" });
  }
  await audit(actor, { action: ex ? "kpi.appeal.update" : "kpi.appeal.create", entity: "kpi_submission", entityId: id, after: { criterion: c.code, part: c.part, scoreAtFiling: sc.score } }, meta);
  const [row] = await db.select().from(kpiSubmissions).where(eq(kpiSubmissions.id, id)).limit(1);
  return (await toDtos([row]))[0];
}

export async function uploadAppealFile(actor: Actor, appealId: string, file: File, description: string | null, meta: RequestMeta = {}): Promise<{ id: string; name: string }> {
  const row = await ownAppeal(actor, appealId);
  if (row.status !== "draft") throw new InvalidTransitionError(row.status, "upload", [], "Yuborilgan e'tirozga fayl qo'shib bo'lmaydi");
  await assertWindowOpen(await periodRow(row.periodId));
  const note = (description ?? "").trim().replace(/\s+/g, " ");
  if (note.length < FILE_NOTE_MIN) throw new ValidationError("Fayl tavsifini yozing", { description: `Kamida ${FILE_NOTE_MIN} belgi` });
  if (note.length > FILE_NOTE_MAX) throw new ValidationError("Tavsif juda uzun", { description: `Ko'pi bilan ${FILE_NOTE_MAX} belgi` });
  const [{ n }] = await db
    .select({ n: count() })
    .from(kpiEvidenceItems)
    .innerJoin(files, and(eq(files.id, kpiEvidenceItems.fileId), isNull(files.deletedAt)))
    .where(eq(kpiEvidenceItems.submissionId, row.id));
  if (n >= MAX_FILES_PER_SUBMISSION) throw new ValidationError(`Ko'pi bilan ${MAX_FILES_PER_SUBMISSION} ta fayl`, { file: `Ko'pi bilan ${MAX_FILES_PER_SUBMISSION} ta fayl` });
  if (file.size > Math.min(EVIDENCE_MAX_BYTES, uploadMaxBytes())) throw new PayloadTooLargeError("Fayl 5 MB dan katta");
  if (file.size === 0) throw new ValidationError("Fayl bo'sh", { file: "Fayl bo'sh" });
  const buf = new Uint8Array(await file.arrayBuffer());
  const mime = sniffMime(buf, file.name);
  if (!mime) throw new UnsupportedMediaTypeError("Fayl turi qo'llab-quvvatlanmaydi (PDF, JPG, PNG, WebP, DOCX, XLSX)");
  const f = await storeFile(actor, buf, file.name, mime, "kpi");
  await db.insert(kpiEvidenceItems).values({ submissionId: row.id, kind: "file", fileId: f.id, textValue: note });
  await audit(actor, { action: "kpi.appeal.file_add", entity: "kpi_submission", entityId: row.id, after: { fileId: f.id, mime, size: buf.length, description: note } }, meta);
  return { id: f.id, name: f.name };
}

/** Fayl API'si uchun: submission e'tirozmi (`type = appeal`). */
export async function isAppealSubmission(id: string): Promise<boolean> {
  const [r] = await db.select({ type: kpiSubmissions.type }).from(kpiSubmissions).where(eq(kpiSubmissions.id, id)).limit(1);
  return r?.type === "appeal";
}

export async function deleteAppealFile(actor: Actor, appealId: string, fileId: string, meta: RequestMeta = {}): Promise<void> {
  const row = await ownAppeal(actor, appealId);
  if (row.status !== "draft") throw new InvalidTransitionError(row.status, "delete_file", [], "Yuborilgan e'tirozdan fayl o'chirib bo'lmaydi");
  const fid = assertUuid(fileId);
  const [item] = await db.select({ id: kpiEvidenceItems.id }).from(kpiEvidenceItems).where(and(eq(kpiEvidenceItems.submissionId, row.id), eq(kpiEvidenceItems.fileId, fid))).limit(1);
  if (!item) throw new NotFoundError();
  await db.delete(kpiEvidenceItems).where(eq(kpiEvidenceItems.id, item.id));
  await db.update(files).set({ deletedAt: new Date() }).where(eq(files.id, fid));
  await audit(actor, { action: "kpi.appeal.file_delete", entity: "kpi_submission", entityId: row.id, before: { fileId: fid } }, meta);
}

/** Yuborish: muddat ichida, tasdiq bilan; rais muddati = hozir + `decideDays`. */
export async function submitAppeal(actor: Actor, appealId: string, input: { confirm?: boolean }, meta: RequestMeta = {}, now = new Date()): Promise<SubmissionDto> {
  const row = await ownAppeal(actor, appealId);
  if (row.status !== "draft") throw new InvalidTransitionError(row.status, "submit", [], "E'tiroz allaqachon yuborilgan");
  if (input.confirm !== true) throw new ValidationError("Ma'lumotlar noto'g'ri", { confirm: "E'tiroz asosi to'g'riligini tasdiqlang" });
  if ((row.note ?? "").trim().length < 20) throw new ValidationError("E'tiroz sababi yozilmagan", { note: "Kamida 20 belgi" });
  await assertWindowOpen(await periodRow(row.periodId));
  const st = await getAppealSettings();
  const dueAt = new Date(now.getTime() + st.decideDays * DAY);
  const upd = await db
    .update(kpiSubmissions)
    .set({ status: "submitted", submittedAt: now, dueAt, version: row.version + 1, updatedAt: now })
    .where(and(eq(kpiSubmissions.id, row.id), eq(kpiSubmissions.version, row.version), eq(kpiSubmissions.status, "draft")))
    .returning({ id: kpiSubmissions.id });
  if (!upd.length) throw new ConflictError();
  await db.insert(kpiSubmissionEvents).values({ submissionId: row.id, actorId: actor.userId, fromStatus: "draft", toStatus: "submitted", comment: "e'tiroz yuborildi" });
  await audit(actor, { action: "kpi.appeal.submit", entity: "kpi_submission", entityId: row.id, after: { dueAt: dueAt.toISOString() } }, meta);
  const [r] = await db.select().from(kpiSubmissions).where(eq(kpiSubmissions.id, row.id)).limit(1);
  return (await toDtos([r]))[0];
}

/* ═════════════════════ Rais ═════════════════════ */

export type AppealItemDto = {
  id: string;
  version: number;
  status: KpiSubmissionStatus;
  statusLabel: string;
  periodId: string;
  periodName: string;
  tutorId: string;
  tutorName: string;
  facultyName: string | null;
  criterionId: string;
  criterionCode: string;
  criterionName: string;
  criterionMax: number;
  part: "A" | "B";
  scoreAtFiling: number | null;
  newScore: number | null;
  note: string | null;
  fileCount: number;
  submittedAt: string | null;
  dueAt: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  sla: DecisionSla | null;
};

export type AppealQueueDto =
  | { state: "forbidden" }
  | { state: "ok"; access: "decide" | "read"; items: AppealItemDto[]; counts: { open: number; overdue: number; soon: number; archive: number }; settings: AppealSettings };

export async function appealQueue(actor: Actor, opts: { tab?: "open" | "archive"; q?: string | null } = {}, now = new Date()): Promise<AppealQueueDto> {
  const access = appealAccess(actor);
  if (!access) return { state: "forbidden" };
  const rows = await db
    .select({
      s: kpiSubmissions,
      periodName: kpiPeriods.name,
      aVersionId: kpiPeriods.aVersionId,
      bVersionId: kpiPeriods.bVersionId,
      tutorName: employees.fullName,
      tutorUserId: tutors.userId,
      facultyName: sql<string | null>`${departments.name}->>'uz'`,
      decidedBy: users.name,
      files: sql<number>`(select count(*)::int from kpi_evidence_items i join files f on f.id = i.file_id and f.deleted_at is null where i.submission_id = ${kpiSubmissions.id})`,
    })
    .from(kpiSubmissions)
    .innerJoin(kpiPeriods, eq(kpiPeriods.id, kpiSubmissions.periodId))
    .innerJoin(tutors, eq(tutors.id, kpiSubmissions.tutorId))
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .leftJoin(departments, eq(departments.id, tutors.facultyId))
    .leftJoin(users, eq(users.id, kpiSubmissions.reviewerId))
    .where(and(eq(kpiSubmissions.type, "appeal"), isNull(kpiSubmissions.deletedAt), sql`${kpiSubmissions.status} <> 'draft'`))
    .orderBy(asc(sql`coalesce(${kpiSubmissions.dueAt}, ${kpiSubmissions.updatedAt})`), asc(employees.fullName));
  const versionPairs = new Map<string, { a: string | null; b: string | null }>();
  for (const r of rows) versionPairs.set(`${r.aVersionId}|${r.bVersionId}`, { a: r.aVersionId, b: r.bVersionId });
  const crit = new Map<string, CriterionRow>();
  for (const v of versionPairs.values()) for (const c of await listCriteria(v)) crit.set(c.id, c);
  const all: AppealItemDto[] = [];
  for (const r of rows) {
    const c = crit.get(r.s.criterionId);
    if (!c) continue;
    if (r.tutorUserId && r.tutorUserId === actor.userId) continue; // o'z e'tirozi ko'rinmaydi
    const status = r.s.status as KpiSubmissionStatus;
    const open = status === "submitted" || status === "in_review";
    const f = (r.s.fields ?? {}) as { scoreAtFiling?: number | null };
    all.push({
      id: r.s.id,
      version: r.s.version,
      status,
      statusLabel: APPEAL_STATUS_LABEL[status] ?? status,
      periodId: r.s.periodId,
      periodName: r.periodName,
      tutorId: r.s.tutorId,
      tutorName: r.tutorName,
      facultyName: r.facultyName,
      criterionId: c.id,
      criterionCode: c.code,
      criterionName: c.name,
      criterionMax: c.maxScore,
      part: c.part,
      scoreAtFiling: f.scoreAtFiling ?? null,
      newScore: r.s.approvedScore === null ? null : Number(r.s.approvedScore),
      note: r.s.note,
      fileCount: Number(r.files ?? 0),
      submittedAt: r.s.submittedAt?.toISOString() ?? null,
      dueAt: r.s.dueAt?.toISOString() ?? null,
      decidedAt: r.s.decidedAt?.toISOString() ?? null,
      decidedBy: open ? null : (r.decidedBy ?? null),
      sla: open ? decisionSla(r.s.dueAt, now) : null,
    });
  }
  const openItems = all.filter((i) => i.status === "submitted" || i.status === "in_review");
  const archive = all.filter((i) => !(i.status === "submitted" || i.status === "in_review")).sort((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""));
  let items = opts.tab === "archive" ? archive : openItems;
  const q = opts.q?.trim().toLowerCase();
  if (q) items = items.filter((i) => i.tutorName.toLowerCase().includes(q) || i.criterionCode.toLowerCase().includes(q) || i.periodName.toLowerCase().includes(q));
  return {
    state: "ok",
    access,
    items,
    counts: { open: openItems.length, overdue: openItems.filter((i) => i.sla?.state === "overdue").length, soon: openItems.filter((i) => i.sla?.state === "soon").length, archive: archive.length },
    settings: await getAppealSettings(),
  };
}

/** Rais navbati badge'i uchun (ochiq e'tirozlar). Rais bo'lmasa 0. */
export async function openAppealCount(actor: Actor): Promise<number> {
  if (!isChair(actor)) return 0;
  const [r] = await db
    .select({ n: count() })
    .from(kpiSubmissions)
    .where(and(eq(kpiSubmissions.type, "appeal"), isNull(kpiSubmissions.deletedAt), inArray(kpiSubmissions.status, ["submitted", "in_review"])));
  return r?.n ?? 0;
}

export async function getAppeal(actor: Actor, id: string): Promise<{ appeal: SubmissionDto; item: AppealItemDto | null; criterion: CriterionRow; periodName: string; tutorName: string; canDecide: boolean }> {
  const sid = assertUuid(id);
  const [row] = await db.select().from(kpiSubmissions).where(and(eq(kpiSubmissions.id, sid), isNull(kpiSubmissions.deletedAt), eq(kpiSubmissions.type, "appeal"))).limit(1);
  if (!row) throw new NotFoundError();
  const own = !!actor.tutorId && row.tutorId === actor.tutorId;
  const access = appealAccess(actor);
  if (!own && !access) throw new NotFoundError();
  const p = await periodRow(row.periodId);
  const c = await criterionOf(p, row.criterionId);
  const [t] = await db.select({ name: employees.fullName, userId: tutors.userId }).from(tutors).innerJoin(employees, eq(employees.id, tutors.employeeId)).where(eq(tutors.id, row.tutorId)).limit(1);
  if (!own && t?.userId === actor.userId) throw new NotFoundError();
  const [dto] = await toDtos([row]);
  const q = access ? await appealQueue(actor, { tab: row.status === "submitted" || row.status === "in_review" ? "open" : "archive" }) : null;
  const item = q && q.state === "ok" ? (q.items.find((i) => i.id === row.id) ?? null) : null;
  return { appeal: dto, item, criterion: c, periodName: p.name, tutorName: t?.name ?? "—", canDecide: access === "decide" && !own && (row.status === "submitted" || row.status === "in_review") };
}

export type DecideInput = { decision: unknown; score?: unknown; comment: unknown; version: unknown };

/**
 * Rais qarori: `approve` — yangi ball (0…max) + sabab; `reject` — sabab. Natija avtomatik qayta hisoblanadi (yakuniy ham),
 * reyting snapshoti yangi versiya. Tyutorga bildirishnoma.
 */
export async function decideAppeal(actor: Actor, id: string, input: DecideInput, meta: RequestMeta = {}, now = new Date()): Promise<{ appeal: SubmissionDto; recalc: { changed: number } | null; snapshotSeq: number | null; notified: string }> {
  if (!isChair(actor)) throw new ForbiddenError("E'tirozni faqat komissiya raisi ko'rib chiqadi");
  const sid = assertUuid(id);
  const [row] = await db.select().from(kpiSubmissions).where(and(eq(kpiSubmissions.id, sid), isNull(kpiSubmissions.deletedAt), eq(kpiSubmissions.type, "appeal"))).limit(1);
  if (!row) throw new NotFoundError();
  const [t] = await db.select({ userId: tutors.userId, facultyId: tutors.facultyId }).from(tutors).where(eq(tutors.id, row.tutorId)).limit(1);
  if (t?.userId && t.userId === actor.userId) throw new ForbiddenError("O'z e'tirozingizni ko'rib chiqa olmaysiz");
  if (!(row.status === "submitted" || row.status === "in_review")) throw new InvalidTransitionError(row.status, "decide", [], "E'tiroz allaqachon ko'rib chiqilgan");
  const version = Number(input.version);
  if (!Number.isInteger(version) || version !== row.version) throw new ConflictError();
  const decision = input.decision === "approve" ? "approve" : input.decision === "reject" ? "reject" : null;
  if (!decision) throw new ValidationError("Qaror tanlanmagan", { decision: "Qanoatlantirish yoki rad etish" });
  const comment = String(input.comment ?? "").trim();
  if (comment.length < 10) throw new ValidationError("Sabab majburiy", { comment: "Kamida 10 belgi" });
  if (comment.length > 4000) throw new ValidationError("Sabab juda uzun", { comment: "Ko'pi bilan 4000 belgi" });
  const p = await periodRow(row.periodId);
  const c = await criterionOf(p, row.criterionId);
  let score: number | null = null;
  if (decision === "approve") {
    const s = typeof input.score === "number" ? input.score : Number(String(input.score ?? "").trim().replace(",", "."));
    if (input.score === undefined || input.score === null || String(input.score).trim() === "" || !Number.isFinite(s)) throw new ValidationError("Yangi ball kiritilmagan", { score: "Majburiy" });
    if (s < 0 || s > c.maxScore) throw new ValidationError("Ball oralig'i noto'g'ri", { score: `0 … ${c.maxScore}` });
    score = Math.round(s * 100) / 100;
  }
  const to: KpiSubmissionStatus = decision === "approve" ? "approved" : "rejected";
  const upd = await db
    .update(kpiSubmissions)
    .set({ status: to, approvedScore: score, reviewerId: actor.userId, takenAt: row.takenAt ?? now, decidedAt: now, version: row.version + 1, updatedAt: now })
    .where(and(eq(kpiSubmissions.id, row.id), eq(kpiSubmissions.version, row.version)))
    .returning({ id: kpiSubmissions.id });
  if (!upd.length) throw new ConflictError();
  await db.insert(kpiReviews).values({ submissionId: row.id, stageNo: 1, actorId: actor.userId, actorRole: "commission_chair", decision, score, comment });
  await db.insert(kpiSubmissionEvents).values({ submissionId: row.id, actorId: actor.userId, fromStatus: row.status, toStatus: to, comment });
  const late = row.dueAt ? now.getTime() > row.dueAt.getTime() : false;
  await audit(actor, { action: `kpi.appeal.${decision}`, entity: "kpi_submission", entityId: row.id, facultyId: t?.facultyId ?? null, before: { status: row.status, score: (row.fields as { scoreAtFiling?: number } | null)?.scoreAtFiling ?? null }, after: { status: to, score, criterion: c.code, part: c.part, late } }, meta);

  let recalc: { changed: number } | null = null;
  let snapshotSeq: number | null = null;
  if (decision === "approve") {
    const { recalcTutors } = await import("./results");
    const r = await recalcTutors(p.id, [row.tutorId], { appeal: true });
    recalc = { changed: r.changed };
    if (r.changed > 0 && (p.status === "closed" || p.status === "archived")) {
      const { snapshotRating } = await import("./snapshots");
      snapshotSeq = (await snapshotRating(p.id, actor.userId, "appeal"))?.seq ?? null;
    }
    await audit(actor, { action: "kpi.appeal.recalc", entity: "kpi_period", entityId: p.id, after: { tutorId: row.tutorId, changed: r.changed, snapshotSeq } }, meta);
  }
  const notified = await notifyTutor(row.tutorId, { submissionId: row.id, periodId: p.id, criterion: `${c.code} ${c.name}`.slice(0, 120), decision, score, reason: comment });
  const [fresh] = await db.select().from(kpiSubmissions).where(eq(kpiSubmissions.id, row.id)).limit(1);
  return { appeal: (await toDtos([fresh]))[0], recalc, snapshotSeq, notified };
}

/**
 * Tyutorga bildirishnoma (`@/server/notify`, D-121). Maxsus tur `kpi.appeal_decided` ro'yxatda bo'lsa — o'sha; aks holda
 * mavjud `kpi.returned` turi aniq izoh bilan (sarlavha umumiy). Xato chaqiruvchini buzmaydi.
 */
async function notifyTutor(tutorId: string, p: { submissionId: string; periodId: string; criterion: string; decision: "approve" | "reject"; score: number | null; reason: string }): Promise<string> {
  try {
    const [t] = await db.select({ userId: tutors.userId }).from(tutors).where(eq(tutors.id, tutorId)).limit(1);
    if (!t?.userId) return "no_user";
    const mod = await import("../notify");
    const verdict = p.decision === "approve" ? `E'tirozingiz qanoatlantirildi — yangi ball ${p.score}` : "E'tirozingiz rad etildi";
    const special = "kpi.appeal_decided";
    if (mod.isNotifyType(special)) {
      const r = await mod.notify(t.userId, special, { ...p, dedupeKey: `kpi_appeal:${p.submissionId}` });
      return r.status;
    }
    const r = await mod.notify(t.userId, "kpi.returned", {
      submissionId: p.submissionId,
      criterion: p.criterion,
      note: `${verdict}. Sabab: ${p.reason}`.slice(0, 200),
      attempt: 0,
      dedupeKey: `kpi_appeal:${p.submissionId}`,
    });
    return r.status;
  } catch {
    return "error";
  }
}

/* ═════════════════════ Tarix ═════════════════════ */

export type MyAppealDto = { id: string; periodId: string; periodName: string; criterionCode: string; criterionName: string; status: string; statusLabel: string; scoreAtFiling: number | null; newScore: number | null; submittedAt: string | null; dueAt: string | null; decidedAt: string | null; reason: string | null };

/** Tyutorning barcha e'tirozlari (arxiv). */
export async function myAppeals(actor: Actor): Promise<MyAppealDto[]> {
  requirePermission(actor, "kpi.evidence.manage_own");
  if (!actor.tutorId) return [];
  const rows = await db
    .select({ s: kpiSubmissions, periodName: kpiPeriods.name, a: kpiPeriods.aVersionId, b: kpiPeriods.bVersionId })
    .from(kpiSubmissions)
    .innerJoin(kpiPeriods, eq(kpiPeriods.id, kpiSubmissions.periodId))
    .where(and(eq(kpiSubmissions.tutorId, actor.tutorId), eq(kpiSubmissions.type, "appeal"), isNull(kpiSubmissions.deletedAt)))
    .orderBy(desc(kpiSubmissions.createdAt));
  const crit = new Map<string, CriterionRow>();
  for (const r of rows) if (![...crit.values()].some((c) => c.id === r.s.criterionId)) for (const c of await listCriteria({ a: r.a, b: r.b })) crit.set(c.id, c);
  const reasons = rows.length
    ? await db
        .select({ sid: kpiReviews.submissionId, comment: kpiReviews.comment })
        .from(kpiReviews)
        .where(inArray(kpiReviews.submissionId, rows.map((r) => r.s.id)))
        .orderBy(desc(kpiReviews.decidedAt))
    : [];
  return rows.map(({ s, periodName }) => {
    const c = crit.get(s.criterionId);
    return {
      id: s.id,
      periodId: s.periodId,
      periodName,
      criterionCode: c?.code ?? "—",
      criterionName: c?.name ?? "—",
      status: s.status,
      statusLabel: APPEAL_STATUS_LABEL[s.status] ?? s.status,
      scoreAtFiling: (s.fields as { scoreAtFiling?: number | null } | null)?.scoreAtFiling ?? null,
      newScore: s.approvedScore === null ? null : Number(s.approvedScore),
      submittedAt: s.submittedAt?.toISOString() ?? null,
      dueAt: s.dueAt?.toISOString() ?? null,
      decidedAt: s.decidedAt?.toISOString() ?? null,
      reason: reasons.find((x) => x.sid === s.id)?.comment ?? null,
    };
  });
}

export function canSeeAppeals(actor: Actor): boolean {
  return appealAccess(actor) !== null || hasPermission(actor, "kpi.evidence.manage_own");
}
