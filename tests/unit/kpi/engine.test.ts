/** KPI dvigateli: mezon turlari, siyosatlar, validatsiya, hash, property testlar (§7). */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import m656 from "@/server/kpi/engine/__fixtures__/model-vm656.json";
import mB from "@/server/kpi/engine/__fixtures__/model-internal-b.json";
import cases from "@/server/kpi/engine/__fixtures__/golden-cases.json";
import {
  canonicalJson,
  checkRanges,
  competitiveRanks,
  computeKpi,
  computeKpiBatch,
  computeModelHash,
  DEFAULT_KPI_POLICY,
  evaluateCriterion,
  roundHalfUp,
  sha256Hex,
  validateModel,
  type CriterionDef,
  type KpiInput,
  type KpiModelVersionDef,
  type KpiPolicy,
  type RangeDef,
} from "@/server/kpi/engine";

const M656 = m656 as unknown as KpiModelVersionDef;
const MB = mB as unknown as KpiModelVersionDef;
const BASE = (cases as unknown as Array<{ input: KpiInput }>)[0].input;
const P = DEFAULT_KPI_POLICY as KpiPolicy;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

const emptyInput = (over: Partial<KpiInput> = {}): KpiInput => ({
  tutorId: "t",
  periodId: "p",
  studentCount: 130,
  metrics: {},
  manual: {},
  evidence: {},
  survey: {},
  flags: { falseData: false, seriousOffense: false, studentWinners: 0 },
  ...over,
});

const evalC = (c: CriterionDef, input: KpiInput, policy: KpiPolicy = P) =>
  evaluateCriterion(c, { input, policy, blockCode: "X", part: "A" });

describe("arifmetika", () => {
  it("ROUND_HALF_UP va suzuvchi nuqta", () => {
    expect(roundHalfUp(0.5)).toBe(1);
    expect(roundHalfUp(2.4999999)).toBe(2);
    expect(roundHalfUp(8700 * 1.1)).toBe(9570);
    expect(roundHalfUp(7972 * 0.95)).toBe(7573);
    expect(roundHalfUp(-2.5)).toBe(-3);
    expect(roundHalfUp(Number.NaN)).toBe(0);
  });
});

describe("hash (sof SHA-256 = node:crypto)", () => {
  it.each(["", "abc", "o'zbekcha ✓ матн", "x".repeat(1000)])("%#", (s) => {
    expect(sha256Hex(s)).toBe(createHash("sha256").update(s, "utf8").digest("hex"));
  });
  it("kanonik JSON kalit tartibiga bog'liq emas", () => {
    expect(canonicalJson({ b: 1, a: { d: [1, undefined], c: -0 }, u: undefined })).toBe('{"a":{"c":0,"d":[1,null]},"b":1}');
    expect(canonicalJson({ x: Number.NaN, y: true, z: null })).toBe('{"x":null,"y":true,"z":null}');
  });
  it("natija deterministik; model hash status/id'ga bog'liq emas", () => {
    const a = computeKpi(BASE, M656, P);
    const b = computeKpi(clone(BASE), M656, P);
    expect(a).toEqual(b);
    expect(a.inputHash).toMatch(/^[0-9a-f]{64}$/);
    expect(computeModelHash({ ...M656, status: "draft", id: "x" })).toBe(computeModelHash(M656));
    expect(computeKpi({ ...BASE, studentCount: 131 }, M656, P).inputHash).not.toBe(a.inputHash);
  });
});

