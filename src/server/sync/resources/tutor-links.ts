/**
 * B1 — tyutor↔talaba (`tutor_links`): `student-list?tutor_pin=<PINFL>` → `tutor_students` (source `hemis_tutor_pin`)
 * va ulardan kelib chiqadigan `tutor_groups` (source `hemis_pin`). §10.2, Q-02.
 *
 * PINFL faqat XOTIRADA: shu run ichida `employee-list` dan olinadi, DB/log/xatoga yozilmaydi
 * (`hemisFetch` jurnali `tutor_pin` ni endpoint'dan olib tashlaydi). HEMIS PINFL bermasa — run `success`, `note: no_tutor_pin`,
 * mavjud (qo'lda) biriktirishlar o'zgarmaydi.
 * Qoidalar: qo'lda (`manual`) biriktirish HEMIS tomonidan almashtirilmaydi → `sync_conflicts`; bir talaba ikki tyutorda → birinchisi,
 * qolgani `sync_conflicts (multiple_match)`; tarix saqlanadi (`valid_to` yopiladi, o'chirilmaydi).
 *
 * OpenAPI (`EmployeeMeta`) bo'yicha `employee-list` PINFL QAYTARMAYDI (faqat `passport_pin` filtri bor) — Q-02.
 * Shuning uchun 2-bosqich (HEMIS'siz, faqat DB): faol `tutor_groups` (qo'lda yoki keyin Tutor API `profile/groups`) →
 * guruh talabalari `tutor_students (source=group)`. Ustunlik: manual > hemis_tutor_pin > group. Bir guruh ikki tyutorda →
 * avtomatik biriktirilmaydi, `sync_conflicts`.
 */
import "server-only";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { groups } from "../../../db/schema/org";
import { employees, tutors } from "../../../db/schema/people";
import { syncConflicts } from "../../../db/schema/hemis";
import { students, tutorGroups, tutorStudents } from "../../../db/schema/students";
import { normalizePinfl } from "../../security";
import { isHemisError } from "../../hemis/http";
import { forEachPage, type Exec, type SyncCtx } from "../engine";
import { recordError } from "../run";
import { pinOf } from "../schemas";
import { educationYear, idOf, tashkentDate } from "../util";

type StudentRef = { id: string; groupId: string | null };

async function openConflict(db: Exec, hemisId: number | null, kind: "no_match" | "multiple_match", details: Record<string, unknown>) {
  const exists = await db
    .select({ id: syncConflicts.id })
    .from(syncConflicts)
    .where(
      and(
        eq(syncConflicts.resource, "tutor_links"),
        hemisId === null ? isNull(syncConflicts.hemisId) : eq(syncConflicts.hemisId, hemisId),
        eq(syncConflicts.kind, kind),
        // I-QX08: admin yechgan (tanlagan / e'tiborsiz qoldirgan) konflikt qayta ochilmaydi
        sql`(${syncConflicts.resolvedAt} is null or ${syncConflicts.details}->>'resolution' in ('chosen', 'ignored'))`,
      ),
    )
    .limit(1);
  if (!exists.length) await db.insert(syncConflicts).values({ resource: "tutor_links", hemisId, kind, details });
}

/** Faqat HEMIS'dan kelgan aktiv tyutorlar: employee hemis_id → tutor uuid. */
async function hemisTutors(db: Exec): Promise<Map<number, string>> {
  const rows = await db
    .select({ tutorId: tutors.id, hemisId: employees.hemisId })
    .from(tutors)
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .where(and(eq(tutors.active, true), gt(employees.hemisId, 0)));
  return new Map(rows.map((r) => [r.hemisId, r.tutorId]));
}

