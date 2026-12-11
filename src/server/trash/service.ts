/**
 * D-128 · Savat (korzina). Alohida jadval YO'Q — mavjud yumshoq o'chirish ustunlaridan yig'iladi (UNION):
 *   visit            — `visits.deleted_at` (+ `deleted_by`, `deleted_reason`), faqat `source = 'erp'`;
 *   visit_file       — `files.deleted_at` + `deleted_by` (bog'lanish `visit_files` saqlanadi);
 *   kpi_submission   — `kpi_submissions.deleted_at`;
 *   kpi_entry        — `kpi_evidence_entries.deleted_at` (D-129: dalil yozuvi; fayllari yozuv bilan birga yashirinadi va tiklanadi);
 *   kpi_file         — `files.deleted_at` + `deleted_by` (bog'lanish `kpi_evidence_items` saqlanadi);
 *   parent_contact   — `parent_contacts.deleted_at`;
 *   kpi_model_draft  — `kpi_model_versions.deleted_at` (status = draft; model ham birga o'chgan bo'lsa `deleted_with_model`).
 * Ko'rish/tiklash/butunlay o'chirish qoidalari — `rules.ts` (sof). Hamma amal audit: `trash.restore`, `trash.purge`, `trash.settings`.
 * Arizalar (`social_applications`) — HEMIS keshi, ERP'da o'chirish yo'q (savatda ham yo'q).
 */
