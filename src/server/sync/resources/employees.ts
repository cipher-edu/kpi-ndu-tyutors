/**
 * B1 — `employee-list?type=all` → `employees` + `tutors` (full).
 * Tyutor: lavozim nomi "tyutor"/"tutor" yoki `app_settings.sync.tutor_position_codes` dagi kod.
 * PINFL faqat HMAC (`pinfl_hash`); xom qiymat faqat xotirada. Bitta xodim bir nechta lavozimda kelishi mumkin
 * (bir xil `id`) — sahifa ichida birlashtiriladi, tyutor lavozimi ustun.
 */
import "server-only";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { employees, tutors } from "../../../db/schema/people";
import { appSettings } from "../../../db/schema/settings";
import { hashPinfl } from "../../security";
import { deactivateUnseen, excludedSet, forEachPage, loadDeptIndex, parseItems, writePage, type Exec, type SyncCtx } from "../engine";
import { employeeItem, pinOf, type EmployeeItem } from "../schemas";
import { codeOf, hemisTime, idOf, nameOf } from "../util";

const KEYS = [
  "employeeIdNumber",
  "pinflHash",
  "fullName",
  "genderCode",
  "departmentId",
  "staffPositionCode",
  "staffPositionName",
  "employeeStatusCode",
  "hiredAt",
  "imageUrl",
  "hemisUpdatedAt",
  "syncedAt",
  "hemisActive",
] as const;

const TUTOR_NAME_RE = /tyutor|tutor|тьютор|тютор/i;

export async function tutorPositionCodes(db: Exec): Promise<Set<string>> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "sync.tutor_position_codes"));
  const v = row?.value;
  return new Set(Array.isArray(v) ? v.map(String) : []);
}

export function isTutorPosition(item: Pick<EmployeeItem, "staffPosition">, codes: Set<string>): boolean {
  const code = codeOf(item.staffPosition);
  if (code && codes.has(code)) return true;
  return TUTOR_NAME_RE.test(nameOf(item.staffPosition) ?? "");
}

/** PII kaliti yo'q bo'lsa (dev) — xesh yozilmaydi, sync to'xtamaydi. */
export function safePinHash(raw: unknown): string | null {
  try {
    return hashPinfl(pinOf(raw));
  } catch {
    return null;
  }
}

function isoDate(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

export async function syncEmployees(ctx: SyncCtx): Promise<{ partial: boolean; note?: string }> {
  const depts = await loadDeptIndex(ctx.db);
  const codes = await tutorPositionCodes(ctx.db);
  const tutorFaculty = new Map<number, string | null>(); // employee hemis_id → faculty uuid

  await forEachPage(ctx, "employee-list", { type: "all" }, async (items, page) => {
    const parsed = await parseItems(ctx, employeeItem, items, page);
    const merged = new Map<number, { raw: unknown; item: EmployeeItem; tutor: boolean }>();
    for (const p of parsed) {
      const tutor = isTutorPosition(p.item, codes);
      const prev = merged.get(p.item.id);
      if (!prev || (tutor && !prev.tutor)) merged.set(p.item.id, { ...p, tutor });
    }
    const now = new Date();
    const rows = [...merged.values()].map(({ raw, item, tutor }) => {
      const dept = idOf(item.department);
      if (tutor) tutorFaculty.set(item.id, depts.facultyOf(dept));
      return {
        hemisId: item.id,
        employeeIdNumber: item.employee_id_number === null || item.employee_id_number === undefined ? null : String(item.employee_id_number),
        pinflHash: safePinHash(raw),
        fullName: item.full_name,
        genderCode: codeOf(item.gender),
        departmentId: depts.idOf(dept),
        staffPositionCode: codeOf(item.staffPosition),
        staffPositionName: nameOf(item.staffPosition),
        employeeStatusCode: codeOf(item.employeeStatus),
        hiredAt: isoDate(hemisTime(item.hire_date)),
        imageUrl: item.image ?? null,
        hemisUpdatedAt: hemisTime(item.updated_at ?? item.update_at),
        syncedAt: now,
        hemisActive: true,
      };
    });
    await writePage(ctx, page, rows, async (tx, rs) => {
      await tx.insert(employees).values(rs).onConflictDoUpdate({ target: employees.hemisId, set: { ...excludedSet(employees, KEYS), updatedAt: sql`now()` } });
    });
  });

  // tutors: yangi tyutorlar qo'shiladi; fakultet yangilanadi. `active`/`kpi_participant`/me'yor — admin sozlamasi, tegilmaydi.
  const tutorIds = [...tutorFaculty.keys()];
  for (let i = 0; i < tutorIds.length; i += 500) {
    const chunk = tutorIds.slice(i, i + 500);
    const emps = await ctx.db.select({ id: employees.id, hemisId: employees.hemisId }).from(employees).where(inArray(employees.hemisId, chunk));
    if (!emps.length) continue;
    await ctx.db
      .insert(tutors)
      .values(emps.map((e) => ({ employeeId: e.id, facultyId: tutorFaculty.get(e.hemisId) ?? null })))
      .onConflictDoUpdate({ target: tutors.employeeId, set: { facultyId: sql.raw(`excluded."faculty_id"`), updatedAt: sql`now()` } });
  }

  const d = await deactivateUnseen(ctx, employees);
  if (!d.guarded) {
    // HEMIS'da yo'q bo'lgan yoki endi tyutor bo'lmagan xodimlarning tyutor yozuvi — nofaol (o'chirilmaydi: tarix/KPI saqlanadi)
    const stillTutor = ctx.db.select({ id: employees.id }).from(employees).where(tutorIds.length ? inArray(employees.hemisId, tutorIds) : sql`false`);
    await ctx.db
      .update(tutors)
      .set({ active: false })
      .where(
        and(
          eq(tutors.active, true),
          notInArray(tutors.employeeId, stillTutor),
          // faqat HEMIS'dan kelgan xodimlar (demo — manfiy hemis_id — tegilmaydi)
          inArray(tutors.employeeId, ctx.db.select({ id: employees.id }).from(employees).where(sql`${employees.hemisId} > 0`)),
        ),
      );
  }
  return d.guarded ? { partial: true, note: "deactivation_guard" } : { partial: false };
}