export async function syncTutorLinks(ctx: SyncCtx, now = new Date()): Promise<{ partial: boolean; note?: string }> {
  const today = tashkentDate(now);
  const year = educationYear(now);
  const emp = await employeeTutorGroups(ctx, today, year);
  const pin = await pinLinks(ctx, today, year);
  const grp = await groupDerivedLinks(ctx, today, year, pin.covered);
  const note = [emp.note, pin.note, grp.note].filter(Boolean).join(",") || undefined;
  return { partial: pin.partial, note };
}

/** 1-bosqich: `student-list?tutor_pin=`. Qaytaradi: PINFL orqali qayta ishlangan tyutorlar. */
async function pinLinks(ctx: SyncCtx, today: string, year: string): Promise<{ partial: boolean; note?: string; covered: Set<string> }> {
  const covered = new Set<string>();
  const byEmployee = await hemisTutors(ctx.db);
  if (!byEmployee.size) return { partial: false, note: "no_hemis_tutors", covered };

  // 1) tyutor PINFL'lari (xotirada)
  const pins = new Map<string, string>(); // tutorId → pin
  await forEachPage(ctx, "employee-list", { type: "all" }, async (items) => {
    for (const raw of items) {
      const tutorId = byEmployee.get(idOf(raw) ?? 0);
      const pin = tutorId ? normalizePinfl(pinOf(raw)) : null;
      if (tutorId && pin) pins.set(tutorId, pin);
    }
  });
  if (!pins.size) return { partial: false, note: "no_tutor_pin", covered };

  // 2) har tyutor uchun talabalari (ketma-ket, limitator orqali)
  const studentRows = await ctx.db.select({ id: students.id, hemisId: students.hemisId, groupId: students.groupId }).from(students);
  const studentByHemis = new Map<number, StudentRef>(studentRows.map((s) => [s.hemisId, { id: s.id, groupId: s.groupId }]));
  const desired = new Map<string, Set<string>>(); // tutorId → student uuids
  const claimedBy = new Map<string, string>(); // student uuid → tutorId
  const groupsOf = new Map<string, Set<string>>(); // tutorId → group uuids
  let partial = false;

  for (const [tutorId, pin] of pins) {
    const mine = new Set<string>();
    const myGroups = new Set<string>();
    try {
      await forEachPage(ctx, "student-list", { tutor_pin: pin }, async (items, page) => {
        for (const raw of items) {
          const h = idOf(raw);
          const s = h ? studentByHemis.get(h) : undefined;
          if (!s) {
            ctx.counters.errorsCount++;
            await recordError(ctx.db, ctx.run.id, { page, hemisId: h, code: "UNKNOWN_STUDENT" });
            continue;
          }
          const other = claimedBy.get(s.id);
          if (other && other !== tutorId) {
            await openConflict(ctx.db, h, "multiple_match", { tutorIds: [other, tutorId] });
            continue;
          }
          claimedBy.set(s.id, tutorId);
          mine.add(s.id);
          if (s.groupId) myGroups.add(s.groupId);
        }
      });
    } catch (e) {
      // 429 / circuit / auth — butun run to'xtaydi (job qayta urinadi); boshqa xato — shu tyutor o'tkazib yuboriladi
      if (isHemisError(e) && (e.code === "RATE_LIMITED" || e.code === "CIRCUIT_OPEN" || e.code === "UNAUTHORIZED" || e.code === "CONFIG")) throw e;
      if (!isHemisError(e)) throw e;
      partial = true;
      ctx.counters.errorsCount++;
      await recordError(ctx.db, ctx.run.id, { code: `TUTOR_${e.code}`, message: `tutor ${tutorId}` });
      continue;
    }
    desired.set(tutorId, mine);
    groupsOf.set(tutorId, myGroups);
  }

  // 3) qo'llash (har tyutor — alohida tranzaksiya)
  for (const [tutorId, set] of desired) {
    await ctx.db.transaction(async (tx) => {
      await applyStudents(tx, tutorId, set, today);
      await applyGroups(tx, tutorId, groupsOf.get(tutorId) ?? new Set(), today, year);
    });
    covered.add(tutorId);
    ctx.counters.itemsUpserted += set.size;
  }
  return partial ? { partial: true, note: "some_tutors_failed", covered } : { partial: false, covered };
}

