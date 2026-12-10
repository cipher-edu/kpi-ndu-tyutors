/**
 * B1 — E7 `student-meta-log-list` → `student_status_events` (SOURCE-MAP §1(5), §10 B1 2).
 *
 * Hajmni cheklash: faqat "o'qimoqda" (11) DAN BOSHQA holatlar so'raladi — har kod uchun alohida filtr
 * `_student_status=<kod>` (kodlar `classifiers(h_student_status)` dan, qattiq yozilmaydi), joriy o'quv yili.
 * Inkremental: `created_at_from = kursor − 10 daq`. Idempotent: `ON CONFLICT (hemis_id)`.
 */
import "server-only";
import { and, eq, ne, sql } from "drizzle-orm";
import { studentStatusEvents } from "../../../db/schema/academic";
import { classifiers } from "../../../db/schema/org";
import { excludedSet, forEachPage, parseItems, writePage, type SyncCtx } from "../engine";
import { metaLogItem } from "../schemas";
import { hemisTime } from "../util";
import { ACTIVE_STUDENT_STATUS } from "./students";
import { educationYearCode, intOrNull, optionalEndpoint, relinkStudents, strOrNull, studentIndex } from "./_common";

const KEYS = [
  "studentHemisId",
  "studentId",
  "educationYear",
  "semesterCode",
  "levelCode",
  "groupHemisId",
  "departmentHemisId",
  "paymentFormCode",
  "statusCode",
  "reasonCode",
  "occurredAt",
  "syncedAt",
] as const;

export async function syncStatusEvents(ctx: SyncCtx, p: { createdFrom: Date | null; now: Date }): Promise<{ partial: boolean; note?: string }> {
  const codes = (
    await ctx.db
      .select({ code: classifiers.code })
      .from(classifiers)
      .where(and(eq(classifiers.classifier, "h_student_status"), ne(classifiers.code, ACTIVE_STUDENT_STATUS)))
  ).map((r) => r.code);
  if (!codes.length) return { partial: true, note: "no_status_classifier" };

  const year = educationYearCode(p.now);
  const idx = await studentIndex(ctx.db);
  let unmatched = 0;
  for (const code of codes) {
    const params: Record<string, string | number> = { _education_year: year, _student_status: code };
    if (p.createdFrom) params.created_at_from = Math.floor(p.createdFrom.getTime() / 1000);
    const r = await optionalEndpoint(
      () =>
        forEachPage(ctx, "student-meta-log-list", params, async (items, page) => {
          const parsed = await parseItems(ctx, metaLogItem, items, page);
          const now = new Date();
          const rows = parsed.map(({ item }) => {
            const studentId = idx.get(item._student) ?? null;
            if (!studentId) unmatched++;
            return {
              hemisId: item.id,
              studentHemisId: item._student,
              studentId,
              educationYear: strOrNull(item._education_year),
              semesterCode: strOrNull(item._semester),
              levelCode: strOrNull(item._level),
              groupHemisId: intOrNull(item._group),
              departmentHemisId: item._department ?? null,
              paymentFormCode: strOrNull(item._payment_form),
              statusCode: String(item._student_status),
              reasonCode: strOrNull(item._status_change_reason),
              occurredAt: hemisTime(item.created_at),
              syncedAt: now,
            };
          });
          await writePage(ctx, page, rows, async (tx, rs) => {
            await tx
              .insert(studentStatusEvents)
              .values(rs)
              .onConflictDoUpdate({ target: studentStatusEvents.hemisId, set: { ...excludedSet(studentStatusEvents, KEYS), updatedAt: sql`now()` } });
          });
        }),
      "endpoint_unavailable",
    );
    if (!r.ok) return { partial: true, note: r.note };
  }
  await relinkStudents(ctx.db, studentStatusEvents);
  // `student_id` topilmagani — talaba bizda yo'q (status ≠ 11 bo'lib `student_status` hali olib kelmagan); keyingi run bog'laydi
  return { partial: false, note: unmatched ? `unmatched_students:${unmatched}` : undefined };
}
