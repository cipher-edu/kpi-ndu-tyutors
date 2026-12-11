/**
 * K1 · KPI dalillari va tasdiqlash (ARCH §8.1 holat mashinasi, §8.2 SLA, D-23/G-11 dekan precheck, D-106).
 *
 *   draft ─submit─▶ submitted ─take─▶ in_review ─approve─▶ approved
 *     ▲ ◀─withdraw──┘   ▲  └─release─┘     │ ├─reject (izoh)─▶ rejected
 *     └──── returned ◀──┼──── return (izoh) ┘
 *           └─resubmit──┘ (attempt+1, yangi SLA)
 *
 * Tyutor (`kpi.evidence.manage_own`, O): faqat o'z dalili, davr `open` (returned — `review` da ham), flag `kpi.tutor_upload`.
 * Baholovchi (`kpi.evidence.review`): mezon `evaluator_role` (blokdan meros) ∈ uning rollari (chair — hammasi), fakultet scope'i,
 * o'z dalili taqiqlangan. Dekan — faqat `kpi.dean_precheck` yoqilsa, faqat `precheck_note` / `return`.
 * Har o'tish: `kpi_submission_events` + `kpi_reviews` (qaror) + audit. `version` — optimistik qulf (409).
 */
import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { appSettings } from "../../db/schema/settings";
import { files, kpiEvidenceEntries, kpiEvidenceItems, kpiReviews, kpiSubmissionEvents, kpiSubmissions, type KpiSubmissionStatus } from "../../db/schema/kpi-evidence";
import { kpiModelVersions, kpiParticipants, kpiPeriods } from "../../db/schema/kpi";
import { departments } from "../../db/schema/org";
import { employees, tutors } from "../../db/schema/people";
import { users } from "../../db/schema/auth";
import { ConflictError, FeatureDisabledError, ForbiddenError, InvalidTransitionError, NotFoundError, PeriodClosedError, ValidationError } from "../http/errors";
import { assertVersion } from "../http/lock";
import { parseInput } from "../http/validation";
import { assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { hasPermission, requirePermission, type Role } from "../rbac";
import { isFeatureEnabled } from "../settings";
import { listCriteria, loadModelDef, resolveKpiSetup, type CriterionRow, type KpiPeriodDto } from "./model";
import { addWorkingDays, parseCalendar, slaLabel, slaState, type SlaState, type WorkCalendar } from "./sla";
import type { CriterionNorm } from "./engine";
import { loadPeriodNorms } from "./norms";
import { appealAccess, appealWindow, getAppealSettings, type AppealSettings, type AppealWindow } from "./appeals";
import { countedQuantity, entriesSubmitProblem } from "./evidence-rules";

export type SubmissionAction = "submit" | "withdraw" | "resubmit" | "take" | "release" | "approve" | "return" | "reject" | "precheck_note";

const TUTOR_ACTIONS: Record<KpiSubmissionStatus, SubmissionAction[]> = {
  draft: ["submit"],
  submitted: ["withdraw"],
  in_review: [],
  returned: ["resubmit"],
  approved: [],
  rejected: [],
};
const REVIEW_ACTIONS: Record<KpiSubmissionStatus, SubmissionAction[]> = {
  draft: [],
  submitted: ["take", "precheck_note", "return"],
  in_review: ["release", "approve", "return", "reject", "precheck_note"],
  returned: [],
  approved: [],
  rejected: [],
};

export const STATUS_LABELS: Record<KpiSubmissionStatus, string> = {
  draft: "Qoralama",
  submitted: "Yuborildi",
  in_review: "Ko'rib chiqilmoqda",
  returned: "Qaytarildi",
  approved: "Tasdiqlandi",
  rejected: "Rad etildi",
};

export async function loadCalendar(): Promise<WorkCalendar> {
  const [r] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "calendar")).limit(1);
  return parseCalendar(r?.value);
}

/* ═════════════════════ Baholovchi huquqi ═════════════════════ */

/** Baholovchi rollari (dekansiz) — mezon `evaluator_role` bilan solishtiriladi. */
const REVIEWER_ROLES: readonly Role[] = ["commission", "leadership", "prevention_inspector"];

export type ReviewerCaps = {
  /** Hammasini ko'radi (chair). */
  chair: boolean;
  /** evaluator_role → fakultetlar (`null` — global). */
  roles: Map<string, string[] | null>;
  /** Dekan precheck (flag yoqilgan bo'lsa) — fakultetlar. */
  deanFaculties: string[] | null;
  deanEnabled: boolean;
};

export async function reviewerCaps(actor: Actor): Promise<ReviewerCaps> {
  const roles = new Map<string, string[] | null>();
  let chair = false;
  let dean: string[] | null = null;
  let deanGlobal = false;
  for (const g of actor.grants) {
    if (g.role === "commission_chair") chair = true;
    if ((REVIEWER_ROLES as string[]).includes(g.role)) {
      const prev = roles.get(g.role);
      if (g.scopeKind === "global" || prev === null) roles.set(g.role, null);
      else roles.set(g.role, [...(prev ?? []), ...(g.facultyId ? [g.facultyId] : [])]);
    }
    if (g.role === "dean") {
      if (g.scopeKind === "global") deanGlobal = true;
      else if (g.facultyId) dean = [...(dean ?? []), g.facultyId];
    }
  }
  const deanEnabled = (deanGlobal || !!dean) && (await isFeatureEnabled("kpi.dean_precheck"));
  return { chair, roles, deanFaculties: deanGlobal ? null : (dean ?? []), deanEnabled };
}

export function canReviewAny(caps: ReviewerCaps): boolean {
  return caps.chair || caps.roles.size > 0 || caps.deanEnabled;
}

/** Bu dalilni shu aktor baholay oladimi: `full` (ball qo'yadi) | `precheck` (dekan) | null. */
export function reviewAccess(caps: ReviewerCaps, sub: { evaluatorRole: string | null; facultyId: string | null; tutorUserId: string | null }, actorUserId: string): "full" | "precheck" | null {
  if (sub.tutorUserId && sub.tutorUserId === actorUserId) return null;
  if (caps.chair) return "full";
  const role = sub.evaluatorRole ?? "commission";
  const fac = caps.roles.get(role);
  if (fac === null) return "full";
  if (fac && sub.facultyId && fac.includes(sub.facultyId)) return "full";
  if (caps.deanEnabled) {
    if (caps.deanFaculties === null) return "precheck";
    if (sub.facultyId && caps.deanFaculties.includes(sub.facultyId)) return "precheck";
  }
  return null;
}

/* ═════════════════════ Ko'rinishlar ═════════════════════ */

export type EvidenceItemDto = { id: string; kind: string; url: string | null; fileId: string | null; fileName: string | null; fileSize: number | null; mime: string | null; scan: string | null; text: string | null; number: number | null; eventDate: string | null; entryId: string | null };
/** D-129: dalil yozuvi (tadbir/hujjat) — sarlavha, izoh, sana, fayllar; `counted` — komissiya belgisi (quantity_capped). */
export type EvidenceEntryDto = { id: string; title: string; note: string | null; eventDate: string | null; sort: number; counted: boolean | null; createdAt: string; files: EvidenceItemDto[] };
export type ReviewDto = { decision: string; score: number | null; approvedQuantity: number | null; comment: string | null; actorName: string | null; actorRole: string; decidedAt: string };