/** 2-bosqich (HEMIS'siz): faol tutor_groups → guruh talabalari (`source=group`). PINFL bilan qayta ishlangan tyutorlar chetda. */
async function groupDerivedLinks(ctx: Pick<SyncCtx, "db" | "counters">, today: string, year: string, skip: Set<string>): Promise<{ note?: string }> {
  const tg = await ctx.db
    .select({ tutorId: tutorGroups.tutorId, groupId: tutorGroups.groupId, groupHemisId: groups.hemisId })
    .from(tutorGroups)
    .innerJoin(tutors, eq(tutors.id, tutorGroups.tutorId))
    .innerJoin(groups, eq(groups.id, tutorGroups.groupId))
    .where(and(isNull(tutorGroups.validTo), eq(tutorGroups.educationYear, year), eq(tutors.active, true)));
  const byGroup = new Map<string, { tutors: Set<string>; hemisId: number }>();
  for (const r of tg) {
    const g = byGroup.get(r.groupId) ?? { tutors: new Set<string>(), hemisId: r.groupHemisId };
    g.tutors.add(r.tutorId);
    byGroup.set(r.groupId, g);
  }
  const tutorOfGroup = new Map<string, string>();
  let shared = 0;
  for (const [groupId, g] of byGroup) {
    if (g.tutors.size > 1) {
      shared++;
      await openConflict(ctx.db, g.hemisId, "multiple_match", { groupId, tutorIds: [...g.tutors], reason: "shared_group" });
      continue;
    }
    const [t] = g.tutors;
    if (!skip.has(t)) tutorOfGroup.set(groupId, t);
  }
  // tyutor → kerakli talabalar
  const want = new Map<string, Set<string>>();
  const groupIds = [...tutorOfGroup.keys()];
  for (let i = 0; i < groupIds.length; i += 500) {
    const rows = await ctx.db
      .select({ id: students.id, groupId: students.groupId })
      .from(students)
      .where(and(inArray(students.groupId, groupIds.slice(i, i + 500)), eq(students.hemisActive, true)));
    for (const r of rows) {
      const t = tutorOfGroup.get(r.groupId!)!;
      const set = want.get(t) ?? new Set<string>();
      set.add(r.id);
      want.set(t, set);
    }
  }
  // "group" manbali faol biriktirishi bor, lekin endi guruhi yo'q tyutorlar ham ko'rib chiqiladi (yopish uchun)
  const withGroupLinks = await ctx.db
    .selectDistinct({ tutorId: tutorStudents.tutorId })
    .from(tutorStudents)
    .where(and(eq(tutorStudents.source, "group"), isNull(tutorStudents.validTo)));
  const tutorIds = new Set([...want.keys(), ...withGroupLinks.map((r) => r.tutorId).filter((t) => !skip.has(t))]);
  for (const tutorId of tutorIds) {
    const set = want.get(tutorId) ?? new Set<string>();
    await ctx.db.transaction(async (tx) => applyGroupStudents(tx, tutorId, set, today));
    ctx.counters.itemsUpserted += set.size;
  }
  return shared ? { note: "shared_groups" } : {};
}

