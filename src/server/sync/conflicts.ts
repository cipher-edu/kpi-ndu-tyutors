/**
 * B1 — sinxron konfliktlari (`sync_conflicts`, hozircha faqat `tutor_links`) — admin uchun tushunarli ko'rinish va yechim (I-QX08).
 *
 * Konflikt turlari (`tutor-links.ts` yozadi):
 *  - guruh ikki+ tyutorda (`details.reason = shared_group`, `hemis_id` — guruh) → talabalar avtomatik biriktirilmagan;
 *  - talaba ikki tyutorda (`hemis_id` — talaba) → birinchisi qoldirilgan;
 *  - qo'lda biriktirish HEMIS'dan farq qiladi (`details.kept = manual`) → qo'lda biriktirish saqlangan.
 * Yechim: `choose` (admin tyutorni tanlaydi — guruh/talaba shu tyutorga biriktiriladi, qolganlari yopiladi) yoki `ignore`
 * (hozirgi holat qoldiriladi). Ikkalasi ham `resolved_at/by` + `details.resolution` + audit (`sync.conflict.resolve`).
 * Yechilgan konflikt keyingi sinxronda qayta ochilmaydi (`tutor-links.ts` `openConflict`).
 */
import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { NotFoundError, ValidationError } from "../http/errors";
import { audit, tashkentDate, type Actor, type RequestMeta } from "../http/service";
import { requirePermission } from "../rbac";

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (v: unknown) => (v == null ? null : new Date(v instanceof Date ? v.getTime() : String(v)).toISOString());

type Details = { groupId?: string; tutorIds?: string[]; reason?: string; kept?: string; resolution?: string };

export type SyncConflictView = {
  id: string;
  resource: string;
  kind: string;
  /** `group` — guruh ikki tyutorda; `student` — talaba ikki tyutorda yoki qo'lda biriktirish HEMIS'dan farq qiladi. */
  object: { type: "group" | "student" | "unknown"; id: string | null; name: string };
  tutors: { id: string; name: string }[];
  /** Odam tilidagi sabab. */
  reason: string;
  /** Hozirgi holat va yechim bo'yicha maslahat. */
  hint: string;
  at: string | null;
};

/** Ochiq konfliktlar ro'yxati — nomlar bilan (D-66: ID emas, nom). */
export async function describeConflicts(rows: Record<string, unknown>[]): Promise<SyncConflictView[]> {
  const ds = rows.map((r) => ({ r, d: (r.details ?? {}) as Details }));
  const tutorIds = [...new Set(ds.flatMap(({ d }) => (d.tutorIds ?? []).filter((x) => UUID.test(String(x)))))];
  const groupIds = [...new Set(ds.map(({ d }) => d.groupId).filter((x): x is string => !!x && UUID.test(x)))];
  const studentHemis = [...new Set(ds.filter(({ d }) => !d.groupId).map(({ r }) => r.hemis_id).filter((x) => x != null).map(Number))];
  const ids = (xs: string[]) => sql.join(xs.map((x) => sql`${x}::uuid`), sql`, `);
  const [tRows, gRows, sRows] = await Promise.all([
    tutorIds.length ? db.execute(sql`select t.id, e.full_name as name from tutors t join employees e on e.id = t.employee_id where t.id in (${ids(tutorIds)})`).then(rowsOf) : [],
    groupIds.length
      ? db.execute(sql`select g.id, g.name, d.name->>'uz' as faculty from groups g left join departments d on d.id = g.faculty_id where g.id in (${ids(groupIds)})`).then(rowsOf)
      : [],
    studentHemis.length
      ? db
          .execute(sql`select s.id, s.hemis_id, s.full_name as name, g.name as grp from students s left join groups g on g.id = s.group_id where s.hemis_id in (${sql.join(studentHemis.map((h) => sql`${h}`), sql`, `)})`)
          .then(rowsOf)
      : [],
  ]);
  const tName = new Map(tRows.map((x) => [String(x.id), String(x.name)]));
  const gMap = new Map(gRows.map((x) => [String(x.id), x]));
  const sMap = new Map(sRows.map((x) => [Number(x.hemis_id), x]));
  return ds.map(({ r, d }) => {
    const tutors = (d.tutorIds ?? []).map((id) => ({ id: String(id), name: tName.get(String(id)) ?? "Tyutor topilmadi (nofaol)" }));
    const names = tutors.map((t) => t.name).join(", ");
    if (d.groupId) {
      const g = gMap.get(d.groupId);
      return {
        id: String(r.id),
        resource: String(r.resource),
        kind: String(r.kind),
        object: { type: "group" as const, id: d.groupId, name: g ? `${String(g.name)}${g.faculty ? ` (${String(g.faculty)})` : ""}` : "Guruh topilmadi" },
        tutors,
        reason: `Guruh bir nechta tyutorga biriktirilgan: ${names}`,
        hint: "Guruh talabalari avtomatik biriktirilmadi. Guruh qaysi tyutorniki ekanini tanlang.",
        at: iso(r.created_at),
      };
    }
    const s = r.hemis_id == null ? undefined : sMap.get(Number(r.hemis_id));
    const manual = d.kept === "manual";
    return {
      id: String(r.id),
      resource: String(r.resource),
      kind: String(r.kind),
      object: { type: s ? ("student" as const) : ("unknown" as const), id: s ? String(s.id) : null, name: s ? `${String(s.name)}${s.grp ? ` · ${String(s.grp)}` : ""}` : "Talaba topilmadi" },
      tutors,
      reason: manual ? `Qo'lda biriktirish HEMIS'dagidan farq qiladi: ${names}` : `Talaba HEMIS'da bir nechta tyutorga bog'langan: ${names}`,
      hint: manual ? "Qo'lda biriktirish saqlangan. To'g'ri tyutorni tanlang yoki shunday qoldiring." : "Birinchi tyutor qoldirilgan. To'g'ri tyutorni tanlang yoki shunday qoldiring.",
      at: iso(r.created_at),
    };
  });
}

