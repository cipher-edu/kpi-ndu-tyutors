import "server-only";
import type { RbacContext } from "@/server/auth";
import { getMySummary, type MySummaryDto } from "@/server/org";
import { getStudentRegistry, REGISTRY_SORTS, type RegistrySort } from "@/server/students/registry";
import { lastSync, PAGE_SOURCES } from "@/components/dashboard/freshness.server";
import { load, type Loaded } from "@/components/dashboard/load.server";
import { one, type SearchParams } from "./list";

/*
 * Tyutor kabineti (`/me`, `/me/students`) — B3 `getMySummary` (o'z `tutorId`, scope `self`) va talabalar reyestri
 * (`getStudentRegistry({ tutorId })`). Manbasiz bloklar `{ value: null, reason }` (D-62d).
 */

/** Tyutor profili yo'q foydalanuvchi → `null` (sahifa "tyutor profili topilmadi" holatini ko'rsatadi). */
export function fetchMySummary(ctx: RbacContext): Promise<Loaded<MySummaryDto | null>> {
  return load(() => (ctx.tutorId ? getMySummary(ctx) : null), lastSync(PAGE_SOURCES.tutors));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function fetchMyStudents(ctx: RbacContext, tutorId: string, sp: SearchParams) {
  const sort = REGISTRY_SORTS.find((s) => s === one(sp, "sort")) ?? ("name" as RegistrySort);
  const group = one(sp, "group");
  const size = Number.parseInt(one(sp, "size") ?? "50", 10);
  return load(
    () =>
      getStudentRegistry(ctx, {
        tutorId,
        q: one(sp, "q")?.slice(0, 100),
        groupId: group && UUID_RE.test(group) ? group : undefined,
        sort,
        page: Math.max(1, Number.parseInt(one(sp, "page") ?? "1", 10) || 1),
        size: [50, 100, 200].includes(size) ? size : 50,
      }),
    lastSync(PAGE_SOURCES.students),
  );
}