describe("mezon turlari (§7.2)", () => {
  const crit = (code: string) => M656.blocks.flatMap((b) => b.criteria).find((c) => c.code === code)!;

  it("auto_metric: chiziqli, chegaradan yuqori → max, manfiy → 0, yo'q → missing", () => {
    expect(evalC(crit("1.1"), emptyInput({ metrics: { "visits.coverage_pct": 40 } })).points).toBe(600);
    expect(evalC(crit("1.1"), emptyInput({ metrics: { "visits.coverage_pct": 200 } })).points).toBe(1200);
    expect(evalC(crit("1.1"), emptyInput({ metrics: { "visits.coverage_pct": -5 } })).points).toBe(0);
    const m = evalC(crit("1.1"), emptyInput());
    expect(m).toMatchObject({ points: 0, status: "missing", source: "none" });
    expect(m.explanation).toContain("ma'lumot yo'q");
  });

  it("range: chegaralar (≥ semantika) va dalil qiymati", () => {
    const c = crit("2.1");
    const at = (v: number) => evalC(c, emptyInput({ metrics: { "attendance.pct": v } })).points;
    expect([at(79.99), at(80), at(89.99), at(90), at(95), at(100)]).toEqual([200, 500, 500, 700, 900, 900]);
    const noMetric = { ...c, config: { ...(c.config as object), metric: undefined } } as CriterionDef;
    expect(evalC(noMetric, emptyInput({ evidence: { "2.1": { approved: true, value: 92 } } }))).toMatchObject({ points: 700, source: "approved" });
  });

  it("range: chiziqli oraliq", () => {
    const c: CriterionDef = {
      code: "L", name: { uz: "L" }, kind: "range", max: 10, evidenceRequired: false, frequency: "quarter", visibleToTutor: true, sortOrder: 1,
      config: { metric: "m", ranges: [{ from: 0, to: 100, fromIncl: true, toIncl: true, linearFrom: 0, linearTo: 10 }] },
    };
    expect(evalC(c, emptyInput({ metrics: { m: 55 } })).points).toBe(550);
    expect(evalC(c, emptyInput({ metrics: { m: 150 } })).points).toBe(0); // oraliqdan tashqari
  });

  it("manual_scale: [0,max] ga qisiladi; override ustun", () => {
    expect(evalC(crit("3.1"), emptyInput({ manual: { "3.1": { score: 99, reviewerId: "r" } } })).points).toBe(800);
    expect(evalC(crit("3.1"), emptyInput({ manual: { "3.1": { score: -1, reviewerId: "r" } } })).points).toBe(0);
    const o = evalC(crit("1.1"), emptyInput({ metrics: { "visits.coverage_pct": 10 }, overrides: { "1.1": { score: 11, reviewerId: "c" } } }));
    expect(o).toMatchObject({ points: 1100, source: "override" });
  });

  it("boolean va quantity_capped", () => {
    expect(evalC(crit("3.3"), emptyInput({ evidence: { "3.3": { approved: false } } })).points).toBe(0);
    expect(evalC(crit("3.3"), emptyInput({ evidence: { "3.3": { approved: true } } })).points).toBe(500);
    expect(evalC(crit("4.2"), emptyInput({ evidence: { "4.2": { approved: true, quantity: 10 } } })).points).toBe(600);
    expect(evalC(crit("4.2"), emptyInput({ evidence: { "4.2": { approved: false, quantity: 10 } } })).points).toBe(0);
    expect(evalC(crit("4.2"), emptyInput()).status).toBe("missing");
  });

  it("survey: min respondent / ulush yetmasa → missing", () => {
    const c = crit("1.3");
    expect(evalC(c, emptyInput({ survey: { "1.3": { respondents: 4, eligible: 10, mean: 5 } } })).status).toBe("missing");
    expect(evalC(c, emptyInput({ survey: { "1.3": { respondents: 29, eligible: 100, mean: 5 } } })).status).toBe("missing");
    expect(evalC(c, emptyInput({ survey: { "1.3": { respondents: 30, eligible: 100, mean: 1 } } })).points).toBe(0);
    expect(evalC(c, emptyInput({ survey: { "1.3": { respondents: 30, eligible: 100, mean: 5 } } })).points).toBe(600);
  });
});

