import { describe, expect, it } from "vitest";
import { SAMPLE_RESULT_656 } from "@/server/kpi/engine/__fixtures__/sample-result-656";
import { centiToPoints, DEFAULT_KPI_POLICY, ENGINE_VERSION, pointsToCenti, toKpiResultDto, type KpiResult } from "@/server/kpi/engine";

describe("KPI dvigatel tiplari (Sprint 0)", () => {
  it("centi ↔ ball", () => {
    expect(pointsToCenti(7.25)).toBe(725);
    expect(pointsToCenti(5.83)).toBe(583);
    expect(pointsToCenti(0.1 + 0.2)).toBe(30);
    expect(centiToPoints(7972)).toBe(79.72);
  });

  it("standart siyosat (§7.5, §7.7, Q-04, Q-06)", () => {
    expect(DEFAULT_KPI_POLICY).toMatchObject({ cap: { mode: "clamp", limit: 100 }, missing: "zero", zero: "not_evaluated", weights: { wA: 1, wB: 0 } });
    expect(ENGINE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("namuna natija izchil: mezon → blok → rawA (golden 1: 79.72)", () => {
    const r: KpiResult = SAMPLE_RESULT_656;
    for (const b of r.blocks) {
      const sum = r.criteria.filter((c) => c.blockCode === b.code).reduce((s, c) => s + (c.points ?? 0), 0);
      expect(Math.min(sum, b.max), `blok ${b.code}`).toBe(b.points);
      const maxSum = r.criteria.filter((c) => c.blockCode === b.code).reduce((s, c) => s + c.max, 0);
      expect(maxSum).toBe(b.max);
    }
    expect(r.blocks.reduce((s, b) => s + b.max, 0)).toBe(10000);
    expect(r.blocks.reduce((s, b) => s + b.points, 0)).toBe(r.rawA);
    expect(r.rawA).toBe(7972);
    expect(r.category.code).toBe("effective");
  });

  it("DTO ball birligida (D-40)", () => {
    const d = toKpiResultDto(SAMPLE_RESULT_656);
    expect(d.A).toBe(79.72);
    expect(d.total).toBe(79.72);
    expect(d.criteria.find((c) => c.code === "1.2")?.points).toBe(5.83);
    expect(d.blocks[0]).toMatchObject({ max: 25, points: 22.78 });
    expect(d.B).toBeNull();
  });
});