import "server-only";
import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { appSettings } from "../../db/schema/settings";
import { files, kpiEvidenceEntries, kpiEvidenceItems, kpiSubmissionEvents, kpiSubmissions } from "../../db/schema/kpi-evidence";
import { kpiModels, kpiModelVersions, kpiPeriods } from "../../db/schema/kpi";
import { parentContacts } from "../../db/schema/parents";
import { visitFiles, visits } from "../../db/schema/visits";
import { writeAudit } from "../auth/audit";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../http/errors";
import { assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { closedQuarterOn } from "./periods";
import {
  canPurgeTrash,
  canRestoreTrash,
  canSeeAllTrash,
  decidedBlock,
  isClosedPeriod,
  isSuperadmin,
  isTrashKind,
  LOCKED_DELETE_MESSAGE,
  PERIOD_CLOSED_RESTORE_MESSAGE,
  purgeDue,
  TRASH_DAYS_MAX,
  TRASH_DAYS_MIN,
  TRASH_KIND_LABEL,
  TRASH_KINDS,
  TRASH_SETTINGS_DEFAULTS,
  type TrashKind,
  type TrashSettings,
} from "./rules";

type Raw = Record<string, unknown>;
const rowsOf = (r: unknown): Raw[] => ((r as { rows?: Raw[] }).rows ?? []) as Raw[];
const iso = (v: unknown): string | null => (v == null ? null : (v instanceof Date ? v : new Date(String(v))).toISOString());

const VISIT_KIND: Record<string, string> = { home: "Uyiga", dorm: "TTJ", rent: "Ijara", online: "Onlayn", other: "Boshqa" };
const FILE_KIND: Record<string, string> = { photo: "Foto", act: "Akt" };
const CONTACT_KIND: Record<string, string> = { call: "Qo'ng'iroq", meeting: "Uchrashuv", parents_meeting: "Ota-onalar yig'ilishi", message: "Xat-xabar", online: "Onlayn" };
const SUB_STATUS: Record<string, string> = { draft: "qoralama", returned: "qaytarilgan", submitted: "yuborilgan", in_review: "ko'rib chiqilmoqda", approved: "tasdiqlangan", rejected: "rad etilgan" };

/** Barcha savat manbalari (bir xil ustunlar). */
function trashUnion(): SQL {
  return sql`
    select 'visit'::text as kind, v.id, s.full_name as title, v.kind as sub, v.visited_at as at, v.tutor_id as owner_tutor_id, v.deleted_by, v.deleted_at,
           v.deleted_reason as reason, s.faculty_id, null::uuid as parent_id, null::text as extra
      from visits v join students s on s.id = v.student_id
     where v.deleted_at is not null and v.source = 'erp'
    union all
    select 'visit_file', x.id, x.title, x.sub, x.at, x.owner_tutor_id, x.deleted_by, x.deleted_at, x.reason, x.faculty_id, x.parent_id, x.extra from (
      select distinct on (f.id) f.id, s.full_name as title, vf.kind as sub, v.visited_at as at, v.tutor_id as owner_tutor_id, f.deleted_by, f.deleted_at,
             f.deleted_reason as reason, s.faculty_id, v.id as parent_id, f.original_name as extra
        from files f join visit_files vf on vf.file_id = f.id join visits v on v.id = vf.visit_id join students s on s.id = v.student_id
       where f.deleted_at is not null and f.deleted_by is not null
       order by f.id, (v.deleted_at is null) desc, vf.created_at) x
    union all
    select 'kpi_submission', ks.id, c.name->>'uz', p.name, ks.created_at, ks.tutor_id, ks.deleted_by, ks.deleted_at, ks.deleted_reason, t.faculty_id, ks.period_id, ks.status
      from kpi_submissions ks join kpi_criteria c on c.id = ks.criterion_id join kpi_periods p on p.id = ks.period_id join tutors t on t.id = ks.tutor_id
     where ks.deleted_at is not null
    union all
    select 'kpi_entry', e.id, e.title, p.name, e.created_at, ks.tutor_id, e.deleted_by, e.deleted_at, e.deleted_reason, t.faculty_id, ks.id, c.name->>'uz'
      from kpi_evidence_entries e join kpi_submissions ks on ks.id = e.submission_id join kpi_criteria c on c.id = ks.criterion_id
      join kpi_periods p on p.id = ks.period_id join tutors t on t.id = ks.tutor_id
     where e.deleted_at is not null
    union all
    select 'kpi_file', x.id, x.title, x.sub, x.at, x.owner_tutor_id, x.deleted_by, x.deleted_at, x.reason, x.faculty_id, x.parent_id, x.extra from (
      select distinct on (f.id) f.id, c.name->>'uz' as title, p.name as sub, f.created_at as at, ks.tutor_id as owner_tutor_id, f.deleted_by, f.deleted_at,
             f.deleted_reason as reason, t.faculty_id, ks.id as parent_id, f.original_name as extra
        from files f join kpi_evidence_items i on i.file_id = f.id join kpi_submissions ks on ks.id = i.submission_id
        join kpi_criteria c on c.id = ks.criterion_id join kpi_periods p on p.id = ks.period_id join tutors t on t.id = ks.tutor_id
       where f.deleted_at is not null and f.deleted_by is not null
       order by f.id, i.created_at) x
    union all
    select 'parent_contact', pc.id, s.full_name, pc.kind, (pc.contacted_on::text || 'T12:00:00+05:00')::timestamptz, pc.tutor_id, pc.deleted_by, pc.deleted_at,
           pc.deleted_reason, s.faculty_id, null::uuid, pc.topic
      from parent_contacts pc join students s on s.id = pc.student_id
     where pc.deleted_at is not null
    union all
    select 'kpi_model_draft', mv.id, m.name->>'uz', m.part, mv.created_at, null::uuid, mv.deleted_by, mv.deleted_at, mv.deleted_reason, null::uuid, m.id, mv.version_no::text
      from kpi_model_versions mv join kpi_models m on m.id = mv.model_id
     where mv.deleted_at is not null and mv.status = 'draft'`;
}

/** Ko'rish doirasi: superadmin/admin — hammasi; qolganlar — o'zi o'chirgan yoki o'ziga tegishli (tyutor). */
function visibleWhere(actor: Actor): SQL {
  if (canSeeAllTrash(actor)) return sql`true`;
  const own = sql`t.deleted_by = ${actor.userId}::uuid`;
  return actor.tutorId ? sql`(${own} or t.owner_tutor_id = ${actor.tutorId}::uuid)` : own;
}

export const TrashFilter = z.object({
  kind: z.enum(TRASH_KINDS).optional(),
  deletedBy: z.string().uuid().optional(),
  faculty: z.string().uuid().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
  size: z.coerce.number().int().min(5).max(100).optional(),
});
export type TrashFilter = z.infer<typeof TrashFilter>;

/** URL parametrlaridan (noto'g'ri qiymat — e'tiborsiz). */
export function parseTrashFilter(sp: Record<string, string | undefined> | URLSearchParams): TrashFilter {
  const get = (k: string) => (sp instanceof URLSearchParams ? (sp.get(k) ?? undefined) : sp[k]) || undefined;
  const out: TrashFilter = {};
  for (const k of ["kind", "deletedBy", "faculty", "from", "to", "page", "size"] as const) {
    const one = TrashFilter.shape[k].safeParse(get(k));
    if (one.success && one.data !== undefined) (out as Record<string, unknown>)[k] = one.data;
  }
  return out;
}

export type TrashItemDto = {
  key: string;
  kind: TrashKind;
  kindLabel: string;
  id: string;
  title: string;
  detail: string;
  deletedAt: string;
  deletedById: string | null;
  deletedByName: string | null;
  reason: string | null;
  facultyName: string | null;
  canRestore: boolean;
  canPurge: boolean;
  /** Avtomatik tozalash yoqilgan bo'lsa — qachon butunlay o'chadi. */
  purgeAt: string | null;
};

export type TrashList = {
  items: TrashItemDto[];
  total: number;
  page: number;
  size: number;
  /** Hammaning savatini ko'radi (superadmin/admin) — "Kim o'chirgan"/"Fakultet" filtrlari. */
  all: boolean;
  canPurge: boolean;
  settings: TrashSettings;
  deleters: { id: string; name: string }[];
  faculties: { id: string; name: string }[];
};

const dd = (v: unknown) => {
  const s = iso(v);
  return s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : "";
};
const ddTk = (v: unknown) => {
  if (v == null) return "";
  const d = new Date((v instanceof Date ? v : new Date(String(v))).getTime() + 5 * 3600_000);
  return dd(d);
};

/** Nom/izoh — ID emas (talaba F.I.O., mezon nomi, model nomi). */
export function describeTrashRow(r: Raw): { title: string; detail: string } {
  const kind = r.kind as TrashKind;
  const title = String(r.title ?? "—");
  const sub = (r.sub as string | null) ?? "";
  const extra = (r.extra as string | null) ?? "";
  switch (kind) {
    case "visit":
      return { title, detail: `Tashrif ${ddTk(r.at)} · ${VISIT_KIND[sub] ?? sub}` };
    case "visit_file":
      return { title: `${FILE_KIND[sub] ?? sub}: ${extra}`, detail: `${title} · tashrif ${ddTk(r.at)}` };
    case "kpi_submission":
      return { title, detail: `${sub} · ${SUB_STATUS[extra] ?? extra}` };
    case "kpi_entry":
      return { title, detail: `${extra} · ${sub}` };
    case "kpi_file":
      return { title: extra, detail: `${title} · ${sub}` };
    case "parent_contact":
      return { title, detail: `${CONTACT_KIND[sub] ?? sub} · ${ddTk(r.at)} · ${extra}`.slice(0, 200) };
    case "kpi_model_draft":
      return { title: `${title} · v${extra}`, detail: `${sub === "B" ? "Ish beruvchi" : "Nizom"} modeli qoralamasi` };
  }
}

/* ═════════════════ Sozlamalar ═════════════════ */

const SETTINGS_KEY = "trash";
let settingsCache: { v: TrashSettings; at: number } | null = null;

export async function getTrashSettings(): Promise<TrashSettings> {
  if (settingsCache && Date.now() - settingsCache.at < 60_000) return settingsCache.v;
  const [r] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, SETTINGS_KEY)).limit(1);
  const raw = (r?.value ?? {}) as Partial<TrashSettings>;
  const v: TrashSettings = {
    autoPurge: typeof raw.autoPurge === "boolean" ? raw.autoPurge : TRASH_SETTINGS_DEFAULTS.autoPurge,
    days: Number.isInteger(raw.days) && raw.days! >= TRASH_DAYS_MIN && raw.days! <= TRASH_DAYS_MAX ? raw.days! : TRASH_SETTINGS_DEFAULTS.days,
  };
  settingsCache = { v, at: Date.now() };
  return v;
}