export type SubmissionDto = {
  id: string;
  periodId: string;
  tutorId: string;
  criterionId: string;
  type: string;
  status: KpiSubmissionStatus;
  statusLabel: string;
  claimedValue: number | null;
  quantity: number | null;
  note: string | null;
  attempt: number;
  version: number;
  submittedAt: string | null;
  dueAt: string | null;
  takenAt: string | null;
  reviewerId: string | null;
  reviewerName: string | null;
  approvedScore: number | null;
  approvedQuantity: number | null;
  updatedAt: string;
  items: EvidenceItemDto[];
  /** D-129: yozuvlar (fayllari bilan, tartib bo'yicha). Yozuvsiz fayllar (eski/e'tiroz) — `items` da. */
  entries: EvidenceEntryDto[];
  reviews: ReviewDto[];
  /** E'tiroz: `{ scoreAtFiling, statusAtFiling }`. */
  fields: Record<string, unknown> | null;
};

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));

async function loadItems(ids: string[]): Promise<Map<string, EvidenceItemDto[]>> {
  const out = new Map<string, EvidenceItemDto[]>();
  if (!ids.length) return out;
  const rows = await db
    .select({ i: kpiEvidenceItems, f: files })
    .from(kpiEvidenceItems)
    .leftJoin(files, and(eq(files.id, kpiEvidenceItems.fileId), isNull(files.deletedAt)))
    .where(and(inArray(kpiEvidenceItems.submissionId, ids), itemEntryAliveSql('"kpi_evidence_items"')))
    .orderBy(asc(kpiEvidenceItems.createdAt));
  for (const { i, f } of rows) {
    if (i.kind === "file" && !f) continue;
    const arr = out.get(i.submissionId) ?? [];
    arr.push({
      id: i.id,
      kind: i.kind,
      url: i.url,
      fileId: f?.id ?? null,
      fileName: f?.originalName ?? null,
      fileSize: f?.sizeBytes ?? null,
      mime: f?.mime ?? null,
      scan: f?.scanStatus ?? null,
      text: i.textValue,
      number: numOrNull(i.numberValue),
      eventDate: i.eventDate,
      entryId: i.entryId,
    });
    out.set(i.submissionId, arr);
  }
  return out;
}

/**
 * D-129: faol yozuv — savatda emas (`deleted_at is null`). Savatdagi yozuvning fayllari ham ko'rinmaydi/hisoblanmaydi va yozuv
 * tiklanganda birga qaytadi (savat turi `kpi_entry`). Barcha hisoblar (chegara, navbat, topshirish) shu ifodadan foydalanadi.
 */
export const entryAliveSql = (alias = '"kpi_evidence_entries"') => sql.raw(`(${alias}.deleted_at is null)`);
/** Element (fayl) faol yozuvdami yoki yozuvsizmi — `kpi_evidence_items` alias'i uchun. */
export const itemEntryAliveSql = (alias: string) => sql.raw(`(${alias}.entry_id is null or exists (select 1 from kpi_evidence_entries xe where xe.id = ${alias}.entry_id and xe.deleted_at is null))`);

export async function loadEntries(ids: string[], items?: Map<string, EvidenceItemDto[]>): Promise<Map<string, EvidenceEntryDto[]>> {
  const out = new Map<string, EvidenceEntryDto[]>();
  if (!ids.length) return out;
  const rows = await db
    .select()
    .from(kpiEvidenceEntries)
    .where(and(inArray(kpiEvidenceEntries.submissionId, ids), entryAliveSql()))
    .orderBy(asc(kpiEvidenceEntries.sort), asc(kpiEvidenceEntries.createdAt));
  const it = items ?? (await loadItems(ids));
  const byEntry = new Map<string, EvidenceItemDto[]>();
  for (const arr of it.values()) for (const i of arr) if (i.entryId) byEntry.set(i.entryId, [...(byEntry.get(i.entryId) ?? []), i]);
  for (const e of rows) {
    const arr = out.get(e.submissionId) ?? [];
    arr.push({ id: e.id, title: e.title, note: e.note, eventDate: e.eventDate, sort: e.sort, counted: e.counted, createdAt: e.createdAt.toISOString(), files: byEntry.get(e.id) ?? [] });
    out.set(e.submissionId, arr);
  }
  return out;
}

async function loadReviews(ids: string[]): Promise<Map<string, ReviewDto[]>> {
  const out = new Map<string, ReviewDto[]>();
  if (!ids.length) return out;
  const rows = await db
    .select({ r: kpiReviews, name: users.name })
    .from(kpiReviews)
    .leftJoin(users, eq(users.id, kpiReviews.actorId))
    .where(inArray(kpiReviews.submissionId, ids))
    .orderBy(desc(kpiReviews.decidedAt));
  for (const { r, name } of rows) {
    const arr = out.get(r.submissionId) ?? [];
    arr.push({ decision: r.decision, score: numOrNull(r.score), approvedQuantity: r.approvedQuantity, comment: r.comment, actorName: name, actorRole: r.actorRole, decidedAt: r.decidedAt.toISOString() });
    out.set(r.submissionId, arr);
  }
  return out;
}

export async function toDtos(rows: (typeof kpiSubmissions.$inferSelect)[]): Promise<SubmissionDto[]> {
  const ids = rows.map((r) => r.id);
  const reviewerIds = [...new Set(rows.map((r) => r.reviewerId).filter((x): x is string => !!x))];
  const [items, reviews, reviewers] = await Promise.all([
    loadItems(ids),
    loadReviews(ids),
    reviewerIds.length ? db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, reviewerIds)) : Promise.resolve([]),
  ]);
  const rn = new Map(reviewers.map((u) => [u.id, u.name]));
  const entries = await loadEntries(ids, items);
  return rows.map((r) => ({
    id: r.id,
    periodId: r.periodId,
    tutorId: r.tutorId,
    criterionId: r.criterionId,
    type: r.type,
    status: r.status as KpiSubmissionStatus,
    statusLabel: STATUS_LABELS[r.status as KpiSubmissionStatus] ?? r.status,
    claimedValue: numOrNull(r.claimedValue),
    quantity: r.quantity,
    note: r.note,
    attempt: r.attempt,
    version: r.version,
    submittedAt: iso(r.submittedAt),
    dueAt: iso(r.dueAt),
    takenAt: iso(r.takenAt),
    reviewerId: r.reviewerId,
    reviewerName: r.reviewerId ? (rn.get(r.reviewerId) ?? null) : null,
    approvedScore: numOrNull(r.approvedScore),
    approvedQuantity: r.approvedQuantity,
    updatedAt: r.updatedAt.toISOString(),
    items: items.get(r.id) ?? [],
    entries: entries.get(r.id) ?? [],
    reviews: reviews.get(r.id) ?? [],
    fields: r.fields ?? null,
  }));
}

