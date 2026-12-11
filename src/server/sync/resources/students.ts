/**
 * B1 — `student-list` → `students`.
 *  - incremental: `updated_at_from = last_success − 10 daq` (unix soniya), kursor muvaffaqiyatda run boshiga suriladi;
 *  - full (haftalik / qo'lda / birinchi run): ko'rilmaganlar `hemis_active=false` (partial bo'lsa — yo'q).
 * PII-minimal: PINFL → HMAC, tug'ilgan sana → faqat yil, telefon/manzil/pasport SAQLANMAYDI (§6 PII).
 * `student_status` (E6) rejimi — shu faylda (`syncStudentStatus`).
 */
import "server-only";
import { sql } from "drizzle-orm";
import { groups } from "../../../db/schema/org";
import { students } from "../../../db/schema/students";
import { deactivateUnseen, excludedSet, forEachPage, loadDeptIndex, parseItems, writePage, type SyncCtx } from "../engine";
import { safePinHash } from "./employees";
import { studentItem, type StudentItem } from "../schemas";
import type { SyncMode } from "../types";
import { codeOf, hemisTime, idOf } from "../util";

/**
 * `student-list` faqat ro'yxatda bor maydonlarni yozadi. `living_status_code`, `geo_*`, `roommate_count` — `student-list`
 * QAYTARMAYDI (SOURCE-MAP §1(2), §3): ularni Tutor API (T2) yozadi, shu sabab bu yerda null bilan USTIDAN YOZILMAYDI.
 */
export const STUDENT_KEYS = [
  "studentIdNumber",
  "pinflHash",
  "fullName",
  "genderCode",
  "birthYear",
  "yearOfEnter",
  "imageUrl",
  "groupId",
  "facultyId",
  "levelCode",
  "semesterCode",
  "educationFormCode",
  "educationTypeCode",
  "paymentFormCode",
  "studentStatusCode",
  "accommodationCode",
  "socialCategoryCode",
  "povertyLevelCode",
  "terrainCode",
  "provinceCode",
  "districtCode",
  "gpa",
  "hemisUpdatedAt",
  "syncedAt",
  "hemisActive",
] as const;

/** `student_status` rejimi PINFL xeshini yozmaydi: qayta qabul qilingan talabaning eski (chetlatilgan) yozuvi bilan to'qnashmasin. */
const STATUS_KEYS = STUDENT_KEYS.filter((k) => k !== "pinflHash");

/** HEMIS `h_student_status` "o'qimoqda" kodi (`student-list` standart filtri, OpenAPI). */
export const ACTIVE_STUDENT_STATUS = "11";

function birthYear(it: StudentItem): number | null {
  const y = it.year_of_birth ?? hemisTime(it.birth_date)?.getUTCFullYear() ?? null;
  return y && y >= 1900 && y <= 2100 ? y : null;
}

/** `year_of_enter` → yil (1950–2100) yoki null. Kursdan taxmin QILINMAYDI. */
export function yearOfEnter(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const m = /^\s*(\d{4})/.exec(String(v));
  const y = m ? Number(m[1]) : NaN;
  return Number.isInteger(y) && y >= 1950 && y <= 2100 ? y : null;
}

export function gpa(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  // D-65: HEMIS GPA — 5 ballik shkala; 0 = "hali hisoblanmagan" (asosan 1-kurs) → null (o'rtachaga kirmaydi).
  return Number.isFinite(n) && n > 0 && n <= 5 ? Math.round(n * 100) / 100 : null;
}

export async function groupIndex(ctx: Pick<SyncCtx, "db">): Promise<Map<number, string>> {
  const rows = await ctx.db.select({ id: groups.id, hemisId: groups.hemisId }).from(groups);
  return new Map(rows.map((r) => [r.hemisId, r.id]));
}

export type Indexes = { depts: Awaited<ReturnType<typeof loadDeptIndex>>; grp: Map<number, string> };

