/**
 * D-126 · Ota-ona bilan aloqa jurnali (talaba bo'yicha): tur, sana, kim bilan, mavzu, natija, keyingi qadam, ixtiyoriy telefon.
 * Ruxsatlar — `access.ts`. Telefon secret-box (`parent_contacts.phone_enc`), ko'rish — `students.read_sensitive` + audit
 * `parents.contact.phone.view`. KPI metrikasi `parents.contacts_count` — `contactsCountByTutor`.
 */
import "server-only";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { PARENT_CONTACT_KINDS, PARENT_CONTACT_WITH, parentContacts, type ParentContactKind, type ParentContactWith } from "../../db/schema/parents";
import { students } from "../../db/schema/students";
import { tutors } from "../../db/schema/people";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../http/errors";
import { assertVersion } from "../http/lock";
import { assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { parseInput, zDate, zId } from "../http/validation";
import { resolveScope } from "../rbac";
import { open as openSealed, seal } from "../security/secret-box";
import { canCreateContact, canEditContact, canReadContacts, canViewContactPhone, maskPhone } from "./access";

const AAD_PHONE = "parent_contacts.phone_enc";
export const CONTACT_TEXT_MAX = 1000;

export const KIND_LABEL: Record<ParentContactKind, string> = {
  call: "Qo'ng'iroq",
  meeting: "Uchrashuv",
  parents_meeting: "Ota-onalar yig'ilishi",
  message: "Xat-xabar",
  online: "Onlayn",
};
export const WITH_LABEL: Record<ParentContactWith, string> = { father: "Ota", mother: "Ona", guardian: "Vasiy" };

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Ko'pi bilan ${max} belgi`)
    .transform((s) => (s ? s : null))
    .nullable()
    .optional();

export const ContactInput = z
  .object({
    studentId: zId,
    kind: z.enum(PARENT_CONTACT_KINDS, "Aloqa turini tanlang"),
    contactedOn: zDate,
    contactWith: z.enum(PARENT_CONTACT_WITH, "Kim bilan — tanlang"),
    topic: z.string().trim().min(3, "Mavzuni yozing (kamida 3 belgi)").max(300, "Ko'pi bilan 300 belgi"),
    result: opt(CONTACT_TEXT_MAX),
    nextStep: opt(500),
    phone: z
      .string()
      .trim()
      .transform((s) => s.replace(/[\s()-]/g, ""))
      .refine((s) => s === "" || /^\+?\d{9,15}$/.test(s), "Telefon: 9–15 raqam (masalan +998901234567)")
      .nullable()
      .optional(),
  })
  .strict();
export type ContactInput = z.input<typeof ContactInput>;

export const ContactPatch = ContactInput.omit({ studentId: true }).extend({ version: z.number().int().min(1) });

export type ParentContactDto = {
  id: string;
  studentId: string;
  studentName: string;
  tutorId: string;
  tutorName: string;
  kind: ParentContactKind;
  contactedOn: string;
  contactWith: ParentContactWith;
  topic: string;
  result: string | null;
  nextStep: string | null;
  hasPhone: boolean;
  canViewPhone: boolean;
  canEdit: boolean;
  version: number;
  createdAt: string;
};

const todayTashkent = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

function checkDate(d: string, now = new Date()): string {
  const today = todayTashkent(now);
  if (d > today) throw new ValidationError("Sana kelajakda", { contactedOn: "Kelajakdagi sana bo'lishi mumkin emas" });
  const min = todayTashkent(new Date(now.getTime() - 366 * 24 * 3600_000));
  if (d < min) throw new ValidationError("Sana juda eski", { contactedOn: "1 yildan eski yozuv kiritilmaydi" });
  return d;
}

type Subject = { id: string; facultyId: string | null; assignedTutorId: string | null };

async function subjectOf(studentId: string): Promise<Subject> {
  const id = assertUuid(studentId);
  const [s] = await db
    .select({
      id: students.id,
      facultyId: students.facultyId,
      assignedTutorId: sql<string | null>`(select ts.tutor_id from tutor_students ts where ts.student_id = ${students.id} and ts.valid_to is null order by ts.valid_from desc limit 1)`,
    })
    .from(students)
    .where(eq(students.id, id))
    .limit(1);
  if (!s) throw new NotFoundError();
  return s;
}

const assignedTo = async (studentId: string, tutorId: string | null) =>
  !!tutorId &&
  ((await db.execute(sql`select 1 from tutor_students where student_id = ${studentId}::uuid and tutor_id = ${tutorId}::uuid and valid_to is null limit 1`)) as unknown as { rows?: unknown[] }).rows?.length;

const cols = {
  id: parentContacts.id,
  studentId: parentContacts.studentId,
  studentName: students.fullName,
  facultyId: students.facultyId,
  tutorId: parentContacts.tutorId,
  tutorName: sql<string>`coalesce((select e.full_name from employees e where e.id = ${tutors.employeeId}), '—')`,
  kind: parentContacts.kind,
  contactedOn: parentContacts.contactedOn,
  contactWith: parentContacts.contactWith,
  topic: parentContacts.topic,
  result: parentContacts.result,
  nextStep: parentContacts.nextStep,
  phoneEnc: parentContacts.phoneEnc,
  version: parentContacts.version,
  createdAt: parentContacts.createdAt,
  assignedToActorTutor: sql<boolean>`false`,
};

function base(actorTutorId: string | null) {
  return db
    .select({
      ...cols,
      assignedToActorTutor: actorTutorId
        ? sql<boolean>`exists (select 1 from tutor_students ts where ts.student_id = ${parentContacts.studentId} and ts.tutor_id = ${actorTutorId}::uuid and ts.valid_to is null)`
        : sql<boolean>`false`,
    })
    .from(parentContacts)
    .innerJoin(students, eq(students.id, parentContacts.studentId))
    .innerJoin(tutors, eq(tutors.id, parentContacts.tutorId));
}
type Row = Awaited<ReturnType<ReturnType<typeof base>["where"]>>[number];

function toDto(actor: Actor, r: Row, now = new Date()): ParentContactDto {
  const subj = { facultyId: r.facultyId ?? null, assignedToActor: r.assignedToActorTutor === true, authorTutorId: r.tutorId };
  return {
    id: r.id,
    studentId: r.studentId,
    studentName: r.studentName,
    tutorId: r.tutorId,
    tutorName: r.tutorName,
    kind: r.kind as ParentContactKind,
    contactedOn: String(r.contactedOn),
    contactWith: r.contactWith as ParentContactWith,
    topic: r.topic,
    result: r.result,
    nextStep: r.nextStep,
    hasPhone: !!r.phoneEnc,
    canViewPhone: !!r.phoneEnc && canViewContactPhone(actor, subj),
    canEdit: canEditContact(actor, { tutorId: r.tutorId, createdAt: r.createdAt }, now),
    version: r.version,
    createdAt: r.createdAt.toISOString(),
  };
}

/** Talaba kartasi: shu talaba bo'yicha barcha yozuvlar (scope — `canReadContacts`). */
export async function listStudentContacts(actor: Actor, studentId: string): Promise<{ items: ParentContactDto[]; canCreate: boolean }> {
  const s = await subjectOf(studentId);
  const mine = !!actor.tutorId && s.assignedTutorId === actor.tutorId ? true : !!(await assignedTo(s.id, actor.tutorId));
  const anyAuthored = actor.tutorId
    ? ((await db.select({ id: parentContacts.id }).from(parentContacts).where(and(eq(parentContacts.studentId, s.id), eq(parentContacts.tutorId, actor.tutorId), isNull(parentContacts.deletedAt))).limit(1)).length > 0)
    : false;
  if (!canReadContacts(actor, { facultyId: s.facultyId, assignedToActor: mine, authorTutorId: anyAuthored ? actor.tutorId : null })) throw new NotFoundError();
  const rows = await base(actor.tutorId).where(and(eq(parentContacts.studentId, s.id), isNull(parentContacts.deletedAt))).orderBy(desc(parentContacts.contactedOn), desc(parentContacts.createdAt));
  // Tyutor (self scope): faqat o'zi biriktirilgan talaba yoki o'z yozuvlari.
  const sc = resolveScope(actor, "students.read");
  const visible = rows.filter((r) => sc.kind === "all" || (sc.kind === "limited" && ((r.facultyId && sc.facultyIds.includes(r.facultyId)) || mine || r.tutorId === actor.tutorId)));
  return { items: visible.map((r) => toDto(actor, r)), canCreate: canCreateContact(actor) && mine };
}

/** Tyutor sahifasi: tyutor yozgan yozuvlar (davr bo'yicha ixtiyoriy). */
export async function listTutorContacts(actor: Actor, tutorId: string, window?: { from: string; to: string }): Promise<{ items: ParentContactDto[]; byKind: Record<string, number> }> {
  const tid = assertUuid(tutorId);
  const sc = resolveScope(actor, "students.read");
  if (sc.kind === "none") throw new ForbiddenError();
  const scopeSql =
    sc.kind === "all"
      ? undefined
      : sql`(${sc.facultyIds.length ? sql`${students.facultyId} in (${sql.join(
          sc.facultyIds.map((f) => sql`${f}::uuid`),
          sql`, `,
        )})` : sql`false`} or ${sc.self && actor.tutorId ? sql`${parentContacts.tutorId} = ${actor.tutorId}::uuid` : sql`false`})`;
  const rows = await base(actor.tutorId)
    .where(
      and(
        eq(parentContacts.tutorId, tid),
        isNull(parentContacts.deletedAt),
        window ? sql`${parentContacts.contactedOn} between ${window.from}::date and ${window.to}::date` : undefined,
        scopeSql,
      ),
    )
    .orderBy(desc(parentContacts.contactedOn), desc(parentContacts.createdAt))
    .limit(500);
  const byKind: Record<string, number> = {};
  for (const r of rows) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
  return { items: rows.map((r) => toDto(actor, r)), byKind };
}

const sealPhone = (p: string | null | undefined) => (p ? seal(p, AAD_PHONE) : null);

export async function createContact(actor: Actor, raw: unknown, meta: RequestMeta = {}, now = new Date()): Promise<ParentContactDto> {
  if (!canCreateContact(actor)) throw new ForbiddenError("Aloqa yozuvini faqat tyutor kiritadi");
  const input = parseInput(ContactInput, raw);
  const s = await subjectOf(input.studentId);
  if (!(await assignedTo(s.id, actor.tutorId))) throw new NotFoundError("Talaba topilmadi yoki sizga biriktirilmagan");
  const contactedOn = checkDate(input.contactedOn, now);
  const [row] = await db
    .insert(parentContacts)
    .values({
      studentId: s.id,
      tutorId: actor.tutorId!,
      kind: input.kind,
      contactedOn,
      contactWith: input.contactWith,
      topic: input.topic,
      result: input.result ?? null,
      nextStep: input.nextStep ?? null,
      phoneEnc: sealPhone(input.phone),
      createdBy: actor.userId,
    })
    .returning({ id: parentContacts.id });
  await audit(actor, { action: "parents.contact.create", entity: "parent_contact", entityId: row.id, facultyId: s.facultyId, after: { studentId: s.id, kind: input.kind, contactedOn, contactWith: input.contactWith, phone: !!input.phone } }, meta);
  const [r] = await base(actor.tutorId).where(eq(parentContacts.id, row.id)).limit(1);
  return toDto(actor, r, now);
}

async function loadOwn(actor: Actor, id: string, now: Date) {
  const cid = assertUuid(id);
  const [r] = await base(actor.tutorId)
    .where(and(eq(parentContacts.id, cid), isNull(parentContacts.deletedAt)))
    .limit(1);
  if (!r || r.tutorId !== actor.tutorId) throw new NotFoundError();
  if (!canEditContact(actor, { tutorId: r.tutorId, createdAt: r.createdAt }, now)) throw new ForbiddenError("Yozuvni faqat 7 kun ichida o'zgartirish mumkin");
  return r;
}

export async function updateContact(actor: Actor, id: string, raw: unknown, meta: RequestMeta = {}, now = new Date()): Promise<ParentContactDto> {
  const input = parseInput(ContactPatch, raw);
  const cur = await loadOwn(actor, id, now);
  assertVersion(input.version, { version: cur.version });
  const contactedOn = checkDate(input.contactedOn, now);
  await db
    .update(parentContacts)
    .set({
      kind: input.kind,
      contactedOn,
      contactWith: input.contactWith,
      topic: input.topic,
      result: input.result ?? null,
      nextStep: input.nextStep ?? null,
      // Telefon: bo'sh qoldirilsa — eskisi saqlanadi (maskalangan, klientga yuborilmaydi); yangi qiymat — almashtiradi.
      ...(input.phone ? { phoneEnc: sealPhone(input.phone) } : {}),
      version: sql`${parentContacts.version} + 1`,
      updatedAt: now,
    })
    .where(eq(parentContacts.id, cur.id));
  await audit(actor, { action: "parents.contact.update", entity: "parent_contact", entityId: cur.id, facultyId: cur.facultyId, before: { kind: cur.kind, contactedOn: String(cur.contactedOn) }, after: { kind: input.kind, contactedOn, phoneChanged: !!input.phone } }, meta);
  const [r] = await base(actor.tutorId).where(eq(parentContacts.id, cur.id)).limit(1);
  return toDto(actor, r, now);
}

/** D-128: savatga (`deleted_at/by/reason`); sana yakunlangan KPI choragiga tushsa — 409 (KPI `parents.contacts_count` o'zgarmasin). */
export async function deleteContact(actor: Actor, id: string, meta: RequestMeta = {}, now = new Date(), reason: string | null = null): Promise<void> {
  const cur = await loadOwn(actor, id, now);
  const { closedQuarterOn } = await import("../trash/periods");
  const closed = await closedQuarterOn(String(cur.contactedOn));
  if (closed) throw new ConflictError(`"${closed}" yakunlangan — yozuvni o'chirib bo'lmaydi`, { reason: "period_closed" });
  const note = (reason ?? "").trim().slice(0, 500) || null;
  await db
    .update(parentContacts)
    .set({ deletedAt: now, deletedBy: actor.userId, deletedReason: note, version: sql`${parentContacts.version} + 1`, updatedAt: now })
    .where(and(eq(parentContacts.id, cur.id), isNull(parentContacts.deletedAt)));
  await audit(actor, { action: "parents.contact.delete", entity: "parent_contact", entityId: cur.id, facultyId: cur.facultyId, before: { kind: cur.kind, contactedOn: String(cur.contactedOn) }, after: { trash: true, reason: note } }, meta);
}

/** Telefonni ochish: `students.read_sensitive` scope + audit. */
export async function revealContactPhone(actor: Actor, id: string, meta: RequestMeta = {}): Promise<{ phone: string | null; masked: string | null }> {
  const cid = assertUuid(id);
  const [r] = await base(actor.tutorId)
    .where(and(eq(parentContacts.id, cid), isNull(parentContacts.deletedAt)))
    .limit(1);
  if (!r) throw new NotFoundError();
  const subj = { facultyId: r.facultyId ?? null, assignedToActor: r.assignedToActorTutor === true, authorTutorId: r.tutorId };
  if (!canReadContacts(actor, subj)) throw new NotFoundError();
  if (!canViewContactPhone(actor, subj)) throw new ForbiddenError("Telefonni ko'rish huquqi yo'q");
  const phone = r.phoneEnc ? openSealed(r.phoneEnc, AAD_PHONE) : null;
  await audit(actor, { action: "parents.contact.phone.view", entity: "parent_contact", entityId: r.id, facultyId: r.facultyId ?? null, after: { studentId: r.studentId } }, meta);
  return { phone, masked: maskPhone(phone) };
}

/** KPI `parents.contacts_count`: tyutor × davr (`contacted_on` ∈ [startsOn, endsOn]) — o'chirilmagan yozuvlar soni. */
export async function contactsCountByTutor(tutorIds: string[], startsOn: string, endsOn: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const id of tutorIds) out.set(id, 0);
  if (!tutorIds.length) return out;
  const res = await db.execute(sql`
    select tutor_id, count(*)::int n from parent_contacts
     where deleted_at is null and tutor_id in (${sql.join(
       tutorIds.map((x) => sql`${x}::uuid`),
       sql`, `,
     )}) and contacted_on between ${startsOn}::date and ${endsOn}::date
     group by 1`);
  for (const r of ((res as unknown as { rows?: { tutor_id: string; n: number }[] }).rows ?? [])) out.set(String(r.tutor_id), Number(r.n));
  return out;
}