describe("siyosatlar va toifa", () => {
  it("missing=pending → natija provisional, toifa yo'q", () => {
    const r = computeKpi({ ...BASE, manual: {} }, M656, { ...P, missing: "pending" });
    expect(r.completeness).toBe("pending");
    expect(r.category.code).toBeNull();
    expect(r.criteria.find((c) => c.code === "3.1")?.points).toBeNull();
  });
  it("hech qanday ma'lumot yo'q → not_evaluated (Q-06) yoki unsatisfactory", () => {
    const none = computeKpi(emptyInput(), { ...M656, thresholds: [] }, P);
    expect(none.A).toBe(0);
    expect(none.category.code).toBe("not_evaluated");
    expect(computeKpi(emptyInput(), { ...M656, thresholds: [] }, { ...P, zero: "unsatisfactory" }).category.code).toBe("unsatisfactory");
  });
  it("tashrif qamrovi ≤ 10% → majburan qoniqarsiz, ball o'zgarmaydi", () => {
    const r = computeKpi({ ...BASE, metrics: { ...BASE.metrics, "visits.coverage_pct": 10 } }, M656, P);
    expect(r.category).toMatchObject({ code: "unsatisfactory", forced: true });
    expect(r.thresholds.find((t) => t.code === "min_visit_coverage")).toMatchObject({ passed: false, actual: 10 });
    expect(r.rawA).toBe(7972 - 1200 + 150);
    expect(r.A).toBe(r.rawA);
  });
  it("cap: allow_over va clamp_custom; model cap'siz bo'lsa siyosat chegarasi", () => {
    const big = { ...BASE, metrics: { ...BASE.metrics }, flags: { ...BASE.flags } };
    const noCap = { ...M656, modifiers: [{ code: "bonus", kind: "add" as const, value: 30, condition: { type: "always" as const }, orderNo: 1, requiresEvidence: false }] };
    expect(computeKpi(big, noCap, P)).toMatchObject({ A: 10000, overflow: 7972 + 3000 - 10000 });
    expect(computeKpi(big, noCap, { ...P, cap: { mode: "allow_over" } }).A).toBe(10972);
    expect(computeKpi(big, noCap, { ...P, cap: { mode: "clamp_custom", limit: 105 } }).A).toBe(10500);
  });
  it("student_winner perUnit/maxTimes; A ≥ 0", () => {
    const m = { ...M656, modifiers: [
      { code: "w", kind: "add" as const, value: 5, condition: { type: "flag_count_at_least" as const, flag: "studentWinners" as const, value: 1, perUnit: true, maxTimes: 2 }, orderNo: 1, requiresEvidence: true },
      { code: "neg", kind: "add" as const, value: -500, condition: { type: "always" as const }, orderNo: 2, requiresEvidence: false },
    ] };
    const r = computeKpi({ ...BASE, flags: { ...BASE.flags, studentWinners: 5 } }, m, { ...P, cap: { mode: "allow_over" } });
    expect(r.modifiers[0].after).toBe(7972 + 1000);
    expect(r.A).toBe(0);
  });
  it("B yo'q → total = A; wA+wB ≠ 1 ogohlantirish", () => {
    expect(computeKpi(BASE, M656, P).total).toBe(7972);
    expect(computeKpi(BASE, M656, { ...P, weights: { wA: 0.5, wB: 0.3 } }, { bModel: MB }).warnings).toContain("wA + wB ≠ 1");
  });
  it("B renormalize: yo'q mezon hisobdan chiqadi", () => {
    const input = { ...BASE, metrics: { ...BASE.metrics, "visits.dorm_rent_pct": 60 } };
    const r = computeKpi(input, M656, { ...P, missing: "renormalize", weights: { wA: 0.5, wB: 0.5 } }, { bModel: MB });
    expect(r.B).toBe(6000);
    expect(r.warnings.join()).toContain("renormalize");
  });
});

describe("competitive (B, computeKpiBatch)", () => {
  const bComp: KpiModelVersionDef = {
    ...MB,
    blocks: [{ ...MB.blocks[0], criteria: [
      { code: "C", name: { uz: "Raqobat" }, kind: "competitive", max: 10, weight: 1, evidenceRequired: false, frequency: "quarter", visibleToTutor: true, sortOrder: 1, config: { metric: "x", higherIsBetter: true } },
    ] }],
  };
  it("o'rinlar: teng qiymat teng o'rin; p = max·(1 − (rank−1)/(N−1))", () => {
    expect([...competitiveRanks([{ id: "a", value: 5 }, { id: "b", value: 9 }, { id: "c", value: 5 }, { id: "d", value: null }], true)]).toEqual([
      ["a", { rank: 2, n: 3 }], ["b", { rank: 1, n: 3 }], ["c", { rank: 2, n: 3 }],
    ]);
    const inputs = [10, 20, 30].map((v, i) => ({ ...BASE, tutorId: `t${i}`, metrics: { ...BASE.metrics, x: v } }));
    const rs = computeKpiBatch(inputs, M656, { ...P, weights: { wA: 0, wB: 1 } }, { bModel: bComp });
    expect(rs.map((r) => r.B)).toEqual([0, 5000, 10000]);
    expect(computeKpi(inputs[0], M656, { ...P, missing: "renormalize", weights: { wA: 0, wB: 1 } }, { bModel: bComp }).B).toBe(0);
  });
});