/** D-129: dalilning faol yozuvlari va ulardagi faol fayllar soni (topshirish/tasdiqlash tekshiruvlari). */
export async function entryFileCounts(submissionId: string): Promise<{ id: string; title: string; fileCount: number }[]> {
  const rows = await db
    .select({
      id: kpiEvidenceEntries.id,
      title: kpiEvidenceEntries.title,
      n: sql<number>`(select count(*)::int from kpi_evidence_items i join files f on f.id = i.file_id and f.deleted_at is null where i.entry_id = "kpi_evidence_entries"."id")`,
    })
    .from(kpiEvidenceEntries)
    .where(and(eq(kpiEvidenceEntries.submissionId, submissionId), entryAliveSql()))
    .orderBy(asc(kpiEvidenceEntries.sort), asc(kpiEvidenceEntries.createdAt));
  return rows.map((r) => ({ id: r.id, title: r.title, fileCount: Number(r.n ?? 0) }));
}

/* ═════════════════════ Tyutor: Mening KPI ═════════════════════ */

export type MyCriterionDto = CriterionRow & {
  submission: SubmissionDto | null;
  dispute: SubmissionDto | null;
  /** D-123: yakuniy natijadan keyingi e'tiroz. */
  appeal: SubmissionDto | null;
  needsEvidence: boolean;
  /** D-123: shu chorak bajarish normasi (bo'lmasa — model qoidasi). */
  norm: CriterionNorm | null;
};

export type MyKpiDto =
  | { state: "not_tutor" }
  | { state: "not_configured"; reason: "no_period" | "no_model"; message: string; periods: KpiPeriodDto[]; period: KpiPeriodDto | null }
  | {
      state: "ok";
      period: KpiPeriodDto;
      periods: KpiPeriodDto[];
      tutorId: string;
      participant: { included: boolean; reason: string | null; studentCount: number } | null;
      uploadEnabled: boolean;
      criteria: MyCriterionDto[];
      counts: { total: number; evidence: number; done: number; returned: number; drafts: number; submitted: number };
      modelCodes: { a: string | null; b: string | null };
      /** D-123: e'tiroz oynasi (yakuniy natija e'lon qilingandan keyin N kun). */
      appealWindow: AppealWindow;
      appealSettings: AppealSettings;
    };

/** Mezon dalil talab qiladimi (tyutor to'ldiradi): avtomatik/so'rovnoma/raqobat — yo'q (faqat e'tiroz, keyingi bosqich). */
export function criterionNeedsEvidence(kind: string, evidenceRequired: boolean): boolean {
  if (kind === "auto_metric" || kind === "survey" || kind === "competitive") return false;
  return evidenceRequired || kind === "manual_scale" || kind === "boolean" || kind === "quantity_capped" || kind === "range";
}

export async function getMyKpi(actor: Actor, periodId?: string | null): Promise<MyKpiDto> {
  requirePermission(actor, "kpi.evidence.manage_own");
  if (!actor.tutorId) return { state: "not_tutor" };
  const setup = await resolveKpiSetup(periodId);
  if (!setup.ok) return { state: "not_configured", reason: setup.reason, message: setup.message, periods: setup.periods, period: setup.period };
  const { period, periods } = setup;
  const [crit, subs, part, uploadEnabled, a, b, norms, appealSettings, prow] = await Promise.all([
    listCriteria({ a: period.aVersionId, b: period.bVersionId }),
    db
      .select()
      .from(kpiSubmissions)
      .where(and(eq(kpiSubmissions.periodId, period.id), eq(kpiSubmissions.tutorId, actor.tutorId), isNull(kpiSubmissions.deletedAt))),
    db
      .select()
      .from(kpiParticipants)
      .where(and(eq(kpiParticipants.periodId, period.id), eq(kpiParticipants.tutorId, actor.tutorId)))
      .limit(1),
    isFeatureEnabled("kpi.tutor_upload"),
    period.aVersionId ? loadModelDef(period.aVersionId) : Promise.resolve(null),
    period.bVersionId ? loadModelDef(period.bVersionId) : Promise.resolve(null),
    loadPeriodNorms(period.id),
    getAppealSettings(),
    db.select({ status: kpiPeriods.status, closedAt: kpiPeriods.closedAt }).from(kpiPeriods).where(eq(kpiPeriods.id, period.id)).limit(1),
  ]);
  const dtos = await toDtos(subs);
  const byCrit = new Map(dtos.filter((d) => d.type === "evidence").map((d) => [d.criterionId, d]));
  const dispByCrit = new Map(dtos.filter((d) => d.type === "dispute").map((d) => [d.criterionId, d]));
  const appealByCrit = new Map(dtos.filter((d) => d.type === "appeal").map((d) => [d.criterionId, d]));
  const visible = crit.filter((c) => c.visibleToTutor);
  const criteria: MyCriterionDto[] = visible.map((c) => ({
    ...c,
    submission: byCrit.get(c.id) ?? null,
    dispute: dispByCrit.get(c.id) ?? null,
    appeal: appealByCrit.get(c.id) ?? null,
    needsEvidence: criterionNeedsEvidence(c.kind, c.evidenceRequired),
    norm: (c.part === "B" ? norms.B : norms.A).get(c.code) ?? null,
  }));
  const ev = criteria.filter((c) => c.needsEvidence);
  const st = (s: KpiSubmissionStatus) => ev.filter((c) => c.submission?.status === s).length;
  return {
    state: "ok",
    period,
    periods,
    tutorId: actor.tutorId,
    participant: part[0] ? { included: part[0].included, reason: part[0].reason, studentCount: part[0].studentCount } : null,
    uploadEnabled,
    criteria,
    counts: {
      total: criteria.length,
      evidence: ev.length,
      done: ev.filter((c) => c.submission && c.submission.status !== "draft" && c.submission.status !== "returned").length,
      returned: st("returned"),
      drafts: st("draft"),
      submitted: st("submitted") + st("in_review"),
    },
    modelCodes: { a: a?.modelCode ?? null, b: b?.modelCode ?? null },
    appealWindow: appealWindow(prow[0] ?? { status: period.status, closedAt: period.closedAt }, appealSettings),
    appealSettings,
  };
}

/* ═════════════════════ Tyutor: qoralama ═════════════════════ */

const zUrl = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => /^https?:\/\/[^\s]+$/i.test(v), "Faqat http/https havola");

export const SaveDraftInput = z.object({
  periodId: z.string().uuid(),
  criterionId: z.string().uuid(),
  note: z.string().trim().max(4000).optional().nullable(),
  claimedValue: z.coerce.number().min(0).max(1_000_000).optional().nullable(),
  quantity: z.coerce.number().int().min(0).max(1000).optional().nullable(),
  eventDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
  urls: z.array(zUrl).max(10).optional(),
  version: z.coerce.number().int().optional().nullable(),
});
export type SaveDraftInput = z.infer<typeof SaveDraftInput>;

