/** B1 — `department-list` → `departments` (full). Ota bo'linma (parent) barcha sahifalardan keyin ulanadi. */
import "server-only";
import { sql } from "drizzle-orm";
import { departments, type DepartmentKind } from "../../../db/schema/org";
import { deactivateUnseen, excludedSet, forEachPage, parseItems, writePage, type SyncCtx } from "../engine";
import { departmentItem, type DepartmentItem } from "../schemas";
import { codeOf, hemisTime, idOf, nameOf } from "../util";

/** HEMIS `structureType` → bizning `kind`. Nom bo'yicha (kodlar OTM'larda farq qiladi), so'ng kod. */
export function departmentKind(it: Pick<DepartmentItem, "structureType" | "parent">): DepartmentKind {
  const name = (nameOf(it.structureType) ?? "").toLowerCase();
  if (/universitet|institut|akademiya|rektorat/.test(name) && !idOf(it.parent)) return "university";
  if (/fakultet|faculty|факультет/.test(name)) return "faculty";
  if (/kafedra|chair|кафедра/.test(name)) return "chair";
  if (/bo['‘’`ʻ]?lim|markaz|department|отдел|бўлим/.test(name)) return "section";
  if (!idOf(it.parent)) return "university";
  const code = codeOf(it.structureType);
  if (code === "11") return "faculty";
  if (code === "12") return "chair";
  return "other";
}

const KEYS = ["kind", "structureTypeCode", "name", "code", "active", "hemisUpdatedAt", "syncedAt", "hemisActive"] as const;

export async function syncDepartments(ctx: SyncCtx): Promise<{ partial: boolean; note?: string }> {
  const parents = new Map<number, number>();
  await forEachPage(ctx, "department-list", {}, async (items, page) => {
    const parsed = await parseItems(ctx, departmentItem, items, page);
    const now = new Date();
    const rows = parsed.map(({ item }) => {
      const p = idOf(item.parent);
      if (p) parents.set(item.id, p);
      return {
        hemisId: item.id,
        kind: departmentKind(item),
        structureTypeCode: codeOf(item.structureType),
        name: { uz: item.name },
        code: item.code === null || item.code === undefined ? null : String(item.code),
        active: item.active ?? true,
        hemisUpdatedAt: hemisTime(item.updated_at),
        syncedAt: now,
        hemisActive: true,
      };
    });
    await writePage(ctx, page, rows, async (tx, rs) => {
      await tx.insert(departments).values(rs).onConflictDoUpdate({ target: departments.hemisId, set: { ...excludedSet(departments, KEYS), updatedAt: sql`now()` } });
    });
  });

  // parent_id: hemis parent → uuid (bitta UPDATE … FROM, sahifalardan keyin)
  if (parents.size) {
    const pairs = [...parents.entries()];
    for (let i = 0; i < pairs.length; i += 500) {
      const chunk = pairs.slice(i, i + 500);
      const values = sql.join(chunk.map(([c, p]) => sql`(${c}::int, ${p}::int)`), sql`, `);
      await ctx.db.execute(sql`
        update ${departments} d set parent_id = p.id
        from (values ${values}) as v(child, parent)
        join ${departments} p on p.hemis_id = v.parent
        where d.hemis_id = v.child and d.parent_id is distinct from p.id`);
    }
  }
  // Shu run'da ildiz bo'lib kelganlar (parent yo'q) — eski parent_id tozalanadi
  const childIds = `{${[...parents.keys()].join(",")}}`;
  await ctx.db.execute(sql`
    update ${departments} set parent_id = null
    where hemis_id > 0 and parent_id is not null and synced_at >= ${ctx.run.startedAt.toISOString()}::timestamptz
      and not (hemis_id = any(${childIds}::int[]))`);

  const d = await deactivateUnseen(ctx, departments);
  return d.guarded ? { partial: true, note: "deactivation_guard" } : { partial: false };
}
