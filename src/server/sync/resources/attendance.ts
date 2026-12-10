/**
 * B1 — davomat (SOURCE-MAP §1(3), §2 E10 + E11):
 *  1) E11 `student-absence-count-list?education_year=<kod, masalan 2026>` → `student_absence` (talaba × semestr: sababli/sababsiz/jami soat).
 *     Javobdagi `pnfl`, `full_name` sxemada yo'q — saqlanmaydi.
 *  2) E10 `attendance-stat?group_by=group&date_from=D&date_to=D` → `attendance_group_daily` (guruh × kun).
 *     Kunlar: kursor kunidan (−1 kun overlap) bugungacha; birinchi run — oxirgi `ATTENDANCE_BACKFILL_DAYS` kun.
 *     Bugungi kun ham olinadi (kun davomida to'ladi — keyingi run ustidan yozadi, idempotent).
 * `attendance-list` (dars × talaba) ISHLATILMAYDI (hajm). Ikkala qism ham limitator orqali, sahifalar ketma-ket.
 */
import "server-only";
import { sql } from "drizzle-orm";
import { attendanceGroupDaily, studentAbsence } from "../../../db/schema/academic";
import { excludedSet, forEachPage, parseItems, writePage, type SyncCtx } from "../engine";
import { absenceItem, attendanceStatItem } from "../schemas";
import { idOf, tashkentDate } from "../util";
import { educationYearCode, intOrNull, numOrNull, optionalEndpoint, relinkStudents, studentIndex } from "./_common";

export const ATTENDANCE_BACKFILL_DAYS = 30; // eslatma: oyna endi o'quv yili boshidan (yearStart) — quyida
/** Bitta run'da ko'pi bilan shuncha kun (kursor uzoq eskirgan bo'lsa ham — qolgani keyingi run'da). */
const MAX_DAYS_PER_RUN = 140;

const ABS_KEYS = ["studentId", "groupHemisId", "absentExcused", "absentUnexcused", "totalAbsences", "syncedAt"] as const;
const DAY_KEYS = ["departmentHemisId", "students", "lessons", "absentOn", "absentOff", "onPercent", "offPercent", "totalPercent", "syncedAt"] as const;

