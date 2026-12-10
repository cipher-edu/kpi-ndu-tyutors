/**
 * B1 — `classifier-list` → `classifiers` (full, haftada bir). Element: `{classifier, name, options:[{code, name}]}`.
 * Klassifikatorlar o'chirilmaydi (tarixiy kodlar eski yozuvlarda qoladi).
 */
import "server-only";
import { sql } from "drizzle-orm";
import { classifiers } from "../../../db/schema/org";
import { forEachPage, parseItems, writePage, type SyncCtx } from "../engine";
import { classifierItem } from "../schemas";

export async function syncClassifiers(ctx: SyncCtx): Promise<{ partial: boolean; note?: string }> {
  await forEachPage(ctx, "classifier-list", {}, async (items, page) => {
    const parsed = await parseItems(ctx, classifierItem, items, page);
    const seen = new Map<string, { classifier: string; code: string; name: { uz: string }; hemisId: null }>();
    for (const { item } of parsed) {
      for (const o of item.options) {
        const code = String(o.code);
        seen.set(`${item.classifier}\u0000${code}`, { classifier: item.classifier, code, name: { uz: o.name }, hemisId: null });
      }
    }
    const rows = [...seen.values()];
    await writePage(ctx, page, rows, async (tx, rs) => {
      await tx
        .insert(classifiers)
        .values(rs.map(({ classifier, code, name }) => ({ classifier, code, name })))
        .onConflictDoUpdate({ target: [classifiers.classifier, classifiers.code], set: { name: sql.raw(`excluded."name"`), updatedAt: sql`now()` } });
    });
  });
  return { partial: false };
}
