/**
 * D-122 · Rahbariyat paneli (`/dashboard/leadership`) kirish qoidasi. Sof modul (DB/Next importsiz) — test va menyu uchun.
 *  - `superadmin`, `leadership` → butun universitet;
 *  - `dean` → faqat o'z fakulteti (fakultet filtri qulflanadi; bir nechta dekanlik — ro'yxat ichida tanlov);
 *  - boshqa rollar → yo'q (sahifa 404).
 */
import type { Role, RoleGrant } from "../rbac";

export const LEADERSHIP_GLOBAL_ROLES: readonly Role[] = ["superadmin", "leadership"];
export const LEADERSHIP_ROLES: readonly Role[] = [...LEADERSHIP_GLOBAL_ROLES, "dean"];

export type LeadershipAccess = { kind: "all" } | { kind: "faculties"; facultyIds: string[] } | { kind: "none" };

export function leadershipAccess(grants: readonly Pick<RoleGrant, "role" | "facultyId">[]): LeadershipAccess {
  if (grants.some((g) => LEADERSHIP_GLOBAL_ROLES.includes(g.role))) return { kind: "all" };
  const ids = [...new Set(grants.filter((g) => g.role === "dean" && g.facultyId).map((g) => g.facultyId!))].sort();
  return ids.length ? { kind: "faculties", facultyIds: ids } : { kind: "none" };
}

/**
 * Filtrdagi fakultet → amaldagi fakultetlar ro'yxati (`null` — hammasi). Dekan: so'ralgan fakultet ruxsat ichida bo'lmasa —
 * o'z fakultet(lar)i; bitta fakultet bo'lsa filtr qulflangan (`locked`).
 */
export function effectiveFaculties(access: LeadershipAccess, requested?: string | null): { facultyIds: string[] | null; locked: string | null } {
  if (access.kind === "none") return { facultyIds: [], locked: null };
  if (access.kind === "all") return { facultyIds: requested ? [requested] : null, locked: null };
  const locked = access.facultyIds.length === 1 ? access.facultyIds[0]! : null;
  if (requested && access.facultyIds.includes(requested)) return { facultyIds: [requested], locked };
  return { facultyIds: access.facultyIds, locked };
}