export const TrashSettingsInput = z
  .object({
    autoPurge: z.boolean(),
    days: z.number().int().min(TRASH_DAYS_MIN, `Kamida ${TRASH_DAYS_MIN} kun`).max(TRASH_DAYS_MAX, `Ko'pi bilan ${TRASH_DAYS_MAX} kun`),
  })
  .strict();

/** Faqat superadmin. */
export async function saveTrashSettings(actor: Actor, input: unknown, meta: RequestMeta = {}): Promise<TrashSettings> {
  if (!isSuperadmin(actor)) throw new ForbiddenError("Savat sozlamasini faqat superadmin o'zgartiradi");
  const p = TrashSettingsInput.safeParse(input);
  if (!p.success) throw new ValidationError(undefined, Object.fromEntries(p.error.issues.map((i) => [String(i.path[0] ?? "days"), i.message])));
  const before = await getTrashSettings();
  await db
    .insert(appSettings)
    .values({ key: SETTINGS_KEY, value: p.data, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: appSettings.key, set: { value: p.data, updatedBy: actor.userId, updatedAt: new Date() } });
  settingsCache = null;
  await audit(actor, { action: "trash.settings", entity: "app_settings", entityId: null, before: { ...before }, after: { ...p.data } }, meta);
  return p.data;
}

/* ═════════════════ Ro'yxat ═════════════════ */

function filterWhere(actor: Actor, f: TrashFilter): SQL {
  const parts: SQL[] = [visibleWhere(actor)];
  if (f.kind) parts.push(sql`t.kind = ${f.kind}`);
  if (f.deletedBy) parts.push(sql`t.deleted_by = ${f.deletedBy}::uuid`);
  if (f.faculty) parts.push(sql`t.faculty_id = ${f.faculty}::uuid`);
  if (f.from) parts.push(sql`t.deleted_at >= (${f.from} || 'T00:00:00+05:00')::timestamptz`);
  if (f.to) parts.push(sql`t.deleted_at < ((${f.to} || 'T00:00:00+05:00')::timestamptz + interval '1 day')`);
  return sql.join(parts, sql` and `);
}