async function getPeriodRow(id: string) {
  const [p] = await db.select().from(kpiPeriods).where(and(eq(kpiPeriods.id, id), isNull(kpiPeriods.deletedAt))).limit(1);
  if (!p) throw new NotFoundError();
  return p;
}

async function criterionOfPeriod(periodId: string, criterionId: string): Promise<CriterionRow> {
  const p = await getPeriodRow(periodId);
  const crit = await listCriteria({ a: p.aVersionId, b: p.bVersionId });
  const c = crit.find((x) => x.id === criterionId);
  if (!c) throw new NotFoundError();
  return c;
}

export async function assertTutorCanEdit(periodStatus: string, subStatus: KpiSubmissionStatus | null) {
  if (!(await isFeatureEnabled("kpi.tutor_upload"))) throw new FeatureDisabledError("Dalil yuklash vaqtincha o'chirilgan");
  if (periodStatus === "open") return;
  if (periodStatus === "review" && subStatus === "returned") return;
  throw new PeriodClosedError(periodStatus === "review" ? "Topshirish muddati tugagan — faqat qaytarilgan dalillarni tuzatish mumkin" : undefined);
}

export async function saveDraft(actor: Actor, input: SaveDraftInput, meta: RequestMeta = {}): Promise<SubmissionDto> {
  requirePermission(actor, "kpi.evidence.manage_own");
  if (!actor.tutorId) throw new ForbiddenError("Faqat tyutor dalil topshiradi");
  const c = await criterionOfPeriod(input.periodId, input.criterionId);
  if (!criterionNeedsEvidence(c.kind, c.evidenceRequired)) throw new ValidationError("Bu mezon avtomatik hisoblanadi — dalil talab qilinmaydi");
  const p = await getPeriodRow(input.periodId);
  if (input.eventDate && (input.eventDate < p.startsOn || input.eventDate > p.endsOn)) {
    throw new ValidationError("Ma'lumotlar noto'g'ri", { eventDate: `Sana davrdan tashqarida: ${p.startsOn} – ${p.endsOn}` });
  }
  const [existing] = await db
    .select()
    .from(kpiSubmissions)
    .where(and(eq(kpiSubmissions.periodId, p.id), eq(kpiSubmissions.tutorId, actor.tutorId), eq(kpiSubmissions.criterionId, c.id), eq(kpiSubmissions.type, "evidence"), isNull(kpiSubmissions.deletedAt)))
    .limit(1);
  await assertTutorCanEdit(p.status, (existing?.status as KpiSubmissionStatus) ?? null);
  const values = {
    note: input.note ?? null,
    claimedValue: input.claimedValue ?? null,
    quantity: input.quantity ?? null,
  };
  let id: string;
  if (existing) {
    if (existing.status !== "draft" && existing.status !== "returned") throw new InvalidTransitionError(existing.status, "edit", [], "Yuborilgan dalilni tahrirlab bo'lmaydi — avval qaytarib oling");
    if (input.version !== undefined && input.version !== null) assertVersion(input.version, existing);
    const upd = await db
      .update(kpiSubmissions)
      .set({ ...values, version: existing.version + 1, updatedAt: new Date() })
      .where(and(eq(kpiSubmissions.id, existing.id), eq(kpiSubmissions.version, existing.version)))
      .returning({ id: kpiSubmissions.id });
    if (!upd.length) throw new ConflictError();
    id = existing.id;
  } else {
    const [row] = await db
      .insert(kpiSubmissions)
      .values({ periodId: p.id, tutorId: actor.tutorId, criterionId: c.id, type: "evidence", status: "draft", ...values })
      .returning({ id: kpiSubmissions.id });
    id = row.id;
    await db.insert(kpiSubmissionEvents).values({ submissionId: id, actorId: actor.userId, fromStatus: null, toStatus: "draft" });
  }
  // havolalar va matn/raqam/sana — elementlar to'plami (fayllar alohida yuklanadi va saqlanib qoladi)
  if (input.urls) {
    await db.delete(kpiEvidenceItems).where(and(eq(kpiEvidenceItems.submissionId, id), eq(kpiEvidenceItems.kind, "url")));
    if (input.urls.length) await db.insert(kpiEvidenceItems).values(input.urls.map((url) => ({ submissionId: id, kind: "url", url, eventDate: input.eventDate ?? null })));
  }
  await audit(actor, { action: existing ? "kpi.submission.update" : "kpi.submission.create", entity: "kpi_submission", entityId: id, after: { criterion: c.code, status: existing?.status ?? "draft" } }, meta);
  return getSubmission(actor, id);
}

/* ═════════════════════ Bitta dalil (scope bilan) ═════════════════════ */

export type SubCtx = {
  row: typeof kpiSubmissions.$inferSelect;
  criterion: CriterionRow;
  period: typeof kpiPeriods.$inferSelect;
  tutor: { id: string; userId: string | null; facultyId: string | null; fullName: string; facultyName: string | null };
};

export async function loadSubCtx(id: string): Promise<SubCtx> {
  const sid = assertUuid(id);
  const [row] = await db.select().from(kpiSubmissions).where(and(eq(kpiSubmissions.id, sid), isNull(kpiSubmissions.deletedAt))).limit(1);
  if (!row) throw new NotFoundError();
  const period = await getPeriodRow(row.periodId);
  const crit = await listCriteria({ a: period.aVersionId, b: period.bVersionId });
  const criterion = crit.find((c) => c.id === row.criterionId);
  if (!criterion) throw new NotFoundError();
  const [t] = await db
    .select({ id: tutors.id, userId: tutors.userId, facultyId: tutors.facultyId, fullName: employees.fullName, facultyName: sql<string | null>`${departments.name}->>'uz'` })
    .from(tutors)
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .leftJoin(departments, eq(departments.id, tutors.facultyId))
    .where(eq(tutors.id, row.tutorId))
    .limit(1);
  if (!t) throw new NotFoundError();
  return { row, criterion, period, tutor: t };
}

/** Ko'rish: o'z dalili (tyutor) yoki baholovchi huquqi; aks holda 404. */
export async function getSubmission(actor: Actor, id: string): Promise<SubmissionDto> {
  const ctx = await loadSubCtx(id);
  if (!(actor.tutorId && ctx.row.tutorId === actor.tutorId) && !(ctx.row.type === "appeal" && appealAccess(actor) && ctx.tutor.userId !== actor.userId)) {
    const caps = await reviewerCaps(actor);
    const acc = reviewAccess(caps, { evaluatorRole: ctx.criterion.evaluatorRole, facultyId: ctx.tutor.facultyId, tutorUserId: ctx.tutor.userId }, actor.userId);
    if (!acc) throw new NotFoundError();
  }
  const [dto] = await toDtos([ctx.row]);
  return dto;
}

/* ═════════════════════ O'tishlar ═════════════════════ */

