import "server-only";
import type { RbacContext } from "@/server/auth";

/*
 * Tyutor sahifalari yordamchilari (F2). Ma'lumot — FAQAT B3 real servislari (`@/server/org`, `@/server/students`,
 * `@/server/visits`); sintetik fixture olib tashlandi (D-62d).
 */

/** Faqat tyutor roli (UX §4.3: tyutor ro'yxat o'rniga o'z kabinetini ko'radi). */
export function isTutorOnly(ctx: RbacContext): boolean {
  return ctx.grants.length > 0 && ctx.grants.every((g) => g.role === "tutor");
}