export async function listTrash(actor: Actor, f: TrashFilter = {}, now = new Date()): Promise<TrashList> {
  await maybeAutoPurge(now).catch(() => undefined);
  const settings = await getTrashSettings();
  const all = canSeeAllTrash(actor);
  const size = f.size ?? 25;
  const page = f.page ?? 1;
  const rows = rowsOf(
    await db.execute(sql`
      select t.*, u.name as deleted_by_name, d.name->>'uz' as faculty_name, count(*) over() as total
        from (${trashUnion()}) t
        left join users u on u.id = t.deleted_by
        left join departments d on d.id = t.faculty_id
       where ${filterWhere(actor, f)}
       order by t.deleted_at desc, t.id
       limit ${size} offset ${(page - 1) * size}`),
  );
  const items = rows.map<TrashItemDto>((r) => {
    const own = { deletedBy: (r.deleted_by as string | null) ?? null, ownerTutorId: (r.owner_tutor_id as string | null) ?? null };
    const deletedAt = iso(r.deleted_at)!;
    return {
      key: `${r.kind}:${r.id}`,
      kind: r.kind as TrashKind,
      kindLabel: TRASH_KIND_LABEL[r.kind as TrashKind] ?? String(r.kind),
      id: String(r.id),
      ...describeTrashRow(r),
      deletedAt,
      deletedById: own.deletedBy,
      deletedByName: (r.deleted_by_name as string | null) ?? null,
      reason: (r.reason as string | null) ?? null,
      facultyName: (r.faculty_name as string | null) ?? null,
      canRestore: canRestoreTrash(actor, own),
      canPurge: canPurgeTrash(actor),
      purgeAt: settings.autoPurge ? new Date(new Date(deletedAt).getTime() + settings.days * 86_400_000).toISOString() : null,
    };
  });
  const total = Number(rows[0]?.total ?? 0);
  const deleters = rowsOf(
    await db.execute(sql`select distinct t.deleted_by as id, u.name from (${trashUnion()}) t join users u on u.id = t.deleted_by where ${visibleWhere(actor)} order by u.name`),
  ).map((r) => ({ id: String(r.id), name: String(r.name) }));
  const faculties = all
    ? rowsOf(await db.execute(sql`select id, name->>'uz' as name from departments where kind = 'faculty' and active order by 2`)).map((r) => ({ id: String(r.id), name: String(r.name) }))
    : [];
  return { items, total, page, size, all, canPurge: canPurgeTrash(actor), settings, deleters, faculties };
}

/** Menyu badge'i — ko'rinadigan savat yozuvlari soni. */
export async function countTrash(actor: Actor): Promise<number> {
  const [r] = rowsOf(await db.execute(sql`select count(*)::int as n from (${trashUnion()}) t where ${visibleWhere(actor)}`));
  return Number(r?.n ?? 0);
}

async function loadItem(actor: Actor, kind: string, id: string): Promise<Raw> {
  if (!isTrashKind(kind)) throw new NotFoundError();
  const iid = assertUuid(id);
  const [r] = rowsOf(
    await db.execute(sql`select t.*, u.name as deleted_by_name from (${trashUnion()}) t left join users u on u.id = t.deleted_by
      where t.kind = ${kind} and t.id = ${iid}::uuid and ${visibleWhere(actor)} limit 1`),
  );
  if (!r) throw new NotFoundError("Savatda topilmadi");
  return r;
}

const summary = (r: Raw) => ({ kind: r.kind, ...describeTrashRow(r), deletedAt: iso(r.deleted_at), reason: r.reason ?? null });

/* ═════════════════ Tiklash ═════════════════ */

/** Tiklash: egasi yoki superadmin; tegishli qoidalar qayta tekshiriladi (yopilgan davr, qaror, limit, dublikat). */
export async function restoreTrashItem(actor: Actor, kind: string, id: string, meta: RequestMeta = {}, now = new Date()): Promise<{ kind: TrashKind; title: string }> {
  const r = await loadItem(actor, kind, id);
  if (!canRestoreTrash(actor, { deletedBy: (r.deleted_by as string | null) ?? null, ownerTutorId: (r.owner_tutor_id as string | null) ?? null })) {
    throw new ForbiddenError("Faqat o'chirgan foydalanuvchi, egasi yoki superadmin tiklay oladi");
  }
  const k = r.kind as TrashKind;
  const iid = String(r.id);
  switch (k) {
    case "visit":
      await restoreVisit(iid);
      break;
    case "visit_file":
      await restoreVisitFile(iid);
      break;
    case "kpi_submission":
      await restoreSubmission(iid, actor);
      break;
    case "kpi_entry":
      await restoreKpiEntry(iid);
      break;
    case "kpi_file":
      await restoreKpiFile(iid);
      break;
    case "parent_contact":
      await restoreContact(iid, now);
      break;
    case "kpi_model_draft":
      await restoreModelDraft(iid);
      break;
  }
  await audit(actor, { action: "trash.restore", entity: k, entityId: iid, facultyId: (r.faculty_id as string | null) ?? null, before: summary(r) }, meta);
  return { kind: k, title: describeTrashRow(r).title };
}

