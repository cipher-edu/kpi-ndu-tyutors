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
  return {
    ...r,
    criteria: r.criteria.map((c) => ({ ...c, max: centiToPoints(c.max), points: c.points === null ? null : centiToPoints(c.points) })),
    blocks: r.blocks.map((b) => ({ ...b, max: centiToPoints(b.max), points: centiToPoints(b.points) })),
    modifiers: r.modifiers.map((m) => ({ ...m, before: centiToPoints(m.before), after: centiToPoints(m.after) })),
    rawA: centiToPoints(r.rawA),
    A: centiToPoints(r.A),
    overflow: centiToPoints(r.overflow),
    B: r.B === null ? null : centiToPoints(r.B),
    total: centiToPoints(r.total),
  };
}