export const ResolveConflictInput = z
  .object({
    action: z.enum(["choose", "ignore"]),
    tutorId: z.string().regex(UUID, "Tyutor noto'g'ri").optional(),
  })
  .strict()
  .refine((v) => v.action === "ignore" || !!v.tutorId, { message: "Tyutorni tanlang", path: ["tutorId"] });
export type ResolveConflictInput = z.infer<typeof ResolveConflictInput>;

/** Konfliktni yechish (`sync.run`): tanlangan tyutorga biriktirish yoki e'tiborsiz qoldirish. Audit yoziladi. */
export async function resolveConflict(actor: Actor, id: string, input: ResolveConflictInput, meta: RequestMeta = {}): Promise<{ id: string; resolution: string }> {
  requirePermission(actor, "sync.run");
  if (!UUID.test(id)) throw new NotFoundError();
  const v = ResolveConflictInput.parse(input);
  const today = tashkentDate();
  const res = await db.transaction(async (tx) => {
    const [c] = rowsOf(await tx.execute(sql`select id, resource, hemis_id, kind, details from sync_conflicts where id = ${id} and resolved_at is null for update`));
    if (!c) throw new NotFoundError();
    const d = (c.details ?? {}) as Details;
    const changes: Record<string, unknown> = {};
    if (v.action === "choose") {
      const tutorId = v.tutorId!;
      if (!(d.tutorIds ?? []).map(String).includes(tutorId)) throw new ValidationError(undefined, { tutorId: "Tanlangan tyutor bu konfliktga tegishli emas" });
      const [t] = rowsOf(await tx.execute(sql`select id from tutors where id = ${tutorId} and active`));
      if (!t) throw new ValidationError(undefined, { tutorId: "Tyutor faol emas" });
      if (d.groupId) {
        // Guruh: boshqa tyutorlarning faol guruh biriktirishlari yopiladi; guruh talabalari (qo'lda/PINFL bo'lmaganlari) tanlangan tyutorga.
        const closed = rowsOf(
          await tx.execute(sql`update tutor_groups set valid_to = greatest(${today}::date, valid_from), updated_at = now()
                                where group_id = ${d.groupId} and tutor_id <> ${tutorId} and valid_to is null returning id`),
        );
        const closedLinks = rowsOf(
          await tx.execute(sql`update tutor_students ts set valid_to = greatest(${today}::date, ts.valid_from), updated_at = now()
                                from students s
                               where s.id = ts.student_id and s.group_id = ${d.groupId} and ts.valid_to is null and ts.source = 'group' and ts.tutor_id <> ${tutorId}
                               returning ts.id`),
        );
        const added = rowsOf(
          await tx.execute(sql`insert into tutor_students (tutor_id, student_id, source, valid_from)
                                select ${tutorId}, s.id, 'group', ${today}::date from students s
                                 where s.group_id = ${d.groupId} and s.hemis_active
                                   and not exists (select 1 from tutor_students x where x.student_id = s.id and x.valid_to is null)
                                returning id`),
        );
        Object.assign(changes, { closedGroups: closed.length, closedLinks: closedLinks.length, addedLinks: added.length });
      } else {
        const [s] = rowsOf(await tx.execute(sql`select id from students where hemis_id = ${c.hemis_id}`));
        if (!s) throw new ValidationError(undefined, { tutorId: "Talaba topilmadi" });
        const [cur] = rowsOf(await tx.execute(sql`select id, tutor_id from tutor_students where student_id = ${s.id} and valid_to is null`));
        if (!cur || String(cur.tutor_id) !== tutorId) {
          if (cur) await tx.execute(sql`update tutor_students set valid_to = greatest(${today}::date, valid_from), updated_at = now() where id = ${cur.id}`);
          await tx.execute(sql`insert into tutor_students (tutor_id, student_id, source, valid_from) values (${tutorId}, ${s.id}, 'manual', ${today}::date)`);
          Object.assign(changes, { studentId: String(s.id), from: cur ? String(cur.tutor_id) : null, to: tutorId });
        }
      }
    }
    const resolution = v.action === "choose" ? "chosen" : "ignored";
    await tx.execute(sql`update sync_conflicts
                            set resolved_at = now(), resolved_by = ${actor.userId},
                                details = coalesce(details, '{}'::jsonb) || ${JSON.stringify({ resolution, chosenTutorId: v.tutorId ?? null })}::jsonb
                          where id = ${id}`);
    return { resolution, kind: String(c.kind), details: d, changes };
  });
  // Audit tranzaksiyadan keyin (PGlite: bitta ulanish — tranzaksiya ichida tashqi so'rov kutib qoladi).
  await audit(actor, { action: "sync.conflict.resolve", entity: "sync_conflict", entityId: id, before: { kind: res.kind, details: res.details }, after: { resolution: res.resolution, tutorId: v.tutorId ?? null, ...res.changes } }, meta);
  return { id, resolution: res.resolution };
}