export const TransitionInput = z.object({
  action: z.enum(["submit", "withdraw", "resubmit", "take", "release", "approve", "return", "reject", "precheck_note"]),
  version: z.coerce.number().int(),
  comment: z.string().trim().max(4000).optional().nullable(),
  score: z.coerce.number().min(0).max(1000).optional().nullable(),
  approvedQuantity: z.coerce.number().int().min(0).max(1000).optional().nullable(),
  /** D-129: quantity_capped — komissiya "hisoblanadi" deb belgilagan yozuvlar (tasdiqlangan miqdor = soni). */
  countedEntryIds: z.array(z.string().uuid()).max(200).optional().nullable(),
  confirm: z.boolean().optional(),
});
export type TransitionInput = z.infer<typeof TransitionInput>;

function roleForAudit(actor: Actor, acc: "full" | "precheck", evaluatorRole: string | null): string {
  if (acc === "precheck") return "dean";
  if (actor.grants.some((g) => g.role === "commission_chair")) return "commission_chair";
  return evaluatorRole ?? "commission";
}

export type TransitionResult = { submission: SubmissionDto; recalc: boolean };

export async function transitionSubmission(actor: Actor, id: string, input: TransitionInput, meta: RequestMeta = {}): Promise<TransitionResult> {
  const ctx = await loadSubCtx(id);
  const { row, criterion, period, tutor } = ctx;
  const from = row.status as KpiSubmissionStatus;
  const own = !!actor.tutorId && row.tutorId === actor.tutorId;
  const now = new Date();
  let set: Partial<typeof kpiSubmissions.$inferInsert> = {};
  let to: KpiSubmissionStatus = from;
  let review: { decision: "approve" | "reject" | "return" | "precheck_note"; role: string } | null = null;
  let recalc = false;
  let counted: { all: string[]; yes: string[] } | null = null;

  const dispute = row.type === "dispute";
  if (["submit", "withdraw", "resubmit"].includes(input.action)) {
    requirePermission(actor, "kpi.evidence.manage_own");
    if (!own) throw new NotFoundError();
    if (dispute) throw new InvalidTransitionError(from, input.action, [], "E'tiroz komissiyaga yuborilgan — uni o'zgartirib yoki qaytarib olib bo'lmaydi");
    if (!TUTOR_ACTIONS[from].includes(input.action)) throw new InvalidTransitionError(from, input.action, TUTOR_ACTIONS[from]);
    if (input.action === "withdraw") {
      if (row.reviewerId) throw new InvalidTransitionError(from, input.action, [], "Baholovchi dalilni olgan — qaytarib olib bo'lmaydi");
      if (period.status !== "open" && period.status !== "review") throw new PeriodClosedError();
      to = "draft";
      set = { submittedAt: null, dueAt: null };
    } else {
      await assertTutorCanEdit(period.status, from);
      if (input.confirm !== true) throw new ValidationError("Ma'lumotlar noto'g'ri", { confirm: "Ma'lumotlar to'g'riligini tasdiqlang" });
      // D-128: savatdagi fayl (files.deleted_at) dalil hisoblanmaydi.
      const items = await db
        .select({ n: count() })
        .from(kpiEvidenceItems)
        .where(and(eq(kpiEvidenceItems.submissionId, row.id), itemEntryAliveSql('"kpi_evidence_items"'), sql`(${kpiEvidenceItems.fileId} is null or exists (select 1 from files f where f.id = ${kpiEvidenceItems.fileId} and f.deleted_at is null))`));
      const hasNote = (row.note ?? "").trim().length > 0;
      if (criterion.evidenceRequired && !(items[0]?.n ?? 0) && !hasNote) {
        throw new ValidationError("Dalil yo'q", { items: "Kamida bitta yozuv (fayl bilan), havola yoki izoh qo'shing" });
      }
      // D-129: har yozuvda 1–5 fayl.
      const ents = await entryFileCounts(row.id);
      const problem = entriesSubmitProblem(ents);
      if (problem) throw new ValidationError(problem, { items: problem });
      const infected = await db
        .select({ n: count() })
        .from(kpiEvidenceItems)
        .innerJoin(files, eq(files.id, kpiEvidenceItems.fileId))
        .where(and(eq(kpiEvidenceItems.submissionId, row.id), eq(files.scanStatus, "infected"), isNull(files.deletedAt)));
      if (infected[0]?.n) throw new ValidationError("Xavfli fayl — bloklandi. Boshqa fayl yuklang.", { items: "Xavfli fayl" });
      const cal = await loadCalendar();
      to = "submitted";
      set = { submittedAt: now, dueAt: addWorkingDays(now, 3, cal), reviewerId: null, takenAt: null, ...(input.action === "resubmit" ? { attempt: row.attempt + 1 } : {}) };
      // D-129: quantity_capped — miqdor kiritilmagan bo'lsa, yozuvlar soni da'vo qilingan miqdor.
      if (criterion.kind === "quantity_capped" && row.quantity === null && ents.length) set.quantity = ents.length;
    }
  } else {
    requirePermission(actor, "kpi.evidence.review");
    if (own) throw new ForbiddenError("O'z dalilingizni baholay olmaysiz");
    const caps = await reviewerCaps(actor);
    const acc = reviewAccess(caps, { evaluatorRole: criterion.evaluatorRole, facultyId: tutor.facultyId, tutorUserId: tutor.userId }, actor.userId);
    if (!acc) throw new NotFoundError();
    if (period.status === "closed" || period.status === "archived") throw new PeriodClosedError();
    if (acc === "precheck" && !["precheck_note", "return"].includes(input.action)) throw new ForbiddenError("Dekan faqat izoh yoki qaytarish qila oladi");
    if (!REVIEW_ACTIONS[from].includes(input.action)) throw new InvalidTransitionError(from, input.action, REVIEW_ACTIONS[from]);
    const mineTaken = row.reviewerId === actor.userId;
    const comment = (input.comment ?? "").trim();
    const role = roleForAudit(actor, acc, criterion.evaluatorRole);
    switch (input.action) {
      case "take":
        if (row.reviewerId && !mineTaken) throw new ConflictError("Bu dalilni boshqa a'zo allaqachon oldi");
        to = "in_review";
        set = { reviewerId: actor.userId, takenAt: now };
        break;
      case "release":
        if (!mineTaken && !caps.chair) throw new ForbiddenError("Faqat olgan a'zo qo'yib yuboradi");
        to = "submitted";
        set = { reviewerId: null, takenAt: null };
        break;
      case "approve": {
        if (!mineTaken) throw new ForbiddenError("Avval dalilni oling");
        let score: number | null = null;
        let qty: number | null = null;
        if (dispute) {
          // Nizom §14: e'tiroz qanoatlantirilsa komissiya mezon balini qayta belgilaydi (override), izoh majburiy.
          if (input.score === null || input.score === undefined) throw new ValidationError("Yangi ball kiritilmagan", { score: "Majburiy (override)" });
          if (input.score > criterion.maxScore) throw new ValidationError("Ball maksimaldan katta", { score: `≤ ${criterion.maxScore}` });
          if (!comment) throw new ValidationError("Izoh majburiy", { comment: "Komissiya xulosasi (majburiy)" });
          score = Math.round(input.score * 100) / 100;
          to = "approved";
          set = { approvedScore: score, approvedQuantity: null, decidedAt: now };
          review = { decision: "approve", role };
          recalc = true;
          break;
        }
        if (criterion.kind === "manual_scale" || criterion.kind === "range") {
          if (input.score === null || input.score === undefined) throw new ValidationError("Ball kiritilmagan", { score: "Majburiy" });
          if (input.score > criterion.maxScore) throw new ValidationError("Ball maksimaldan katta", { score: `≤ ${criterion.maxScore}` });
          const step = Number((criterion.config as { step?: number }).step ?? 0.5);
          if (criterion.kind === "manual_scale" && Math.abs(input.score / step - Math.round(input.score / step)) > 1e-9) {
            throw new ValidationError("Ball qadami noto'g'ri", { score: `Qadam ${step}` });
          }
          score = input.score;
        }
        if (criterion.kind === "quantity_capped") {
          if (input.countedEntryIds) {
            // D-129: yozuvlar bo'yicha belgilash → miqdor (qo'lda kiritilgan miqdor bilan mos bo'lishi shart).
            const ents = await entryFileCounts(row.id);
            const cq = countedQuantity(
              ents.map((e) => e.id),
              input.countedEntryIds,
            );
            if (!cq.ok) throw new ValidationError(cq.message, { approvedQuantity: cq.message });
            if (input.approvedQuantity !== null && input.approvedQuantity !== undefined && input.approvedQuantity !== cq.quantity) {
              throw new ValidationError("Tasdiqlangan miqdor belgilangan yozuvlar soniga mos emas", { approvedQuantity: `Belgilangan: ${cq.quantity}` });
            }
            qty = cq.quantity;
            counted = { all: ents.map((e) => e.id), yes: cq.ids };
          } else {
            if (input.approvedQuantity === null || input.approvedQuantity === undefined) throw new ValidationError("Tasdiqlangan miqdor kiritilmagan", { approvedQuantity: "Majburiy" });
            qty = input.approvedQuantity;
          }
        }
        to = "approved";
        set = { approvedScore: score, approvedQuantity: qty, decidedAt: now };
        review = { decision: "approve", role };
        recalc = true;
        break;
      }
      case "return":
        if (dispute) throw new InvalidTransitionError(from, "return", ["approve", "reject"], "E'tiroz qaytarilmaydi — qanoatlantiring (yangi ball) yoki izoh bilan rad eting");
        if (!(await isFeatureEnabled("kpi.allow_return"))) throw new FeatureDisabledError("Qaytarish o'chirilgan");
        if (!comment) throw new ValidationError("Izoh majburiy", { comment: "Tyutor nimani tuzatishi kerak? (majburiy)" });
        if (from === "in_review" && !mineTaken && !caps.chair) throw new ForbiddenError("Dalil boshqa a'zoda");
        to = "returned";
        set = { reviewerId: null, takenAt: null, dueAt: null };
        review = { decision: "return", role };
        break;
      case "reject":
        if (!mineTaken) throw new ForbiddenError("Avval dalilni oling");
        if (!comment) throw new ValidationError("Izoh majburiy", { comment: "Rad etish sababi (majburiy)" });
        to = "rejected";
        set = { approvedScore: null, approvedQuantity: null, decidedAt: now };
        review = { decision: "reject", role };
        recalc = true;
        break;
      case "precheck_note":
        if (!comment) throw new ValidationError("Izoh majburiy", { comment: "Majburiy" });
        review = { decision: "precheck_note", role };
        break;
    }
  }

  assertVersion(input.version, row);
  const upd = await db
    .update(kpiSubmissions)
    .set({ ...set, status: to, version: row.version + 1, updatedAt: now })
    .where(and(eq(kpiSubmissions.id, row.id), eq(kpiSubmissions.version, row.version)))
    .returning({ id: kpiSubmissions.id });
  if (!upd.length) throw new ConflictError();
  if (review) {
    await db.insert(kpiReviews).values({
      submissionId: row.id,
      stageNo: row.currentStage,
      actorId: actor.userId,
      actorRole: review.role,
      decision: review.decision,
      score: review.decision === "approve" ? (set.approvedScore ?? null) : null,
      approvedQuantity: review.decision === "approve" ? (set.approvedQuantity ?? null) : null,
      comment: input.comment?.trim() || null,
    });
  }
  if (counted && counted.all.length) {
    const yes = new Set(counted.yes);
    const t = counted.all.filter((x) => yes.has(x));
    const f = counted.all.filter((x) => !yes.has(x));
    if (t.length) await db.update(kpiEvidenceEntries).set({ counted: true, updatedAt: now }).where(and(eq(kpiEvidenceEntries.submissionId, row.id), inArray(kpiEvidenceEntries.id, t)));
    if (f.length) await db.update(kpiEvidenceEntries).set({ counted: false, updatedAt: now }).where(and(eq(kpiEvidenceEntries.submissionId, row.id), inArray(kpiEvidenceEntries.id, f)));
  }
  await db.insert(kpiSubmissionEvents).values({ submissionId: row.id, actorId: actor.userId, fromStatus: from, toStatus: to, comment: input.comment?.trim() || null });
  await audit(actor, { action: `kpi.submission.${input.action}`, entity: "kpi_submission", entityId: row.id, facultyId: tutor.facultyId, before: { status: from }, after: { status: to, criterion: criterion.code, ...(counted ? { countedEntries: counted.yes, entries: counted.all.length } : {}) } }, meta);
  if (recalc) {
    const { recalcTutors } = await import("./results");
    await recalcTutors(period.id, [row.tutorId]).catch(() => undefined);
  }
  const [dto] = await toDtos([(await db.select().from(kpiSubmissions).where(eq(kpiSubmissions.id, row.id)).limit(1))[0]]);
  return { submission: dto, recalc };
}

