/**
 * B3 · "Sinxronlanmagan" sabab kodlari (SOURCE-MAP §7, D-62d) va manba qamrovi yordamchilari.
 *
 * Qoida: ma'lumot manbasi yo'q / sinxronlanmagan → soxta 0 EMAS, `{ value: null, reason }`. UI matni — F1 `strings.ts`.
 * Faqat lokal baza o'qiladi (HEMIS chaqirilmaydi, BRIEF 2).
 */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../../db/client";

export const REASON_CODES = [
  /** Resurs hech qachon muvaffaqiyatli ishlamagan (yoki bunday sinxron resursi hali yo'q). */
  "not_synced",
  /** Tyutor↔talaba biriktirishi yo'q (`tutor_links: no_tutor_pin`, Q-02). */
  "no_tutor_links",
  /** HEMIS tyutor kabineti (Tutor API tokeni) birorta tyutorda ulanmagan. */
  "tutor_api_not_connected",
  /** Tutor API qisman (k/n tyutor). */
  "partial_tutor_api",
  /** HEMIS bu maydonni bermaydi (masalan intizomiy chora). */
  "hemis_field_absent",
  /** Oxirgi muvaffaqiyatli sinxron jadval oralig'ining 2 baravaridan eski. */
  "stale",
  /** Modul (KPI) hali sozlanmagan — jadvallar yo'q. */
  "module_not_configured",
  /** Hosila hisob (risk:score, metrics:build) hali ishlamagan. */
  "not_computed",
  /** Tyutorda ERP akkaunti yo'q / hech qachon kirmagan. */
  "no_erp_account",
  /** Klassifikator → semantik kalit mapping'i (housing/social) topilmadi. */
  "mapping_missing",
  /** Joriy o'quv yili semestri yopilmagan — qarz/o'zlashtirish hali yo'q (oxirgi yopilgan yil ham yo'q, I-QW02). */
  "semester_not_closed",
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

/** Qiymat yoki sabab bilan `null`. */
export type Sourced<T> = { value: T; reason: null } | { value: null; reason: ReasonCode };

export const have = <T>(value: T): Sourced<T> => ({ value, reason: null });
export const missing = <T = never>(reason: ReasonCode): Sourced<T> => ({ value: null, reason });

/** Ma'lumot manbasi tavsifi (`meta.sources[]`). */
export type SourceInfo = { key: string; label: string; asOf: string | null; reason: ReasonCode | null };

function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const r = (res as { rows?: unknown } | null)?.rows;
  return Array.isArray(r) ? (r as Record<string, unknown>[]) : [];
}

const iso = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/**
 * B1 ning yangi HEMIS jadvallari (SOURCE-MAP E7–E13) — migratsiya hali qo'llanmagan bo'lishi mumkin:
 * jadval yo'q → `false` (so'rov yiqilmaydi, sabab `not_synced`). Faqat oq ro'yxatdagi nomlar (SQL injection yo'q).
 */
export const HEMIS_EXTRA_TABLES = ["student_status_events", "student_academic", "student_absence", "attendance_group_daily", "student_contracts"] as const;
export type HemisExtraTable = (typeof HEMIS_EXTRA_TABLES)[number];

/** Jadval mavjud va kamida bitta yozuv bor. */
export async function tableHasRows(name: HemisExtraTable): Promise<boolean> {
  if (!(HEMIS_EXTRA_TABLES as readonly string[]).includes(name)) return false;
  const reg = rowsOf(await db.execute(sql`select to_regclass(${`public.${name}`}) is not null as ok`))[0];
  if (!reg?.ok) return false;
  const r = rowsOf(await db.execute(sql`select exists (select 1 from ${sql.identifier(name)}) as ok`))[0];
  return r?.ok === true;
}

/** Resurs bo'yicha oxirgi muvaffaqiyatli (success/partial) run tugash vaqti — `asOf` uchun. */
export async function lastSuccessAt(resources: readonly string[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = Object.fromEntries(resources.map((r) => [r, null]));
  if (!resources.length) return out;
  const res = await db.execute(sql`
    select resource, max(finished_at) as at
      from sync_runs
     where status in ('success', 'partial') and resource in (${sql.join(resources.map((r) => sql`${r}`), sql`, `)})
     group by resource`);
  for (const r of rowsOf(res)) out[String(r.resource)] = iso(r.at);
  return out;
}

/** Tyutor↔talaba biriktirish qamrovi (scope'dan qat'i nazar — faqat sonlar). */
export async function tutorLinkCoverage(): Promise<{ linkedTutors: number; totalTutors: number; linkedStudents: number }> {
  const res = await db.execute(sql`
    select (select count(*)::int from tutors where active) as total,
           (select count(distinct ts.tutor_id)::int from tutor_students ts join tutors t on t.id = ts.tutor_id and t.active where ts.valid_to is null) as linked,
           (select count(*)::int from tutor_students where valid_to is null) as students`);
  const r = rowsOf(res)[0] ?? {};
  return { totalTutors: Number(r.total ?? 0), linkedTutors: Number(r.linked ?? 0), linkedStudents: Number(r.students ?? 0) };
}

/** Tutor API (tyutor JWT) ulangan tyutorlar soni — `hemis_tutor_tokens` (faqat mavjudlik; token o'qilmaydi). */
export async function tutorApiCoverage(): Promise<{ connected: number; totalTutors: number }> {
  const res = await db.execute(sql`
    select (select count(*)::int from tutors where active) as total,
           (select count(*)::int from tutors t join hemis_tutor_tokens h on h.user_id = t.user_id where t.active) as connected`);
  const r = rowsOf(res)[0] ?? {};
  return { totalTutors: Number(r.total ?? 0), connected: Number(r.connected ?? 0) };
}

/** Tutor API qamroviga qarab sabab: 0 → `tutor_api_not_connected`, k<n → `partial_tutor_api`, n → null. */
export function tutorApiReason(c: { connected: number; totalTutors: number }): ReasonCode | null {
  if (c.connected === 0) return "tutor_api_not_connected";
  return c.connected < c.totalTutors ? "partial_tutor_api" : null;
}