describe("validateModel (§7.3)", () => {
  it("yig'indilar, takror kodlar, competitive A da, cap > max", () => {
    const bad = clone(M656);
    bad.blocks[0].max = 30;
    bad.blocks[1].criteria[0].code = "1.1";
    bad.blocks[3].criteria[1] = { ...bad.blocks[3].criteria[1], config: { perUnit: 2, cap: 9, unit: { uz: "ta" } } } as CriterionDef;
    bad.blocks[4].criteria[0] = { ...bad.blocks[4].criteria[0], kind: "competitive", config: { metric: "x", higherIsBetter: true } } as CriterionDef;
    bad.scales = bad.scales.filter((s) => s.minScore > 0);
    const codes = validateModel(bad).map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(["block_sum", "criteria_sum", "duplicate_code", "cap_over_max", "competitive_in_a", "scale_no_zero"]));
  });
  it("oraliqlar: kesishish, bo'shliq, teskari", () => {
    const r = (from: number | null, to: number | null, fi = true, ti = false): RangeDef => ({ from, to, fromIncl: fi, toIncl: ti, points: 1 });
    expect(checkRanges([r(null, 10), r(10, null)], "x")).toEqual([]);
    expect(checkRanges([r(0, 10, true, true), r(10, 20)], "x").map((i) => i.code)).toEqual(["range_overlap"]);
    expect(checkRanges([r(0, 10), r(12, 20)], "x").map((i) => i.code)).toEqual(["range_gap"]);
    expect(checkRanges([r(10, 5)], "x").map((i) => i.code)).toEqual(["range_inverted"]);
    expect(checkRanges([], "x").map((i) => i.code)).toEqual(["ranges_empty"]);
  });
});

describe("property: ball ∈ [0, max], monotonlik", () => {
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  it("tasodifiy kirishlar (deterministik generator)", () => {
    const keys = Object.keys(BASE.metrics);
    for (let i = 0; i < 300; i++) {
      const metrics = Object.fromEntries(keys.map((k) => [k, rnd() < 0.1 ? null : Math.round(rnd() * 12000) / 100]));
      const input = { ...BASE, metrics, studentCount: Math.floor(rnd() * 200) };
      const r = computeKpi(input, M656, P);
      for (const c of r.criteria) {
        expect(c.points).not.toBeNull();
        expect(c.points!).toBeGreaterThanOrEqual(0);
        expect(c.points!).toBeLessThanOrEqual(c.max);
      }
      expect(r.A).toBeGreaterThanOrEqual(0);
      expect(r.A).toBeLessThanOrEqual(10000);
    }
  });
  it("metrika oshsa ball kamaymaydi", () => {
    for (const key of ["visits.coverage_pct", "attendance.pct", "system.activity_pct"]) {
      let prev = -1;
      for (let v = 0; v <= 120; v += 0.5) {
        const a = computeKpi({ ...BASE, metrics: { ...BASE.metrics, [key]: v } }, M656, P).rawA;
        expect(a).toBeGreaterThanOrEqual(prev);
        prev = a;
      }
    }
  });
});

describe("sof dvigatel (§3.1): faqat ./* va zod import qilinadi", () => {
  it("import ro'yxati", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const dir = join(process.cwd(), "src/server/kpi/engine");
    const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".ts"));
    for (const f of files) {
      const src = readFileSync(join(dir, f), "utf8");
      for (const m of src.matchAll(/^(?:import|export)[^;]*?from\s+["']([^"']+)["']/gm)) {
        expect(m[1].startsWith(".") || m[1] === "zod", `${f}: ${m[1]}`).toBe(true);
      }
      expect(src, f).not.toMatch(/Date\.now\(|Math\.random\(|process\.env/);
    }
  });
});