/** Toshkent sanalari `from..to` (ikkalasi ham kiradi), `YYYY-MM-DD`. */
export function dayRange(from: string, to: string, max = MAX_DAYS_PER_RUN): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end && out.length < max) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export async function syncAttendance(ctx: SyncCtx, p: { cursor: Date | null; now: Date }): Promise<{ partial: boolean; note?: string }> {
  const notes: string[] = [];
  let partial = false;

  // 1) talaba darajasi (joriy o'quv yili, joriy semestr qiymatlari)
  // HEMIS o'quv yili KODI (masalan "2026"), "2026-2027" emas — boshqa E-resurslar bilan bir xil.
  const year = educationYearCode(p.now);
  const idx = await studentIndex(ctx.db);
  const a = await optionalEndpoint(
    () =>
      // `education_year` berilmaydi — HEMIS joriy o'quv yili va semestrini o'zi oladi (OpenAPI); `year` — zaxira qiymat
      forEachPage(ctx, "student-absence-count-list", {}, async (items, page) => {
        const parsed = await parseItems(ctx, absenceItem, items, page);
        const now = new Date();
        const uniq = new Map<string, typeof studentAbsence.$inferInsert>();
        for (const { item } of parsed) {
          const sem = item.semester === null || item.semester === undefined ? "" : String(item.semester);
          const ey = item.education_year === null || item.education_year === undefined ? year : String(item.education_year);
          uniq.set(`${item.student_id}|${ey}|${sem}`, {
            studentHemisId: item.student_id,
            studentId: idx.get(item.student_id) ?? null,
            groupHemisId: item.group_id ?? null,
            educationYear: ey,
            semester: sem,
            absentExcused: Math.max(0, item.absent_with_reason ?? item.absent_sababli ?? 0),
            absentUnexcused: Math.max(0, item.absent_without_reason ?? item.absent_sababsiz ?? 0),
            totalAbsences: Math.max(0, item.total_absences ?? (item.absent_with_reason ?? item.absent_sababli ?? 0) + (item.absent_without_reason ?? item.absent_sababsiz ?? 0)),
            syncedAt: now,
          });
        }
        const rows = [...uniq.values()];
        await writePage(ctx, page, rows, async (tx, rs) => {
          await tx
            .insert(studentAbsence)
            .values(rs)
            .onConflictDoUpdate({
              target: [studentAbsence.studentHemisId, studentAbsence.educationYear, studentAbsence.semester],
              set: { ...excludedSet(studentAbsence, ABS_KEYS), updatedAt: sql`now()` },
            });
        });
      }),
    "absence_endpoint_unavailable",
  );
  if (!a.ok) {
    partial = true;
    notes.push(a.note);
  } else await relinkStudents(ctx.db, studentAbsence);

  // 2) guruh × kun
  const today = tashkentDate(p.now);
  // Foydalanuvchi qarori (D-73): davomat joriy o'quv yili boshidan (1-sentabr) bugungacha to'liq.
  const [ty, tm] = today.split("-").map(Number);
  const windowStart = `${tm >= 9 ? ty : ty - 1}-09-01`;
  // Oynada (oxirgi N kun) bazada yo'q kunlar bo'lsa — eng erta yo'q kundan boshlab to'ldiriladi (bir martalik backfill),
  // aks holda kursordan (−1 kun overlap).
  const have = await ctx.db.execute(sql`select distinct day::text as d from attendance_group_daily where day >= ${windowStart}`);
  const haveDays = new Set(((have as unknown as { rows?: { d: string }[] }).rows ?? (have as unknown as { d: string }[])).map((r) => r.d));
  const firstMissing = dayRange(windowStart, today, 400).find((d) => !haveDays.has(d) && d < today && new Date(`${d}T00:00:00Z`).getUTCDay() !== 0); // yakshanba — dars yo'q
  const cursorFrom = p.cursor ? addDays(tashkentDate(p.cursor), -1) : windowStart;
  const from = firstMissing && firstMissing < cursorFrom ? firstMissing : cursorFrom;
  const days = dayRange(from, today);
  let rowsWritten = 0;
  for (const day of days) {
    const r = await optionalEndpoint(
      () =>
        forEachPage(ctx, "attendance-stat", { group_by: "group", date_from: day, date_to: day }, async (items, page) => {
          const parsed = await parseItems(ctx, attendanceStatItem, items, page);
          const now = new Date();
          const uniq = new Map<string, typeof attendanceGroupDaily.$inferInsert>();
          for (const { item } of parsed) {
            const g = idOf(item.group);
            if (!g) continue; // guruhsiz (fakultet/universitet) qator — bu rejimda kutilmaydi
            // `date` bo'lsa — o'sha kun; bo'lmasa so'ralgan kun (oraliq = 1 kun)
            const d = item.date && /^\d{4}-\d{2}-\d{2}/.test(item.date) ? item.date.slice(0, 10) : day;
            uniq.set(`${g}|${d}`, {
              groupHemisId: g,
              departmentHemisId: idOf(item.department),
              day: d,
              students: intOrNull(item.students),
              lessons: intOrNull(item.lessons),
              absentOn: intOrNull(item.absent_on),
              absentOff: intOrNull(item.absent_off),
              onPercent: numOrNull(item.on_percent, 1e4),
              offPercent: numOrNull(item.off_percent, 1e4),
              totalPercent: numOrNull(item.total_percent, 1e4),
              syncedAt: now,
            });
          }
          const rows = [...uniq.values()];
          rowsWritten += await writePage(ctx, page, rows, async (tx, rs) => {
            await tx
              .insert(attendanceGroupDaily)
              .values(rs)
              .onConflictDoUpdate({ target: [attendanceGroupDaily.groupHemisId, attendanceGroupDaily.day], set: { ...excludedSet(attendanceGroupDaily, DAY_KEYS), updatedAt: sql`now()` } });
          });
        }),
      "attendance_stat_unavailable",
    );
    if (!r.ok) {
      partial = true;
      notes.push(r.note);
      break;
    }
  }
  notes.push(`days:${days.length}`, `group_days:${rowsWritten}`);
  return { partial, note: notes.join(",") };
}
