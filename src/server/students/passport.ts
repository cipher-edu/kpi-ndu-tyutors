/**
 * B3 · Talaba pasporti (`GET /api/v1/students/:id`, SOURCE-MAP §4.7) — `getStudent` + REAL qo'shimchalar:
 *  - kod → nom (`classifiers`): jins, kurs, ta'lim shakli/turi, to'lov shakli, holat, turar joy, ijtimoiy toifa, viloyat/tuman,
 *    yashash holati (D-66d: UI'da kod emas, nom);
 *  - GPA (D-65d: `<= 0` → baholanmagan), akademik qarz (E8 `student_academic`), davomat (E11 `student_absence`),
 *    kontrakt (E13 `student_contracts`) — jadval sinxronlanmagan bo'lsa `{ value: null, reason }`;
 *  - yashash holati/xonadoshlar — faqat Tutor API (`reason: tutor_api_not_connected`), telefon/manzil — faqat `contact` endpointida.
 * Scope `getStudent` da (boshqa fakultet → 404). HEMIS chaqirilmaydi.
 */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../../db/client";
import type { Actor } from "../http/service";
import { academicYears } from "../monitoring/academic";
import { labelsOf } from "../monitoring/labels";
import { have, missing, tableHasRows, type ReasonCode, type Sourced } from "../monitoring/reasons";
import { getStudent } from "./service";

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));

async function label(classifier: string, code: string | null | undefined): Promise<string | null> {
  if (!code) return null;
  return (await labelsOf(classifier, [code])).get(code) ?? null;
}

/** HEMIS student-absence-count-list faqat dars qoldirganlarni beradi: talaba semestri sinxronlangan bo'lsa — haqiqiy 0. */
async function absenceZeroIfSynced(studentId: string): Promise<Sourced<{ educationYear: string; semester: string; absentExcused: number; absentUnexcused: number; totalAbsences: number }>> {
  const r = rowsOf(
    await db.execute(sql`select a.education_year, a.semester from student_absence a join students s on s.semester_code = a.semester
      where s.id = ${studentId} and a.education_year = (select max(education_year) from student_absence) limit 1`),
  )[0];
  return r ? have({ educationYear: String(r.education_year), semester: String(r.semester ?? ""), absentExcused: 0, absentUnexcused: 0, totalAbsences: 0 }) : missing("not_synced");
}

export async function getStudentPassport(actor: Actor, id: string) {
  const s = await getStudent(actor, id);
  const [gender, course, educationForm, educationType, paymentForm, studentStatus, accommodation, socialCategory, province, district, livingStatus] = await Promise.all([
    label("h_gender", s.genderCode),
    label("h_course", s.levelCode),
    label("h_education_form", s.educationFormCode),
    label("h_education_type", s.educationTypeCode),
    label("h_payment_form", s.paymentFormCode),
    label("h_student_status", s.studentStatusCode),
    label("h_accommodation", s.accommodationCode),
    label("h_social_category", s.socialCategoryCode),
    label("h_soato", s.provinceCode),
    label("h_soato", s.districtCode),
    label("h_student_living_status", s.livingStatusCode),
  ]);

  const [hasAcademic, hasAbsence, hasContracts] = await Promise.all([tableHasRows("student_academic"), tableHasRows("student_absence"), tableHasRows("student_contracts")]);

  // I-QW05: joriy (ochiq) yil qatori siyrak — "0 qarz" soxta. Oxirgi YOPILGAN yil (yoki undan oldingi) ma'lumotli qatori olinadi;
  // talabada bunday qator yo'q (faqat ochiq yil / 1-kurs) → `semester_not_closed`.
  let academic: Sourced<{ educationYear: string; gpa: number | null; subjects: number | null; debtSubjects: number | null }> = missing("not_synced");
  if (hasAcademic) {
    const { closedYear } = await academicYears();
    const r = closedYear
      ? rowsOf(
          await db.execute(sql`select education_year, gpa, subjects, debt_subjects from student_academic
            where student_id = ${s.id} and education_year <= ${closedYear} and (gpa is not null or coalesce(subjects, 0) > 0)
            order by education_year desc limit 1`),
        )[0]
      : undefined;
    academic = r
      ? have({ educationYear: String(r.education_year), gpa: numOrNull(r.gpa) && Number(r.gpa) > 0 ? Number(r.gpa) : null, subjects: numOrNull(r.subjects), debtSubjects: numOrNull(r.debt_subjects) })
      : missing("semester_not_closed");
  }

  let attendance: Sourced<{ educationYear: string; semester: string; absentExcused: number; absentUnexcused: number; totalAbsences: number }> = missing("not_synced");
  if (hasAbsence) {
    const r = rowsOf(
      await db.execute(sql`select education_year, semester, absent_excused, absent_unexcused, total_absences from student_absence where student_id = ${s.id} order by education_year desc, semester desc limit 1`),
    )[0];
    // Ro'yxatda yo'q = 0 soat FAQAT talabaning joriy semestri sinxronlangan bo'lsa; aks holda null + sabab (soxta 0 emas).
    attendance = r
      ? have({
          educationYear: String(r.education_year),
          semester: String(r.semester ?? ""),
          absentExcused: Number(r.absent_excused ?? 0),
          absentUnexcused: Number(r.absent_unexcused ?? 0),
          totalAbsences: Number(r.total_absences ?? 0),
        })
      : await absenceZeroIfSynced(s.id);
  }

  let contract: Sourced<{ educationYear: string; amount: number | null; paid: number | null; debt: number | null; paidPct: number | null }> = missing("not_synced");
  if (hasContracts) {
    const r = rowsOf(
      await db.execute(sql`
        select education_year, sum(amount) as amount, sum(paid) as paid, sum(debt) as debt
          from student_contracts where student_id = ${s.id}
         group by education_year order by education_year desc limit 1`),
    )[0];
    if (r) {
      const amount = numOrNull(r.amount);
      const paid = numOrNull(r.paid);
      contract = have({ educationYear: String(r.education_year), amount, paid, debt: numOrNull(r.debt), paidPct: amount && amount > 0 && paid !== null ? Math.round((paid / amount) * 1000) / 10 : null });
    } else if (!/shartnoma|kontrakt/i.test(paymentForm ?? "") && s.paymentFormCode !== "12") {
      // Grant talabada kontrakt yo'q — bu "sinxronlanmagan" emas
      contract = have({ educationYear: "", amount: null, paid: null, debt: null, paidPct: null });
    }
  }

  const reasons: Record<string, ReasonCode> = {};
  if (s.gpa === null || s.gpa <= 0) reasons.gpa = "not_synced";
  if (academic.reason) reasons.academic = academic.reason;
  if (attendance.reason) reasons.attendance = attendance.reason;
  if (contract.reason) reasons.contract = contract.reason;
  if (!s.livingStatusCode) reasons.livingStatus = "tutor_api_not_connected";
  if (s.roommateCount === null) reasons.roommates = "tutor_api_not_connected";
  if (!s.tutor) reasons.tutor = "no_tutor_links";
  if (!s.risk) reasons.risk = "not_computed";

  return {
    ...s,
    gpa: s.gpa !== null && s.gpa > 0 ? s.gpa : null,
    labels: { gender, course, educationForm, educationType, paymentForm, studentStatus, accommodation, socialCategory, province, district, livingStatus },
    academic,
    attendance,
    contract,
    reasons,
  };
}

export type StudentPassportDto = Awaited<ReturnType<typeof getStudentPassport>>;
