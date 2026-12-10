/** B1 — `group-list` → `groups` (full). `faculty_id` — guruh bo'linmasidan yuqoriga yurib topilgan fakultet. */
import "server-only";
import { sql } from "drizzle-orm";
import { groups } from "../../../db/schema/org";
import { deactivateUnseen, excludedSet, forEachPage, loadDeptIndex, parseItems, writePage, type SyncCtx } from "../engine";
import { groupItem } from "../schemas";
import { codeOf, hemisTime, idOf } from "../util";

const KEYS = [
  "facultyId",
  "specialtyCode",
  "specialtyName",
  "name",
  "levelCode",
  "educationFormCode",
  "educationTypeCode",
  "educationLangCode",
  "curriculumHemisId",
  "hemisUpdatedAt",
  "syncedAt",
  "hemisActive",
] as const;

export async function syncGroups(ctx: SyncCtx): Promise<{ partial: boolean; note?: string }> {
  const depts = await loadDeptIndex(ctx.db);
  await forEachPage(ctx, "group-list", {}, async (items, page) => {
    const parsed = await parseItems(ctx, groupItem, items, page);
    const now = new Date();
    const rows = parsed.map(({ item }) => {
      const dept = idOf(item.department);
      return {
        hemisId: item.id,
        facultyId: depts.facultyOf(dept) ?? depts.idOf(dept),
        specialtyCode: item.specialty?.code === null || item.specialty?.code === undefined ? null : String(item.specialty.code),
        specialtyName: item.specialty?.name ?? null,
        name: item.name,
        levelCode: codeOf(item.level),
        educationFormCode: codeOf(item.educationForm),
        educationTypeCode: codeOf(item.educationType),
        educationLangCode: codeOf(item.educationLang),
        curriculumHemisId: idOf(item._curriculum),
        hemisUpdatedAt: hemisTime(item.updated_at),
        syncedAt: now,
        hemisActive: true,
      };
    });
    await writePage(ctx, page, rows, async (tx, rs) => {
      await tx.insert(groups).values(rs).onConflictDoUpdate({ target: groups.hemisId, set: { ...excludedSet(groups, KEYS), updatedAt: sql`now()` } });
    });
  });
  const d = await deactivateUnseen(ctx, groups);
  return d.guarded ? { partial: true, note: "deactivation_guard" } : { partial: false };
}