/* ═════════════════════ Navbat ═════════════════════ */

export type QueueItemDto = {
  id: string;
  version: number;
  status: KpiSubmissionStatus;
  statusLabel: string;
  tutorId: string;
  tutorName: string;
  facultyName: string | null;
  criterionCode: string;
  criterionName: string;
  criterionKind: string;
  criterionMax: number;
  blockCode: string;
  part: "A" | "B";
  claimedValue: number | null;
  quantity: number | null;
  fileCount: number;
  /** D-129: yozuvlar soni (dalil sanog'i). */
  entryCount: number;
  attempt: number;
  submittedAt: string | null;
  dueAt: string | null;
  sla: SlaState | null;
  slaLabel: string;
  reviewerName: string | null;
  mine: boolean;
  access: "full" | "precheck";
  /** `dispute` — tyutor e'tirozi (nizom §14). */
  type: "evidence" | "dispute";
};

export type ReviewQueueDto =
  | { state: "forbidden" }
  | { state: "not_configured"; reason: "no_period" | "no_model"; message: string; periods: KpiPeriodDto[]; period: KpiPeriodDto | null }
  | {
      state: "ok";
      period: KpiPeriodDto;
      periods: KpiPeriodDto[];
      items: QueueItemDto[];
      counts: { overdue: number; today: number; normal: number; queue: number; mine: number; done: number; all: number };
      deanPrecheck: boolean;
      chair: boolean;
    };