async function restoreVisit(id: string) {
  const [v] = await db.select().from(visits).where(eq(visits.id, id)).limit(1);
  if (!v?.deletedAt) throw new NotFoundError("Savatda topilmadi");
  const { lockedPeriodOf, autoReviewVisits } = await import("../visits/review");
  const closed = await lockedPeriodOf(v.visitedAt);
  if (closed) throw new ConflictError(`"${closed}" — ${PERIOD_CLOSED_RESTORE_MESSAGE.toLowerCase()}`, { reason: "period_closed" });
  if (decidedBlock(v.reviewStatus)) throw new ConflictError(LOCKED_DELETE_MESSAGE, { reason: "decided" });
  await db
    .update(visits)
    .set({ deletedAt: null, deletedBy: null, deletedReason: null, version: sql`${visits.version} + 1`, updatedAt: new Date() })
    .where(eq(visits.id, id));
  await autoReviewVisits([id]).catch(() => undefined);
}

async function restoreVisitFile(fileId: string) {
  const links = await db
    .select({ visitId: visitFiles.visitId, kind: visitFiles.kind, deletedAt: visits.deletedAt, status: visits.reviewStatus, visitedAt: visits.visitedAt })
    .from(visitFiles)
    .innerJoin(visits, eq(visits.id, visitFiles.visitId))
    .where(eq(visitFiles.fileId, fileId));
  const alive = links.filter((l) => !l.deletedAt);
  if (!alive.length) throw new ConflictError("Tashrif savatda — avval tashrifni tiklang", { reason: "parent_deleted" });
  if (alive.some((l) => decidedBlock(l.status))) throw new ConflictError("Tasdiqlangan/rad etilgan tashrifga faylni tiklab bo'lmaydi", { reason: "decided" });
  const { lockedPeriodOf, autoReviewVisits } = await import("../visits/review");
  const closed = await lockedPeriodOf(alive[0].visitedAt);
  if (closed) throw new ConflictError(`"${closed}" — ${PERIOD_CLOSED_RESTORE_MESSAGE.toLowerCase()}`, { reason: "period_closed" });
  const kind = alive[0].kind as "photo" | "act";
  const { VISIT_FILE_LIMITS } = await import("../visits/files");
  const [{ n }] = rowsOf(
    await db.execute(sql`select count(*)::int as n from visit_files vf join files f on f.id = vf.file_id and f.deleted_at is null where vf.visit_id = ${alive[0].visitId}::uuid and vf.kind = ${kind}`),
  ) as { n: number }[];
  if (Number(n) >= VISIT_FILE_LIMITS[kind]) throw new ConflictError(`Tashrifda ${VISIT_FILE_LIMITS[kind]} ta ${kind === "photo" ? "foto" : "akt"} bor — tiklab bo'lmaydi`, { reason: "limit" });
  await db.update(files).set({ deletedAt: null, deletedBy: null, deletedReason: null }).where(eq(files.id, fileId));
  if (kind === "photo") await autoReviewVisits(alive.map((l) => l.visitId)).catch(() => undefined);
}

async function periodOf(periodId: string) {
  const [p] = await db.select({ status: kpiPeriods.status, name: kpiPeriods.name }).from(kpiPeriods).where(eq(kpiPeriods.id, periodId)).limit(1);
  return p ?? null;
}

/** KPI: davr yakunlangan → yo'q; tyutor tahrirlay oladigan holat (open, yoki review + returned) bo'lishi kerak. */
function assertKpiEditable(p: { status: string; name: string } | null, subStatus: string, type: string) {
  if (!p || isClosedPeriod(p.status)) {
    if (type === "appeal" && p) return; // e'tiroz yopilgan davrga beriladi (oyna — appeals.ts)
    throw new ConflictError(`${p ? `"${p.name}" — ` : ""}${PERIOD_CLOSED_RESTORE_MESSAGE.toLowerCase()}`, { reason: "period_closed" });
  }
  if (type === "appeal") return;
  if (!(p.status === "open" || (p.status === "review" && subStatus === "returned"))) throw new ConflictError("Topshirish muddati tugagan — tiklab bo'lmaydi", { reason: "period_review" });
}

async function restoreSubmission(id: string, actor: Actor) {
  const [s] = await db.select().from(kpiSubmissions).where(eq(kpiSubmissions.id, id)).limit(1);
  if (!s?.deletedAt) throw new NotFoundError("Savatda topilmadi");
  if (decidedBlock(s.status)) throw new ConflictError(LOCKED_DELETE_MESSAGE, { reason: "decided" });
  assertKpiEditable(await periodOf(s.periodId), s.status, s.type);
  const [dup] = await db
    .select({ id: kpiSubmissions.id })
    .from(kpiSubmissions)
    .where(and(eq(kpiSubmissions.periodId, s.periodId), eq(kpiSubmissions.tutorId, s.tutorId), eq(kpiSubmissions.criterionId, s.criterionId), eq(kpiSubmissions.type, s.type), isNull(kpiSubmissions.deletedAt)))
    .limit(1);
  if (dup) throw new ConflictError("Bu mezon bo'yicha yangi dalil mavjud — tiklab bo'lmaydi", { reason: "duplicate" });
  await db
    .update(kpiSubmissions)
    .set({ deletedAt: null, deletedBy: null, deletedReason: null, version: sql`${kpiSubmissions.version} + 1`, updatedAt: new Date() })
    .where(eq(kpiSubmissions.id, id));
  await db.insert(kpiSubmissionEvents).values({ submissionId: id, actorId: actor.userId, fromStatus: s.status, toStatus: s.status, comment: "savatdan tiklandi" });
}

