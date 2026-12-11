/**
 * D-132 · Taqdimot (`/presentation`) kirish qoidasi. Sof modul (DB/Next importsiz) — test va menyu uchun.
 *  - `superadmin`, `leadership`, `commission_chair` → butun universitet;
 *  - `dean` → faqat o'z fakulteti (bir nechta dekanlik — ro'yxat ichida tanlov);
 *  - boshqa rollar (tyutor, komissiya, inspektor, admin) → yo'q (sahifa 404).
 * Agregat servislar (rahbariyat paneli, KPI natijalari, tyutorsiz guruhlar, yashash) shu doiraga teng "xizmat konteksti" bilan
 * chaqiriladi: global → `leadership` (R), fakultet → `dean` (S). Shunda barcha bo'limlar AYNAN bir xil scope'ni ko'radi.
 */
import type { RbacContext, Role, RoleGrant } from "../rbac";
import type { LeadershipAccess } from "../leadership/access";

export const PRESENTATION_GLOBAL_ROLES: readonly Role[] = ["superadmin", "leadership", "commission_chair"];
export const PRESENTATION_ROLES: readonly Role[] = [...PRESENTATION_GLOBAL_ROLES, "dean"];

export type PresentationAccess = LeadershipAccess;

export function presentationAccess(grants: readonly Pick<RoleGrant, "role" | "facultyId">[]): PresentationAccess {
  if (grants.some((g) => PRESENTATION_GLOBAL_ROLES.includes(g.role))) return { kind: "all" };
  const ids = [...new Set(grants.filter((g) => g.role === "dean" && g.facultyId).map((g) => g.facultyId!))].sort();
  return ids.length ? { kind: "faculties", facultyIds: ids } : { kind: "none" };
}

/** Faqat o'qish uchun xizmat konteksti (scope = taqdimot doirasi). `none` → null. */
export function serviceContext(actor: Pick<RbacContext, "userId">, access: PresentationAccess): RbacContext | null {
  if (access.kind === "none") return null;
  const grants: RoleGrant[] =
    access.kind === "all"
      ? [{ role: "leadership", scopeKind: "global", facultyId: null }]
      : access.facultyIds.map((id) => ({ role: "dean" as const, scopeKind: "faculty" as const, facultyId: id }));
  return { userId: actor.userId, tutorId: null, grants };
}

/** Solishtirish uchun ikki fakultet (ruxsat ichida, har xil). Aks holda null. */
export function compareFaculties(access: PresentationAccess, raw: string | null | undefined, available: readonly string[]): [string, string] | null {
  if (!raw || access.kind === "none") return null;
  const ids = [...new Set(raw.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean))];
  if (ids.length !== 2) return null;
  const allowed = (id: string) => available.includes(id) && (access.kind === "all" || access.facultyIds.includes(id));
  return allowed(ids[0]!) && allowed(ids[1]!) ? [ids[0]!, ids[1]!] : null;
}
