import "server-only";
import { lastSuccessAt } from "@/server/monitoring";

/*
 * Sahifa sarlavhasidagi "Ma'lumot holati: HEMIS, oxirgi sinxron HH:MM" uchun manba (dashboard-monitoring §1.3).
 * B3 `lastSuccessAt` — `sync_runs` dagi oxirgi success/partial run. Faqat lokal baza, HEMIS chaqirilmaydi.
 */

/** Sahifa turlari → asosiy HEMIS resurslari (sync resurs nomlari, `SYNC_RESOURCE_LABELS`). */
export const PAGE_SOURCES = {
  students: ["students"],
  dashboard: ["students"],
  rating: ["students", "student_gpa"],
  tutors: ["employees", "tutor_links"],
  monitoring: ["students", "tutor_links"],
  visits: ["tutor_links"],
  student: ["students"],
} as const satisfies Record<string, readonly string[]>;

/**
 * Berilgan resurslarning oxirgi muvaffaqiyatli sinxroni. Bir nechta bo'lsa — eng ESKISI (eskirgan qism yashirinmasin, §1.3);
 * hech biri sinxronlanmagan bo'lsa — null. Hech qachon ishlamagan resurs e'tiborsiz (sabab blok darajasida ko'rsatiladi).
 */
export async function lastSync(resources: readonly string[]): Promise<string | null> {
  const at = await lastSuccessAt(resources).catch(() => ({}) as Record<string, string | null>);
  const xs = Object.values(at).filter((x): x is string => !!x).sort();
  return xs[0] ?? null;
}