/** D-129: yozuv — dalil savatda emas, qaror qilinmagan, tahrir holatida (draft/returned), davr ochiq, yozuvlar chegarasi. */
async function restoreKpiEntry(entryId: string) {
  const [row] = await db
    .select({ e: kpiEvidenceEntries, s: kpiSubmissions })
    .from(kpiEvidenceEntries)
    .innerJoin(kpiSubmissions, eq(kpiSubmissions.id, kpiEvidenceEntries.submissionId))
    .where(eq(kpiEvidenceEntries.id, entryId))
    .limit(1);
  if (!row?.e.deletedAt) throw new NotFoundError("Savatda topilmadi");
  const { e, s } = row;
  if (s.deletedAt) throw new ConflictError("Dalil savatda — avval dalilni tiklang", { reason: "parent_deleted" });
  if (decidedBlock(s.status)) throw new ConflictError("Tasdiqlangan/rad etilgan hujjatga yozuvni tiklab bo'lmaydi", { reason: "decided" });
  if (!(s.status === "draft" || s.status === "returned")) throw new ConflictError("Ko'rib chiqilayotgan dalilga yozuvni tiklab bo'lmaydi", { reason: "in_review" });
  const p = await periodOf(s.periodId);
  assertKpiEditable(p, s.status, s.type);
  const { maxEntriesForCriterion } = await import("../kpi/entries");
  const [c] = rowsOf(await db.execute(sql`select code, kind, config from kpi_criteria where id = ${s.criterionId}::uuid`)) as { code: string; kind: string; config: Record<string, unknown> }[];
  const limit = await maxEntriesForCriterion({ code: c?.code ?? null, kind: c?.kind ?? "", config: c?.config ?? {} });
  const [{ n }] = rowsOf(await db.execute(sql`select count(*)::int as n from kpi_evidence_entries where submission_id = ${s.id}::uuid and deleted_at is null`)) as { n: number }[];
  if (Number(n) >= limit) throw new ConflictError(`Dalilda ${limit} ta yozuv bor — tiklab bo'lmaydi`, { reason: "limit" });
  await db.update(kpiEvidenceEntries).set({ deletedAt: null, deletedBy: null, deletedReason: null, updatedAt: new Date() }).where(eq(kpiEvidenceEntries.id, entryId));
  // Yozuv bilan bir vaqtda savatga tushgan fayllar (0018 ko'chirishi) ham qaytadi.
  await db.execute(sql`update files set deleted_at = null, deleted_by = null, deleted_reason = null
    where deleted_at = ${e.deletedAt} and id in (select file_id from kpi_evidence_items where entry_id = ${entryId}::uuid)`);
}

async function restoreKpiFile(fileId: string) {
  const [link] = await db
    .select({ s: kpiSubmissions, entryId: kpiEvidenceItems.entryId })
    .from(kpiEvidenceItems)
    .innerJoin(kpiSubmissions, eq(kpiSubmissions.id, kpiEvidenceItems.submissionId))
    .where(eq(kpiEvidenceItems.fileId, fileId))
    .limit(1);
  if (!link) throw new NotFoundError("Savatda topilmadi");
  const s = link.s;
  if (s.deletedAt) throw new ConflictError("Dalil savatda — avval dalilni tiklang", { reason: "parent_deleted" });
  if (decidedBlock(s.status)) throw new ConflictError("Tasdiqlangan/rad etilgan hujjatga faylni tiklab bo'lmaydi", { reason: "decided" });
  const editable = s.type === "appeal" ? s.status === "draft" : s.status === "draft" || s.status === "returned";
  if (!editable) throw new ConflictError("Ko'rib chiqilayotgan dalilga faylni tiklab bo'lmaydi", { reason: "in_review" });
  assertKpiEditable(await periodOf(s.periodId), s.status, s.type);
  // D-129: yozuvdagi fayl — yozuv faol bo'lishi va yozuvga ≤ 5 fayl; yozuvsiz (e'tiroz) — dalilga ≤ 5.
  const { MAX_FILES_PER_SUBMISSION } = await import("../kpi/files");
  const { getEvidenceFileLimits } = await import("../kpi/evidence-settings");
  const MAX_FILES_PER_ENTRY = link.entryId ? (await getEvidenceFileLimits()).filesPerEntry : 0;
  if (link.entryId) {
    const [e] = await db.select({ deletedAt: kpiEvidenceEntries.deletedAt }).from(kpiEvidenceEntries).where(eq(kpiEvidenceEntries.id, link.entryId)).limit(1);
    if (!e || e.deletedAt) throw new ConflictError("Yozuv savatda — avval yozuvni tiklang", { reason: "parent_deleted" });
  }
  const scope = link.entryId ? sql`i.entry_id = ${link.entryId}::uuid` : sql`i.submission_id = ${s.id}::uuid and i.entry_id is null`;
  const max = link.entryId ? MAX_FILES_PER_ENTRY : MAX_FILES_PER_SUBMISSION;
  const [{ n }] = rowsOf(
    await db.execute(sql`select count(*)::int as n from kpi_evidence_items i join files f on f.id = i.file_id and f.deleted_at is null where ${scope}`),
  ) as { n: number }[];
  if (Number(n) >= max) throw new ConflictError(`${link.entryId ? "Yozuvda" : "Dalilda"} ${max} ta fayl bor — tiklab bo'lmaydi`, { reason: "limit" });
  await db.update(files).set({ deletedAt: null, deletedBy: null, deletedReason: null }).where(eq(files.id, fileId));
}