export function toRow(raw: unknown, item: StudentItem, ix: Indexes, now: Date, statusMode: boolean) {
  const dept = idOf(item.department);
  const status = codeOf(item.studentStatus);
  return {
    hemisId: item.id,
    studentIdNumber: item.student_id_number === null || item.student_id_number === undefined ? null : String(item.student_id_number),
    pinflHash: statusMode ? null : safePinHash(raw),
    fullName: item.full_name,
    genderCode: codeOf(item.gender),
    birthYear: birthYear(item),
    yearOfEnter: yearOfEnter(item.year_of_enter),
    imageUrl: item.image ?? null,
    groupId: ix.grp.get(idOf(item.group) ?? 0) ?? null,
    facultyId: ix.depts.facultyOf(dept) ?? ix.depts.idOf(dept),
    levelCode: codeOf(item.level),
    semesterCode: codeOf(item.semester),
    educationFormCode: codeOf(item.educationForm),
    educationTypeCode: codeOf(item.educationType),
    paymentFormCode: codeOf(item.paymentForm),
    studentStatusCode: status,
    accommodationCode: codeOf(item._accommodation) ?? codeOf(item.accommodation),
    socialCategoryCode: codeOf(item._social_category) ?? codeOf(item.socialCategory),
    povertyLevelCode: codeOf(item.povertyLevel),
    terrainCode: codeOf(item.terrain),
    provinceCode: codeOf(item.province),
    districtCode: codeOf(item.district),
    gpa: gpa(item.avg_gpa),
    hemisUpdatedAt: hemisTime(item.updated_at),
    syncedAt: now,
    // standart ro'yxat faqat "o'qimoqda" (11) ni beradi; status rejimida — haqiqiy holat bo'yicha
    hemisActive: statusMode ? status === ACTIVE_STUDENT_STATUS : true,
  };
}

async function writeStudents(ctx: SyncCtx, params: Record<string, string | number>, statusMode: boolean): Promise<void> {
  const ix: Indexes = { depts: await loadDeptIndex(ctx.db), grp: await groupIndex(ctx) };
  const keys = statusMode ? STATUS_KEYS : STUDENT_KEYS;
  await forEachPage(ctx, "student-list", params, async (items, page) => {
    const parsed = await parseItems(ctx, studentItem, items, page);
    const now = new Date();
    const rows = parsed.map(({ raw, item }) => toRow(raw, item, ix, now, statusMode));
    await writePage(ctx, page, rows, async (tx, rs) => {
      await tx.insert(students).values(rs).onConflictDoUpdate({ target: students.hemisId, set: { ...excludedSet(students, keys), updatedAt: sql`now()` } });
    });
  });
}

export async function syncStudents(
  ctx: SyncCtx,
  p: { mode: SyncMode; updatedFrom: Date | null },
): Promise<{ partial: boolean; note?: string }> {
  const params: Record<string, number> = p.mode === "incremental" && p.updatedFrom ? { updated_at_from: Math.floor(p.updatedFrom.getTime() / 1000) } : {};
  await writeStudents(ctx, params, false);
  if (p.mode !== "full") return { partial: false };
  const d = await deactivateUnseen(ctx, students);
  return d.guarded ? { partial: true, note: "deactivation_guard" } : { partial: false };
}

/**
 * E6 — `student-list?_student_status=-1&updated_at_from=<kursor>`: holati o'zgargan talabalar (chetlatilgan, akademik
 * ta'til, bitirgan, ...). `student_status_code` real bo'ladi, `hemis_active = (status = 11)`. Birinchi run — joriy o'quv yili
 * boshidan (1-sentabr, Toshkent) — hajm cheklangan (SOURCE-MAP §2: ≤ ~300 sahifa, bir marta).
 */
export async function syncStudentStatus(ctx: SyncCtx, p: { updatedFrom: Date }): Promise<{ partial: boolean; note?: string }> {
  await writeStudents(ctx, { _student_status: -1, updated_at_from: Math.floor(p.updatedFrom.getTime() / 1000) }, true);
  return { partial: false };
}
