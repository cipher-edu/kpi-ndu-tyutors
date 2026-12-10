/** B1 — E6–E13 resurslari uchun umumiy yordamchilar (faqat DB o'qish, HEMIS chaqiruvi yo'q). */
import "server-only";
import { gt, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { students } from "../../../db/schema/students";
import { isHemisError } from "../../hemis/http";
import type { Exec } from "../engine";
import { tashkentDate } from "../util";

/** Talaba HEMIS id → bizdagi uuid (17k qator — xotirada, bitta so'rov). Manfiy (sinov) id'lar kirmaydi. */
export async function studentIndex(db: Exec): Promise<Map<number, string>> {
  const rows = await db.select({ id: students.id, hemisId: students.hemisId }).from(students).where(gt(students.hemisId, 0));
  return new Map(rows.map((r) => [r.hemisId, r.id]));
}

/** HEMIS `educationYear.code` — o'quv yilining birinchi yili (`2026` = 2026-2027). Sentabrdan yangi yil. */
export function educationYearCode(now: Date = new Date()): string {
  const [y, m] = tashkentDate(now).split("-").map(Number);
  return String(m >= 9 ? y : y - 1);
}

/** O'quv yili boshi (1-sentabr 00:00 Toshkent = UTC 31-avgust 19:00). */
export function educationYearStart(now: Date = new Date()): Date {
  return new Date(Date.UTC(Number(educationYearCode(now)), 7, 31, 19, 0, 0));
}

/**
 * Ixtiyoriy endpoint: HEMIS o'rnatmasida yo'q bo'lsa (404/422 → CLIENT_ERROR) run yiqilmaydi, `note` qaytadi.
 * 401/403, 429, 5xx — odatdagidek yuqoriga (to'xtash, qayta urinish).
 */
export async function optionalEndpoint<T>(fn: () => Promise<T>, note: string): Promise<{ ok: true; value: T } | { ok: false; note: string }> {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    if (isHemisError(e) && e.code === "CLIENT_ERROR") return { ok: false, note };
    throw e;
  }
}

export function intOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

export function numOrNull(v: unknown, max = 1e13): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "string" ? Number(v.replace(/\s+/g, "").replace(",", ".")) : Number(v);
  return Number.isFinite(n) && Math.abs(n) < max ? Math.round(n * 100) / 100 : null;
}

export const strOrNull = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));

/** `student_id IS NULL` qatorlarni keyinroq paydo bo'lgan talabalarga bog'lash (talaba sinxronidan keyin). */
export async function relinkStudents(db: Exec, table: PgTable): Promise<void> {
  await db.execute(
    sql`update ${table} t set student_id = s.id from students s where t.student_id is null and s.hemis_id = t.student_hemis_id`,
  );
}
