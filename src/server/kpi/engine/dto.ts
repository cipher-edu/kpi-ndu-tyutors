/** B3 · `KpiResult` (centi) → `KpiResultDto` (ball, 2 xona; D-40). Sof. */
import type { Centi, KpiResult, KpiResultDto } from "./types";

export function centiToPoints(c: Centi): number {
  return Math.round(c) / 100;
}

/** Ball (≤ 2 xona) → centi; ROUND_HALF_UP (manfiy bo'lmagan qiymatlar uchun). */
export function pointsToCenti(p: number): Centi {
  return Math.sign(p) * Math.round(Math.abs(p) * 100 + 1e-9);
}

export function toKpiResultDto(r: KpiResult): KpiResultDto {
  const crit = (c: KpiResult["criteria"][number]) => ({ ...c, max: centiToPoints(c.max), points: c.points === null ? null : centiToPoints(c.points) });
  const blk = (b: KpiResult["blocks"][number]) => ({ ...b, max: centiToPoints(b.max), points: centiToPoints(b.points) });
  const { bCriteria, bBlocks, ...rest } = r;
  return {
    ...rest,
    ...(bCriteria ? { bCriteria: bCriteria.map(crit) } : {}),
    ...(bBlocks ? { bBlocks: bBlocks.map(blk) } : {}),
    criteria: r.criteria.map(crit),
    blocks: r.blocks.map(blk),
    modifiers: r.modifiers.map((m) => ({ ...m, before: centiToPoints(m.before), after: centiToPoints(m.after) })),
    rawA: centiToPoints(r.rawA),
    A: centiToPoints(r.A),
    overflow: centiToPoints(r.overflow),
    B: r.B === null ? null : centiToPoints(r.B),
    total: centiToPoints(r.total),
  };
}