async function applyGroupStudents(tx: Exec, tutorId: string, want: Set<string>, today: string) {
  const mine = await tx
    .select({ id: tutorStudents.id, studentId: tutorStudents.studentId })
    .from(tutorStudents)
    .where(and(eq(tutorStudents.tutorId, tutorId), eq(tutorStudents.source, "group"), isNull(tutorStudents.validTo)));
  const drop = mine.filter((r) => !want.has(r.studentId)).map((r) => r.id);
  if (drop.length) await tx.update(tutorStudents).set({ validTo: today }).where(inArray(tutorStudents.id, drop));
  if (!want.size) return;
  const ids = [...want];
  const active = await tx
    .select({ id: tutorStudents.id, studentId: tutorStudents.studentId, tutorId: tutorStudents.tutorId, source: tutorStudents.source })
    .from(tutorStudents)
    .where(and(inArray(tutorStudents.studentId, ids), isNull(tutorStudents.validTo)));
  const activeBy = new Map(active.map((a) => [a.studentId, a]));
  const toClose: string[] = [];
  const toInsert: string[] = [];
  for (const sid of ids) {
    const a = activeBy.get(sid);
    if (!a) toInsert.push(sid);
    else if (a.tutorId === tutorId || a.source !== "group") continue; // manual / hemis_tutor_pin ustun
    else {
      toClose.push(a.id);
      toInsert.push(sid);
    }
  }
  if (toClose.length) await tx.update(tutorStudents).set({ validTo: today }).where(inArray(tutorStudents.id, toClose));
  if (toInsert.length) await tx.insert(tutorStudents).values(toInsert.map((studentId) => ({ tutorId, studentId, source: "group", validFrom: today })));
}

async function applyStudents(tx: Exec, tutorId: string, want: Set<string>, today: string) {
  // a) shu tyutorning HEMIS biriktirishlari, endi ro'yxatda yo'q → yopiladi
  const mineActive = await tx
    .select({ id: tutorStudents.id, studentId: tutorStudents.studentId })
    .from(tutorStudents)
    .where(and(eq(tutorStudents.tutorId, tutorId), eq(tutorStudents.source, "hemis_tutor_pin"), isNull(tutorStudents.validTo)));
  const drop = mineActive.filter((r) => !want.has(r.studentId)).map((r) => r.id);
  if (drop.length) await tx.update(tutorStudents).set({ validTo: today }).where(inArray(tutorStudents.id, drop));
  if (!want.size) return;

  // b) yangilari: boshqa tyutordagi faol biriktirish — manual bo'lsa tegilmaydi (konflikt), aks holda yopiladi
  const ids = [...want];
  const active = await tx
    .select({ id: tutorStudents.id, studentId: tutorStudents.studentId, tutorId: tutorStudents.tutorId, source: tutorStudents.source, hemisId: students.hemisId })
    .from(tutorStudents)
    .innerJoin(students, eq(students.id, tutorStudents.studentId))
    .where(and(inArray(tutorStudents.studentId, ids), isNull(tutorStudents.validTo)));
  const activeBy = new Map(active.map((a) => [a.studentId, a]));
  const toClose: string[] = [];
  const toInsert: string[] = [];
  for (const sid of ids) {
    const a = activeBy.get(sid);
    if (!a) toInsert.push(sid);
    else if (a.tutorId === tutorId) continue;
    else if (a.source === "manual") await openConflict(tx, a.hemisId, "multiple_match", { tutorIds: [a.tutorId, tutorId], kept: "manual" });
    else {
      toClose.push(a.id);
      toInsert.push(sid);
    }
  }
  if (toClose.length) await tx.update(tutorStudents).set({ validTo: today }).where(inArray(tutorStudents.id, toClose));
  if (toInsert.length) {
    await tx.insert(tutorStudents).values(toInsert.map((studentId) => ({ tutorId, studentId, source: "hemis_tutor_pin", validFrom: today })));
  }
}

