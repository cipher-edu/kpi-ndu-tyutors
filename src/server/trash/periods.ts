/** D-128: sana (Toshkent `YYYY-MM-DD`) yakunlangan (`closed|archived`) KPI choragiga tushadimi — nomi yoki null. */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../../db/client";

export async function closedQuarterOn(day: string): Promise<string | null> {
  const res = (await db.execute(
    sql`select name from kpi_periods where deleted_at is null and kind = 'quarter' and status in ('closed', 'archived') and starts_on <= ${day}::date and ends_on >= ${day}::date limit 1`,
  )) as unknown as { rows?: { name: string }[] };
  return res.rows?.[0]?.name ?? null;
}

export function tashkentDay(d: Date): string {
  return new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
}