async function restoreContact(id: string, now: Date) {
  const [c] = await db.select().from(parentContacts).where(eq(parentContacts.id, id)).limit(1);
  if (!c?.deletedAt) throw new NotFoundError("Savatda topilmadi");
  const closed = await closedQuarterOn(String(c.contactedOn));
  if (closed) throw new ConflictError(`"${closed}" — ${PERIOD_CLOSED_RESTORE_MESSAGE.toLowerCase()}`, { reason: "period_closed" });
  await db
    .update(parentContacts)
    .set({ deletedAt: null, deletedBy: null, deletedReason: null, version: sql`${parentContacts.version} + 1`, updatedAt: now })
    .where(eq(parentContacts.id, id));
}

async function restoreModelDraft(id: string) {
  const [v] = await db.select().from(kpiModelVersions).where(eq(kpiModelVersions.id, id)).limit(1);
  if (!v?.deletedAt || v.status !== "draft") throw new NotFoundError("Savatda topilmadi");
  const [m] = await db.select().from(kpiModels).where(eq(kpiModels.id, v.modelId)).limit(1);
  if (!m) throw new NotFoundError("Model topilmadi");
  if (m.deletedAt && !v.deletedWithModel) throw new ConflictError("Model o'chirilgan — avval modelning boshqa qoralamasini tiklang", { reason: "parent_deleted" });
  await db.transaction(async (tx) => {
    if (m.deletedAt) await tx.update(kpiModels).set({ deletedAt: null }).where(eq(kpiModels.id, m.id));
    await tx
      .update(kpiModelVersions)
      .set({ deletedAt: null, deletedBy: null, deletedReason: null, deletedWithModel: false, version: sql`${kpiModelVersions.version} + 1` })
      .where(eq(kpiModelVersions.id, id));
  });
}

/* ═════════════════ Butunlay o'chirish ═════════════════ */

/** Bog'lanishsiz qolgan fayl qatorlari va disk fayllari (boshqa joyda ishlatilmasa). */
async function dropOrphanFiles(ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const { removeStoredFile } = await import("../kpi/files");
  let n = 0;
  for (const fid of [...new Set(ids)]) {
    const used = rowsOf(
      await db.execute(sql`select 1 from visit_files where file_id = ${fid}::uuid union all select 1 from kpi_evidence_items where file_id = ${fid}::uuid
        union all select 1 from kpi_model_versions where approval_doc_file_id = ${fid}::uuid limit 1`),
    );
    if (used.length) continue;
    const [f] = await db.delete(files).where(eq(files.id, fid)).returning({ storageKey: files.storageKey });
    if (f) {
      await removeStoredFile(f);
      n++;
    }
  }
  return n;
}