async function applyGroups(
  tx: Exec,
  tutorId: string,
  want: Set<string>,
  today: string,
  year: string,
  source: "hemis_pin" | "hemis_tutor_api" = "hemis_pin",
) {
  const active = await tx
    .select({ id: tutorGroups.id, groupId: tutorGroups.groupId })
    .from(tutorGroups)
    .where(and(eq(tutorGroups.tutorId, tutorId), eq(tutorGroups.source, source), eq(tutorGroups.educationYear, year), isNull(tutorGroups.validTo)));
  const have = new Set(active.map((a) => a.groupId));
  const drop = active.filter((a) => !want.has(a.groupId)).map((a) => a.id);
  if (drop.length) await tx.update(tutorGroups).set({ validTo: today }).where(inArray(tutorGroups.id, drop));
  const add = [...want].filter((g) => !have.has(g));
  if (!add.length) return;
  // guruh hali mavjudligini tekshirish (FK) — o'chirilgan guruh o'tkazib yuboriladi
  const exist = await tx.select({ id: groups.id }).from(groups).where(inArray(groups.id, add));
  if (!exist.length) return;
  await tx
    .insert(tutorGroups)
    .values(exist.map((g) => ({ tutorId, groupId: g.id, educationYear: year, source, validFrom: today })))
    // shu kuni yopilib qayta ochilsa — qayta faollashtiriladi
    .onConflictDoUpdate({
      target: [tutorGroups.tutorId, tutorGroups.groupId, tutorGroups.educationYear, tutorGroups.validFrom],
      set: { validTo: sql`null`, updatedAt: sql`now()` },
    });
}

/**
 * D-76 — Tutor API `profile/index` guruhlari (tyutor login paytida B2 allaqachon olgan; HEMIS'ga QO'SHIMCHA so'rov yo'q) →
 * `tutor_groups (source=hemis_tutor_api)`: ro'yxatda yo'qlari yopiladi (tarix saqlanadi), yangilari qo'shiladi; so'ng
 * guruh talabalari `tutor_students (source=group)` ga yoyiladi (manual / hemis_tutor_pin ustun). Faqat DB.
 * Qaytaradi: `tutor_not_found` (userId tyutorga bog'lanmagan) yoki yozilgan guruhlar soni.
 */
export async function applyTutorProfileGroups(
  db: SyncCtx["db"],
  p: { userId: string; groupHemisIds: number[]; now?: Date },
): Promise<{ status: "ok" | "tutor_not_found"; groups: number; unknownGroups: number }> {
  const now = p.now ?? new Date();
  const today = tashkentDate(now);
  const year = educationYear(now);
  const [t] = await db.select({ id: tutors.id }).from(tutors).where(and(eq(tutors.userId, p.userId), eq(tutors.active, true))).limit(1);
  if (!t) return { status: "tutor_not_found", groups: 0, unknownGroups: 0 };
  const ids = [...new Set(p.groupHemisIds.filter((n) => Number.isInteger(n) && n > 0))];
  const rows = ids.length ? await db.select({ id: groups.id }).from(groups).where(inArray(groups.hemisId, ids)) : [];
  const want = new Set(rows.map((r) => r.id));
  await db.transaction(async (tx) => applyGroups(tx, t.id, want, today, year, "hemis_tutor_api"));
  await groupDerivedLinks({ db, counters: { pagesDone: 0, itemsSeen: 0, itemsUpserted: 0, itemsDeactivated: 0, errorsCount: 0 } }, today, year, new Set());
  return { status: "ok", groups: want.size, unknownGroups: ids.length - want.size };
}

/**
 * 0-bosqich (2026-12 probe, D-72): `employee-list?type=tutor` javobida `tutorGroups[]{id,name}` — HEMIS'dagi AVTORITATIV
 * tyutor → guruh biriktirishi (Backend API, tyutor tokeni shart emas). → `tutor_groups (source=hemis_tutor_api)`.
 * Ro'yxatdan chiqqan HEMIS biriktirishlari yopiladi (`valid_to`), qo'lda (`manual`) biriktirishlarga tegilmaydi.
 */
