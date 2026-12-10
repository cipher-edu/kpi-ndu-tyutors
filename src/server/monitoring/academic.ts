/**
 * B3 · Akademik ko'rsatkichlarning YAGONA manbasi (I-QW02, I-QW03, I-QW05; SOURCE-MAP §4.10, D-65d/D-113).
 *
 * 1) GPA (barcha sahifalar: dashboard, /students, /me, /me/students, /monitoring/academic, /tutors/[id], pasport):
 *    talaba bo'yicha `student_academic` (E8 student-gpa-list) dagi GPA'si bor ENG SO'NGGI o'quv yili qatori,
 *    bo'lmasa `students.gpa` (E5 student-list.avg_gpa); `<= 0` / null → null ("hisoblanmagan").
 *    Ustuvorlik direktor qarori: student-gpa-list > student-list.avg_gpa.
 * 2) Akademik qarz / o'zlashtirish — "oxirgi YOPILGAN o'quv yili": `student_academic` da GPA hisoblangan qatorlar
 *    eng ko'p yilning kamida yarmi bo'lgan eng so'nggi yil. Joriy (ochiq) yil siyrak (semestr yopilmagan) —
 *    undan hisoblangan "0 qarzdor / 0 o'zlashtirgan" soxta nol bo'lardi.
 * HEMIS chaqirilmaydi (faqat lokal baza).
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "../../db/client";

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}

/** D-65d: past GPA chegarasi (5 ballik shkala). */
export const LOW_GPA = 3.0;

export type AcademicYears = {
  /** Oxirgi yopilgan o'quv yili (qarz/o'zlashtirish shu yil bo'yicha); jadval bo'sh bo'lsa null. */
  closedYear: string | null;
  /** Joriy (ochiq, semestr yopilmagan) yil — `closedYear` dan keyingi yil bo'lsa. */
  openYear: string | null;
};

/** Yillar statistikasi (`education_year`, GPA'li qatorlar soni) → yopilgan/ochiq yil. Sof funksiya (testlanadi). */
export function pickAcademicYears(rows: readonly { year: string; graded: number }[]): AcademicYears {
  const sorted = [...rows].filter((r) => r.year).sort((a, b) => (a.year < b.year ? 1 : a.year > b.year ? -1 : 0));
  if (!sorted.length) return { closedYear: null, openYear: null };
  const peak = Math.max(...sorted.map((r) => r.graded));
  const closed = peak > 0 ? sorted.find((r) => r.graded >= peak / 2) : undefined;
  const closedYear = closed?.year ?? null;
  const latest = sorted[0]!.year;
  return { closedYear, openYear: latest !== closedYear ? latest : null };
}

export async function academicYears(): Promise<AcademicYears> {
  const reg = rowsOf(await db.execute(sql`select to_regclass('public.student_academic') is not null as ok`))[0];
  if (!reg?.ok) return { closedYear: null, openYear: null };
  const res = await db.execute(sql`select education_year as year, count(gpa)::int as graded from student_academic group by 1`);
  return pickAcademicYears(rowsOf(res).map((r) => ({ year: String(r.year ?? ""), graded: Number(r.graded ?? 0) })));
}

/**
 * Yagona GPA ifodasi (korrelyatsion subso'rov). `studentId`/`listGpa` — tashqi so'rovdagi ustunlar MATN sifatida
 * (`sql\`s.id\``, `sql\`students.gpa\``). Drizzle `PgColumn` berilmasin: bitta jadvalli `db.select()` da u
 * jadvalsiz `"id"` ga aylanadi va subso'rovda `a.id` ga bog'lanib qoladi.
 * `student_academic.gpa` sinxronda `<= 0 → NULL` yoziladi; baribir `> 0` sharti qo'yilgan.
 */
export function effectiveGpaSql(studentId: SQL, listGpa: SQL): SQL {
  return sql`coalesce((select a.gpa from student_academic a where a.student_id = ${studentId} and a.gpa > 0 order by a.education_year desc limit 1), nullif(${listGpa}, 0))`;
}
