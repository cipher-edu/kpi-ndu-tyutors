/**
 * B1 — E8 `student-gpa-list?_education_year=<yil>` → `student_academic` (GPA, akademik qarz fanlari soni).
 * Joriy o'quv yili uchun yozuv hali bo'lmasa (semestr yopilmagan) — oldingi o'quv yili olinadi (note `year:<kod>`).
 * Idempotent: `ON CONFLICT (student_hemis_id, education_year)`. `gpa <= 0` → NULL (baholanmagan).
 */
import "server-only";
import { sql } from "drizzle-orm";
import { studentAcademic } from "../../../db/schema/academic";
import {
  excludedSet,
  forEachPage,
  parseItems,
  writePage,
  type SyncCtx,
} from "../engine";
import { gpaItem } from "../schemas";
import { codeOf } from "../util";
import { gpa } from "./students";
import {
  educationYearCode,
  intOrNull,
  numOrNull,
  optionalEndpoint,
  relinkStudents,
  studentIndex,
} from "./_common";

const KEYS = [
  "hemisId",
  "studentId",
  "levelCode",
  "gpa",
  "creditSum",
  "subjects",
  "debtSubjects",
  "method",
  "syncedAt",
] as const;

export async function syncStudentGpa(
  ctx: SyncCtx,
  p: { now: Date },
): Promise<{ partial: boolean; note?: string }> {
  const cur = educationYearCode(p.now);
  // 1 so'rov: joriy yil bo'sh bo'lsa — oldingi yil
  const probe = await optionalEndpoint(
    () => ctx.source.listPage("student-gpa-list", { _education_year: cur }, 1),
    "endpoint_unavailable",
  );
  if (!probe.ok) return { partial: true, note: probe.note };
  // Joriy yil (semestr yopilmagan — GPA ko'pincha yo'q, qarzdorlik bor) + oldingi yil (yakuniy GPA). Ikkalasi ham saqlanadi.
  const years =
    probe.value.totalCount > 0
      ? [cur, String(Number(cur) - 1)]
      : [String(Number(cur) - 1)];

  const idx = await studentIndex(ctx.db);
  const failed: string[] = [];
  for (const year of years) {
    try {
      await forEachPage(
        ctx,
        "student-gpa-list",
        { _education_year: year },
        async (items, page) => {
          const parsed = await parseItems(ctx, gpaItem, items, page);
          const now = new Date();
          // bitta sahifada bir talaba ikki marta kelsa — oxirgisi (ON CONFLICT bitta INSERT ichida takrorni ko'tarmaydi)
          // kalit — (talaba, o'quv yili): HEMIS `_education_year` filtri bilan ham boshqa yil yozuvlarini qaytarishi kuzatildi
          const byStudent = new Map<
            string,
            typeof studentAcademic.$inferInsert
          >();
          for (const { item } of parsed) {
            byStudent.set(
              `${item._student}|${codeOf(item.educationYear) ?? year}`,
              {
                hemisId: item.id ?? null,
                studentHemisId: item._student,
                studentId: idx.get(item._student) ?? null,
                educationYear: codeOf(item.educationYear) ?? year,
                levelCode: codeOf(item.level),
                gpa: gpa(item.gpa),
                creditSum: numOrNull(item.credit_sum, 1e5),
                subjects: clampSmall(item.subjects),
                debtSubjects: clampSmall(item.debt_subjects),
                method: item.method ?? null,
                syncedAt: now,
              },
            );
          }
          const rows = [...byStudent.values()];
          await writePage(ctx, page, rows, async (tx, rs) => {
            await tx
              .insert(studentAcademic)
              .values(rs)
              .onConflictDoUpdate({
                target: [
                  studentAcademic.studentHemisId,
                  studentAcademic.educationYear,
                ],
                set: {
                  ...excludedSet(studentAcademic, KEYS),
                  updatedAt: sql`now()`,
                },
              });
          });
        },
      );
    } catch (e) {
      // bir yil (odatda oldingi) xato bersa — qolgan yil(lar) saqlanadi, run `partial`
      if (year === years[0] && years.length === 1) throw e;
      failed.push(
        `${year}:${e instanceof Error ? ((e as { code?: string }).code ?? e.name) : "error"}`,
      );
    }
  }
  await relinkStudents(ctx.db, studentAcademic);
  return {
    partial: failed.length > 0,
    note: `years:${years.join("+")}${failed.length ? ` failed:${failed.join(",")}` : ""}`,
  };
}

function clampSmall(v: unknown): number | null {
  const n = intOrNull(v);
  return n === null || n < 0 || n > 32000 ? null : n;
}