async function employeeTutorGroups(ctx: SyncCtx, today: string, year: string): Promise<{ note?: string }> {
  const tutorByHemis = new Map<number, string>();
  const tutorByName = new Map<string, string>();
  for (const r of await ctx.db
    .select({ tutorId: tutors.id, hemisId: employees.hemisId, name: employees.fullName })
    .from(tutors)
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .where(eq(tutors.active, true))) {
    tutorByHemis.set(r.hemisId, r.tutorId);
    tutorByName.set(r.name.trim().toLocaleLowerCase("uz"), r.tutorId);
  }
  const groupByHemis = new Map((await ctx.db.select({ id: groups.id, hemisId: groups.hemisId }).from(groups)).map((g) => [g.hemisId, g.id]));
  const desired = new Map<string, Set<string>>(); // tutorId → group uuids
  let unmatchedTutors = 0;
  let unmatchedGroups = 0;
  let createdTutors = 0;
  await forEachPage(ctx, "employee-list", { type: "tutor" }, async (items) => {
    for (const raw of items as { id?: unknown; full_name?: unknown; tutorGroups?: unknown }[]) {
      const tg = Array.isArray(raw.tutorGroups) ? (raw.tutorGroups as { id?: unknown }[]) : [];
      if (!tg.length) continue;
      const tutorId = tutorByHemis.get(Number(raw.id)) ?? (typeof raw.full_name === "string" ? tutorByName.get(raw.full_name.trim().toLocaleLowerCase("uz")) : undefined);
      if (!tutorId) {
        // HEMIS'da guruh biriktirilgan, lekin bizda tutors qatori yo'q (lavozim kodi "tyutor" emas) → xodim bo'lsa tyutor sifatida qo'shiladi.
        const [emp] = await ctx.db.select({ id: employees.id, departmentId: employees.departmentId }).from(employees).where(eq(employees.hemisId, Number(raw.id))).limit(1);
        if (!emp) {
          unmatchedTutors++;
          continue;
        }
        const [created] = await ctx.db.insert(tutors).values({ employeeId: emp.id, facultyId: emp.departmentId }).onConflictDoNothing().returning({ id: tutors.id });
        const tid = created?.id ?? (await ctx.db.select({ id: tutors.id }).from(tutors).where(eq(tutors.employeeId, emp.id)).limit(1))[0]?.id;
        if (!tid) {
          unmatchedTutors++;
          continue;
        }
        tutorByHemis.set(Number(raw.id), tid);
        createdTutors++;
      }
      const tid2 = tutorByHemis.get(Number(raw.id)) ?? tutorId!;
      const set = desired.get(tid2) ?? new Set<string>();
      for (const g of tg) {
        const gid = groupByHemis.get(Number(g.id));
        if (gid) set.add(gid);
        else unmatchedGroups++;
      }
      desired.set(tid2, set);
    }
  });
  if (!desired.size) return { note: "employee_tutor_groups:0" };
  const active = await ctx.db
    .select({ id: tutorGroups.id, tutorId: tutorGroups.tutorId, groupId: tutorGroups.groupId })
    .from(tutorGroups)
    .where(and(eq(tutorGroups.source, "hemis_tutor_api"), isNull(tutorGroups.validTo)));
  const have = new Set(active.map((a) => `${a.tutorId}:${a.groupId}`));
  let added = 0;
  let closed = 0;
  for (const a of active) {
    if (!desired.get(a.tutorId)?.has(a.groupId)) {
      await ctx.db.update(tutorGroups).set({ validTo: today }).where(eq(tutorGroups.id, a.id));
      closed++;
    }
  }
  for (const [tutorId, set] of desired) {
    for (const groupId of set) {
      if (have.has(`${tutorId}:${groupId}`)) continue;
      await ctx.db.insert(tutorGroups).values({ tutorId, groupId, educationYear: year, source: "hemis_tutor_api", validFrom: today }).onConflictDoNothing();
      added++;
    }
  }
  return { note: `emp_tg:tutors=${desired.size},added=${added},closed=${closed}${createdTutors ? `,created_tutors=${createdTutors}` : ""}${unmatchedTutors ? `,unmatched_tutors=${unmatchedTutors}` : ""}${unmatchedGroups ? `,unmatched_groups=${unmatchedGroups}` : ""}` };
}