async function purgeRow(kind: TrashKind, id: string): Promise<{ files: number }> {
  switch (kind) {
    case "visit": {
      const fids = (await db.select({ id: visitFiles.fileId }).from(visitFiles).where(eq(visitFiles.visitId, id))).map((x) => x.id);
      await db.delete(visits).where(and(eq(visits.id, id), sql`${visits.deletedAt} is not null`));
      return { files: await dropOrphanFiles(fids) };
    }
    case "visit_file": {
      await db.delete(visitFiles).where(eq(visitFiles.fileId, id));
      return { files: await dropOrphanFiles([id]) };
    }
    case "kpi_submission": {
      const fids = (await db.select({ id: kpiEvidenceItems.fileId }).from(kpiEvidenceItems).where(eq(kpiEvidenceItems.submissionId, id))).map((x) => x.id).filter((x): x is string => !!x);
      await db.delete(kpiSubmissions).where(and(eq(kpiSubmissions.id, id), sql`${kpiSubmissions.deletedAt} is not null`));
      return { files: await dropOrphanFiles(fids) };
    }
    case "kpi_entry": {
      const fids = (await db.select({ id: kpiEvidenceItems.fileId }).from(kpiEvidenceItems).where(eq(kpiEvidenceItems.entryId, id))).map((x) => x.id).filter((x): x is string => !!x);
      await db.delete(kpiEvidenceEntries).where(and(eq(kpiEvidenceEntries.id, id), sql`${kpiEvidenceEntries.deletedAt} is not null`));
      return { files: await dropOrphanFiles(fids) };
    }
    case "kpi_file": {
      await db.delete(kpiEvidenceItems).where(eq(kpiEvidenceItems.fileId, id));
      return { files: await dropOrphanFiles([id]) };
    }
    case "parent_contact":
      await db.delete(parentContacts).where(and(eq(parentContacts.id, id), sql`${parentContacts.deletedAt} is not null`));
      return { files: 0 };
    case "kpi_model_draft": {
      const [v] = await db.select().from(kpiModelVersions).where(eq(kpiModelVersions.id, id)).limit(1);
      if (!v) return { files: 0 };
      await db.transaction(async (tx) => {
        await tx.delete(kpiModelVersions).where(and(eq(kpiModelVersions.id, id), sql`${kpiModelVersions.deletedAt} is not null`, eq(kpiModelVersions.status, "draft")));
        if (v.deletedWithModel) {
          const rest = await tx.select({ id: kpiModelVersions.id }).from(kpiModelVersions).where(eq(kpiModelVersions.modelId, v.modelId)).limit(1);
          if (!rest.length) await tx.delete(kpiModels).where(and(eq(kpiModels.id, v.modelId), sql`${kpiModels.deletedAt} is not null`));
        }
      });
      return { files: await dropOrphanFiles(v.approvalDocFileId ? [v.approvalDocFileId] : []) };
    }
  }
}

/** Butunlay o'chirish — faqat superadmin (savatdagi yozuv). Audit `trash.purge`. */
export async function purgeTrashItem(actor: Actor, kind: string, id: string, meta: RequestMeta = {}): Promise<{ kind: TrashKind; title: string }> {
  if (!canPurgeTrash(actor)) throw new ForbiddenError("Butunlay o'chirish faqat superadmin uchun");
  const r = await loadItem(actor, kind, id);
  const k = r.kind as TrashKind;
  const res = await purgeRow(k, String(r.id));
  await audit(actor, { action: "trash.purge", entity: k, entityId: String(r.id), facultyId: (r.faculty_id as string | null) ?? null, before: summary(r), after: { files: res.files, mode: "manual" } }, meta);
  return { kind: k, title: describeTrashRow(r).title };
}

/* ═════════════════ Avtomatik tozalash ═════════════════ */

const g = globalThis as unknown as { __trashPurgeAt?: number };

/** Sozlama yoqilgan bo'lsa — `days` kundan eski yozuvlar (tizim nomidan, audit `trash.purge` mode=auto). */
export async function purgeExpired(now = new Date()): Promise<{ purged: number; files: number }> {
  const s = await getTrashSettings();
  if (!s.autoPurge) return { purged: 0, files: 0 };
  const cutoff = new Date(now.getTime() - s.days * 86_400_000);
  const rows = rowsOf(await db.execute(sql`select t.* from (${trashUnion()}) t where t.deleted_at <= ${cutoff.toISOString()}::timestamptz order by t.deleted_at limit 500`));
  let purged = 0;
  let fcount = 0;
  for (const r of rows) {
    if (!purgeDue(new Date(String(iso(r.deleted_at))), now, s)) continue;
    const res = await purgeRow(r.kind as TrashKind, String(r.id));
    purged++;
    fcount += res.files;
    await writeAudit({ action: "trash.purge", entity: String(r.kind), entityId: String(r.id), actorUserId: null, actorLabel: "Tizim (avtomatik tozalash)", facultyId: (r.faculty_id as string | null) ?? null, before: summary(r), after: { files: res.files, mode: "auto", days: s.days } });
  }
  return { purged, files: fcount };
}

/** Dev/Next ichida: ko'pi bilan soatiga bir marta (prod — worker `cleanup` ishi). */
async function maybeAutoPurge(now: Date): Promise<void> {
  if (g.__trashPurgeAt && now.getTime() - g.__trashPurgeAt < 3600_000) return;
  g.__trashPurgeAt = now.getTime();
  await purgeExpired(now);
}

/** Worker: `cleanup` (03:30, `DEFAULT_SCHEDULE`) → savatni avtomatik tozalash (sozlama o'chiq bo'lsa — hech narsa). */
export async function registerTrashJobs(): Promise<void> {
  const { registerJob } = await import("../jobs/registry");
  registerJob({ kind: "cleanup", owner: "B3", maxAttempts: 1, handler: async () => purgeExpired() });
}
