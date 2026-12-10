/**
 * D-67 (A yo'li) — tyutor ↔ guruh ↔ talaba bog'lanishini REAL manbadan yozish.
 *  - Tutor API login: `profile/index` → `groups[]` (HEMIS guruh id) → `tutor_groups (source=hemis_tutor_api)`.
 *  - Admin qo'lda: `tutor_groups (source=manual)`.
 * So'ng guruh talabalari → `tutor_students (source=group)`. Ustunlik: manual > hemis_tutor_pin > group —
 * boshqa tyutorga faol biriktirilgan talaba olinmaydi (unique `tutor_students_active_uq`). Tarix saqlanadi (`valid_to`).
 * HEMIS'ga so'rov YUBORMAYDI — faqat DB.
 */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../../db/client";
import { educationYear, tashkentDate } from "../sync/util";

type Exec = Pick<typeof db, "execute">;
const rowsOf = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));

/** Tutor API'dan kelgan guruhlar (HEMIS id) → tyutorning `hemis_tutor_api` guruhlari shu ro'yxatga tenglashtiriladi. */
export async function applyTutorApiGroups(tutorId: string, hemisGroupIds: number[], now = new Date()): Promise<{ groups: number; students: number }> {
  const today = tashkentDate(now);
  const year = educationYear(now);
  const ids = [...new Set(hemisGroupIds.filter((n) => Number.isInteger(n) && n > 0))];
  return db.transaction(async (tx) => {
    const found = ids.length
      ? rowsOf(await tx.execute(sql`select id from groups where hemis_id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`)).map((r) => String(r.id))
      : [];
    // ro'yxatda yo'q eski HEMIS biriktirishlarini yopish
    await tx.execute(sql`update tutor_groups set valid_to = ${today}
      where tutor_id = ${tutorId} and source = 'hemis_tutor_api' and valid_to is null
      ${found.length ? sql`and group_id not in (${sql.join(found.map((g) => sql`${g}::uuid`), sql`, `)})` : sql``}`);
    for (const g of found) {
      await tx.execute(sql`insert into tutor_groups (tutor_id, group_id, education_year, source, valid_from)
        select ${tutorId}, ${g}::uuid, ${year}, 'hemis_tutor_api', ${today}
        where not exists (select 1 from tutor_groups where tutor_id = ${tutorId} and group_id = ${g}::uuid and valid_to is null)
        on conflict do nothing`);
    }
    const students = await spreadGroupStudents(tx, tutorId, today);
    return { groups: found.length, students };
  });
}

/** Tyutorning faol guruhlaridagi talabalarni `tutor_students (source=group)` ga yoyadi; guruhi chiqib ketganlarni yopadi. */
export async function spreadGroupStudents(tx: Exec, tutorId: string, today = tashkentDate()): Promise<number> {
  await tx.execute(sql`update tutor_students ts set valid_to = ${today}
    where ts.tutor_id = ${tutorId} and ts.source = 'group' and ts.valid_to is null
      and not exists (select 1 from students s join tutor_groups tg on tg.group_id = s.group_id and tg.valid_to is null and tg.tutor_id = ${tutorId}
                      where s.id = ts.student_id)`);
  await tx.execute(sql`insert into tutor_students (tutor_id, student_id, source, valid_from)
    select ${tutorId}, s.id, 'group', ${today}
    from students s join tutor_groups tg on tg.group_id = s.group_id and tg.valid_to is null and tg.tutor_id = ${tutorId}
    where s.hemis_active and not exists (select 1 from tutor_students x where x.student_id = s.id and x.valid_to is null)
    on conflict do nothing`);
  const [c] = rowsOf(await tx.execute(sql`select count(*)::int as n from tutor_students where tutor_id = ${tutorId} and valid_to is null`));
  return Number(c?.n ?? 0);
}

/** Qo'lda biriktirish/olib tashlashdan keyin chaqiriladi. */
export async function respreadTutor(tutorId: string): Promise<number> {
  return db.transaction((tx) => spreadGroupStudents(tx, tutorId));
}

/** Qo'lda biriktirishni yopish (tarix saqlanadi). */
export async function closeTutorGroup(tutorId: string, groupId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`update tutor_groups set valid_to = ${tashkentDate()} where tutor_id = ${tutorId} and group_id = ${groupId}::uuid and valid_to is null`);
    await spreadGroupStudents(tx, tutorId);
  });
}