export async function reviewQueue(actor: Actor, opts: { periodId?: string | null; tab?: "queue" | "done"; mine?: boolean; sla?: SlaState | null; q?: string | null }, now = new Date()): Promise<ReviewQueueDto> {
  if (!hasPermission(actor, "kpi.evidence.review")) return { state: "forbidden" };
  const caps = await reviewerCaps(actor);
  if (!canReviewAny(caps)) return { state: "forbidden" };
  const setup = await resolveKpiSetup(opts.periodId);
  if (!setup.ok) return { state: "not_configured", reason: setup.reason, message: setup.message, periods: setup.periods, period: setup.period };
  const { period, periods } = setup;
  const crit = await listCriteria({ a: period.aVersionId, b: period.bVersionId });
  const cmap = new Map(crit.map((c) => [c.id, c]));
  // D-123: yakuniy natijadan keyingi e'tirozlar (`appeal`) — alohida rais navbatida (`/kpi/appeals`).
  const where: SQL[] = [eq(kpiSubmissions.periodId, period.id), isNull(kpiSubmissions.deletedAt), sql`${kpiSubmissions.status} <> 'draft'`, sql`${kpiSubmissions.type} <> 'appeal'`];
  const rows = await db
    .select({
      s: kpiSubmissions,
      tutorName: employees.fullName,
      tutorUserId: tutors.userId,
      facultyId: tutors.facultyId,
      facultyName: sql<string | null>`${departments.name}->>'uz'`,
      files: sql<number>`(select count(*)::int from kpi_evidence_items i join files f on f.id = i.file_id and f.deleted_at is null where i.submission_id = ${kpiSubmissions.id} and ${itemEntryAliveSql("i")})`,
      entries: sql<number>`(select count(*)::int from kpi_evidence_entries e where e.submission_id = ${kpiSubmissions.id} and ${entryAliveSql("e")})`,
      reviewerName: users.name,
    })
    .from(kpiSubmissions)
    .innerJoin(tutors, eq(tutors.id, kpiSubmissions.tutorId))
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .leftJoin(departments, eq(departments.id, tutors.facultyId))
    .leftJoin(users, eq(users.id, kpiSubmissions.reviewerId))
    .where(and(...where))
    .orderBy(asc(sql`coalesce(${kpiSubmissions.dueAt}, ${kpiSubmissions.updatedAt})`), asc(employees.fullName));
  const cal = await loadCalendar();
  const all: QueueItemDto[] = [];
  for (const r of rows) {
    const c = cmap.get(r.s.criterionId);
    if (!c) continue;
    const acc = reviewAccess(caps, { evaluatorRole: c.evaluatorRole, facultyId: r.facultyId, tutorUserId: r.tutorUserId }, actor.userId);
    if (!acc) continue;
    const status = r.s.status as KpiSubmissionStatus;
    const active = status === "submitted" || status === "in_review";
    const due = active ? r.s.dueAt : null;
    all.push({
      id: r.s.id,
      version: r.s.version,
      status,
      statusLabel: STATUS_LABELS[status],
      tutorId: r.s.tutorId,
      tutorName: r.tutorName,
      facultyName: r.facultyName,
      criterionCode: c.code,
      criterionName: c.name,
      criterionKind: c.kind,
      criterionMax: c.maxScore,
      blockCode: c.blockCode,
      part: c.part,
      claimedValue: numOrNull(r.s.claimedValue),
      quantity: r.s.quantity,
      fileCount: Number(r.files ?? 0),
      entryCount: Number(r.entries ?? 0),
      attempt: r.s.attempt,
      submittedAt: iso(r.s.submittedAt),
      dueAt: iso(r.s.dueAt),
      sla: slaState(now, due, cal),
      slaLabel: due ? slaLabel(now, due, cal) : "—",
      reviewerName: r.reviewerName,
      mine: r.s.reviewerId === actor.userId,
      access: acc,
      type: r.s.type === "dispute" ? "dispute" : "evidence",
    });
  }
  const queue = all.filter((i) => i.status === "submitted" || i.status === "in_review");
  const done = all.filter((i) => !(i.status === "submitted" || i.status === "in_review"));
  const tab = opts.tab ?? "queue";
  let items = tab === "done" ? done : queue;
  if (tab === "queue" && opts.mine) items = items.filter((i) => i.mine || (i.status === "submitted" && !i.reviewerName));
  if (tab === "queue" && opts.sla) items = items.filter((i) => i.sla === opts.sla);
  const q = opts.q?.trim().toLowerCase();
  if (q) items = items.filter((i) => i.tutorName.toLowerCase().includes(q) || i.criterionCode.toLowerCase().includes(q) || i.criterionName.toLowerCase().includes(q));
  return {
    state: "ok",
    period,
    periods,
    items,
    counts: {
      overdue: queue.filter((i) => i.sla === "overdue").length,
      today: queue.filter((i) => i.sla === "today").length,
      normal: queue.filter((i) => i.sla === "normal").length,
      queue: queue.length,
      mine: queue.filter((i) => i.mine).length,
      done: done.length,
      all: all.length,
    },
    deanPrecheck: caps.deanEnabled,
    chair: caps.chair,
  };
}

/** Baholash drawer'i uchun: dalil + mezon + tyutor (scope bilan). */
export async function getReviewItem(actor: Actor, id: string) {
  requirePermission(actor, "kpi.evidence.review");
  const ctx = await loadSubCtx(id);
  const caps = await reviewerCaps(actor);
  const access = reviewAccess(caps, { evaluatorRole: ctx.criterion.evaluatorRole, facultyId: ctx.tutor.facultyId, tutorUserId: ctx.tutor.userId }, actor.userId);
  if (!access) throw new NotFoundError();
  const [dto] = await toDtos([ctx.row]);
  return { submission: dto, criterion: ctx.criterion, tutor: { id: ctx.tutor.id, fullName: ctx.tutor.fullName, facultyName: ctx.tutor.facultyName }, periodStatus: ctx.period.status, access, mine: ctx.row.reviewerId === actor.userId, norm: await reviewNorm(ctx.period.id, ctx.criterion, dto) };
}

export type ReviewNormDto = { target: string; actual: number | null; unit: "count" | "pct"; rule: string; note: string | null; suggest: number | null; actualSource?: "tutor" | "system" };

