/** §7.9 golden testlar (o'zgarmas fikstura: `src/server/kpi/engine/__fixtures__/*.json`). */
import { describe, expect, it } from "vitest";
import cases from "@/server/kpi/engine/__fixtures__/golden-cases.json";
import m656 from "@/server/kpi/engine/__fixtures__/model-vm656.json";
import m501 from "@/server/kpi/engine/__fixtures__/model-otfiv501.json";
import mB from "@/server/kpi/engine/__fixtures__/model-internal-b.json";
import {
  computeKpi,
  DEFAULT_KPI_POLICY,
  toKpiResultDto,
  validateModel,
  type KpiInput,
  type KpiModelVersionDef,
  type KpiPolicy,
} from "@/server/kpi/engine";

const MODELS: Record<string, KpiModelVersionDef> = {
  vm656: m656 as unknown as KpiModelVersionDef,
  otfiv501: m501 as unknown as KpiModelVersionDef,
  internal_b: mB as unknown as KpiModelVersionDef,
};

type Case = {
  name: string;
  model: string;
  bModel?: string;
  input: KpiInput;
  policy?: Partial<KpiPolicy>;
  expect: {
    rawA: number;
    A: number;
    overflow?: number;
    B?: number;
    category: string;
    forced: boolean;
    total: number;
    bonusCapPercent?: number;
    modifierAfter?: Record<string, number>;
  };
};

describe("golden fikstura modellari nashr validatsiyasidan o'tadi", () => {
  for (const [code, m] of Object.entries(MODELS)) {
    it(code, () => expect(validateModel(m)).toEqual([]));
  }
});

describe("§7.9 golden misollar", () => {
  for (const c of cases as unknown as Case[]) {
    it(c.name, () => {
      const policy: KpiPolicy = { ...DEFAULT_KPI_POLICY, ...c.policy };
      const r = toKpiResultDto(computeKpi(c.input, MODELS[c.model], policy, { bModel: c.bModel ? MODELS[c.bModel] : null }));
      expect(r.rawA).toBe(c.expect.rawA);
      expect(r.A).toBe(c.expect.A);
      if (c.expect.overflow !== undefined) expect(r.overflow).toBe(c.expect.overflow);
      if (c.expect.B !== undefined) expect(r.B).toBe(c.expect.B);
      expect(r.category.code).toBe(c.expect.category);
      expect(r.category.forced).toBe(c.expect.forced);
      expect(r.total).toBe(c.expect.total);
      if (c.expect.bonusCapPercent !== undefined) expect(r.category.bonusCapPercent).toBe(c.expect.bonusCapPercent);
      for (const [code, after] of Object.entries(c.expect.modifierAfter ?? {})) {
        expect(r.modifiers.find((m) => m.code === code)?.after, code).toBe(after);
      }
      expect(r.completeness).toBe("complete");
    });
  }

  it("656 golden 1: mezon ballari va \"Hisob:\" izohi (§7.9)", () => {
    const c = (cases as unknown as Case[])[0];
    const r = toKpiResultDto(computeKpi(c.input, MODELS.vm656, DEFAULT_KPI_POLICY));
    const pts = Object.fromEntries(r.criteria.map((x) => [x.code, x.points]));
    expect(pts).toEqual({ "1.1": 12, "1.2": 5.83, "1.3": 4.95, "2.1": 7, "2.2": 5, "2.3": 5.6, "3.1": 6, "3.2": 5, "3.3": 5, "4.1": 7, "4.2": 4, "5.1": 6.34, "5.2": 6 });
    expect(r.blocks.map((b) => b.points)).toEqual([22.78, 17.6, 16, 11, 12.34]);
    expect(r.criteria[0].explanation).toBe("Hisob: Qamrov 84.1% — 111/132 talabaga tashrif; 80%+ maksimal ball → 12/12");
    expect(r.criteria.find((x) => x.code === "2.1")?.explanation).toBe("Hisob: 91% — [90; 95) oralig'i → 7/9");
    expect(r.thresholds.every((t) => t.passed)).toBe(true);
  });
});