/** D-123: komissiya oynasi uchun "kerak N · tyutor ko'rsatkichi M" va (sozlama + norma `suggest`) tavsiya ball. */
async function reviewNorm(periodId: string, c: CriterionRow, s: SubmissionDto): Promise<ReviewNormDto | null> {
  const { criterionNorm, getNormSettings } = await import("./norms");
  const { normTargetText, suggestScore, RULE_LABEL } = await import("./norms-apply");
  const n = await criterionNorm(periodId, c.part, c.code);
  if (!n) return null;
  let actual = c.kind === "quantity_capped" ? s.quantity : s.claimedValue;
  let actualSource: "tutor" | "system" = "tutor";
  // D-126: ota-onalar bilan ishlash mezoni — tyutor ko'rsatkich kiritmagan bo'lsa, ERP aloqa jurnalidagi davr yozuvlari soni.
  if ((actual === null || actual === undefined) && n.unit === "count") {
    const { PARENTS_CRITERION_RE } = await import("./metrics");
    if (PARENTS_CRITERION_RE.test(c.name)) {
      const [p] = await db.select({ s: kpiPeriods.startsOn, e: kpiPeriods.endsOn }).from(kpiPeriods).where(eq(kpiPeriods.id, periodId)).limit(1);
      if (p) {
        const { contactsCountByTutor } = await import("../parents/service");
        actual = (await contactsCountByTutor([s.tutorId], p.s, p.e)).get(s.tutorId) ?? 0;
        actualSource = "system";
      }
    }
  }
  const step = Number((c.config as { step?: number }).step ?? 0.5) || 0.5;
  const st = await getNormSettings();
  const suggest = c.kind === "manual_scale" && n.suggest && st.suggestScore ? suggestScore(n, c.maxScore, step, actual) : null;
  return { target: normTargetText(n), actual: actual ?? null, unit: n.unit, rule: RULE_LABEL[n.rule], note: n.note ?? null, suggest, actualSource };
}

/** Tyutorning o'z dalili (drawer). Boshqa tyutor dalili — 404 (mavjudligi oshkor qilinmaydi). */
export async function getOwnSubmission(actor: Actor, id: string) {
  requirePermission(actor, "kpi.evidence.manage_own");
  const ctx = await loadSubCtx(id);
  if (!actor.tutorId || ctx.row.tutorId !== actor.tutorId) throw new NotFoundError();
  const [dto] = await toDtos([ctx.row]);
  return { submission: dto, criterion: ctx.criterion };
}

/** Fayl egasi zanjiri: `files → evidence → submission → tutor` (§0.11). */
export async function assertFileAccess(actor: Actor, fileId: string): Promise<typeof files.$inferSelect> {
  const fid = assertUuid(fileId);
  // D-123: ish beruvchi modelining ichki buyruq fayli — KPI ko'ra oladigan har kim (tyutorlar ham tanishadi).
  const [doc] = await db
    .select({ f: files })
    .from(files)
    .innerJoin(kpiModelVersions, eq(kpiModelVersions.approvalDocFileId, files.id))
    .where(and(eq(files.id, fid), isNull(files.deletedAt)))
    .limit(1);
  if (doc) {
    if (!hasPermission(actor, "kpi.read") && !hasPermission(actor, "kpi.models.manage")) throw new NotFoundError();
    return doc.f;
  }
  const [r] = await db
    .select({ f: files, sub: kpiEvidenceItems.submissionId })
    .from(files)
    .innerJoin(kpiEvidenceItems, eq(kpiEvidenceItems.fileId, files.id))
    .where(and(eq(files.id, fid), isNull(files.deletedAt)))
    .limit(1);
  if (!r) throw new NotFoundError();
  await getSubmission(actor, r.sub); // scope (404)
  return r.f;
}


/* ═════════════════════ E'tiroz (dispute, nizom §14) ═════════════════════ */

export const DisputeInput = z.object({
  periodId: z.string().uuid(),
  criterionId: z.string().uuid(),
  note: z.string().trim().min(20, "E'tiroz asosini batafsil yozing (kamida 20 belgi)").max(4000),
  urls: z.array(zUrl).max(10).optional(),
  confirm: z.boolean().optional(),
});
export type DisputeInput = z.infer<typeof DisputeInput>;

/**
 * Tyutor baholangan mezon bo'yicha e'tiroz bildiradi: davr `open`/`review`, mezon natijasi hisoblangan (`kpi_scores` qatori bor),
 * mezon bo'yicha bitta e'tiroz. To'g'ridan-to'g'ri `submitted` (SLA 3 ish kuni) — komissiya override (yangi ball + izoh) yoki rad (izoh).
 */
export async function fileDispute(actor: Actor, raw: DisputeInput, meta: RequestMeta = {}): Promise<SubmissionDto> {
  requirePermission(actor, "kpi.evidence.manage_own");
  const input = parseInput(DisputeInput, raw);
  if (!actor.tutorId) throw new ForbiddenError("Faqat tyutor e'tiroz bildiradi");
  if (input.confirm !== true) throw new ValidationError("Ma'lumotlar noto'g'ri", { confirm: "E'tiroz asosi to'g'riligini tasdiqlang" });
  const c = await criterionOfPeriod(input.periodId, input.criterionId);
  const p = await getPeriodRow(input.periodId);
  if (p.status !== "open" && p.status !== "review") throw new PeriodClosedError("E'tiroz faqat ochiq yoki ko'rib chiqish bosqichidagi davrda bildiriladi");
  const scored = (await db.execute(
    sql`select score, status from kpi_scores where period_id = ${p.id} and tutor_id = ${actor.tutorId} and criterion_code = ${c.code} limit 1`,
  )) as unknown as { rows?: { score: string | null; status: string }[] };
  const sc = scored.rows?.[0];
  if (!sc) throw new ValidationError("Bu mezon hali baholanmagan — e'tiroz natija hisoblangandan keyin bildiriladi", { criterionId: "Baholanmagan" });
  const [ex] = await db
    .select({ id: kpiSubmissions.id })
    .from(kpiSubmissions)
    .where(and(eq(kpiSubmissions.periodId, p.id), eq(kpiSubmissions.tutorId, actor.tutorId), eq(kpiSubmissions.criterionId, c.id), eq(kpiSubmissions.type, "dispute"), isNull(kpiSubmissions.deletedAt)))
    .limit(1);
  if (ex) throw new ConflictError("Bu mezon bo'yicha e'tiroz allaqachon bildirilgan");
  const now = new Date();
  const cal = await loadCalendar();
  const scoreAtFiling = sc.score === null ? null : Number(sc.score);
  const [row] = await db
    .insert(kpiSubmissions)
    .values({
      periodId: p.id,
      tutorId: actor.tutorId,
      criterionId: c.id,
      type: "dispute",
      status: "submitted",
      note: input.note,
      claimedValue: null,
      fields: { scoreAtFiling, statusAtFiling: sc.status },
      submittedAt: now,
      dueAt: addWorkingDays(now, 3, cal),
    })
    .returning({ id: kpiSubmissions.id });
  if (input.urls?.length) await db.insert(kpiEvidenceItems).values(input.urls.map((url) => ({ submissionId: row.id, kind: "url", url })));
  await db.insert(kpiSubmissionEvents).values({ submissionId: row.id, actorId: actor.userId, fromStatus: null, toStatus: "submitted", comment: "e'tiroz" });
  await audit(actor, { action: "kpi.dispute.create", entity: "kpi_submission", entityId: row.id, after: { criterion: c.code, scoreAtFiling } }, meta);
  return getSubmission(actor, row.id);
}
