/**
 * B3 · `computeKpi` / `computeKpiBatch` (§7.3–7.8). Sof: IO, joriy vaqt va tasodif ishlatilmaydi.
 *
 *   p_i = round2(f_kind) ∈ [0, max_i];  block = min(Σ p_i, blockMax);  rawA = Σ block
 *   modifikatorlar (orderNo tartibida, A ga): 501 over_norm → student_winner → cap → false_data; 656 load_coef → cap
 *   A = max(A, 0); toifa faqat A bo'yicha; B = round2(100·Σ(w·s)/Σw); total = round2(A·wA + B·wB)
 */
import { competitiveRanks, evaluateCriterion, type EvalContext } from "./criteria";
import { hashOf } from "./hash";
import { compare, fmtCenti, fmtNum, roundHalfUp, toCenti } from "./math";
import type {
  BlockResult,
  CategoryResult,
  Centi,
  ComputeKpiBatchFn,
  ComputeKpiFn,
  ComputeKpiOptions,
  CriterionResult,
  KpiInput,
  KpiModelVersionDef,
  KpiPolicy,
  ModifierDef,
  ModifierResult,
  ScaleDef,
  ThresholdResult,
} from "./types";
import { ENGINE_VERSION } from "./version";

type Ranks = Record<string, { rank: number; n: number } | undefined>;

/** Model hash: mazmun (id/status/modelHash'siz) — nashrdan keyin o'zgarmaydi. */
export function computeModelHash(model: KpiModelVersionDef): string {
  const { id: _id, status: _s, modelHash: _h, ...content } = model;
  void _id;
  void _s;
  void _h;
  return hashOf(content);
}

export function computeInputHash(input: KpiInput): string {
  return hashOf(input);
}

function evalBlocks(model: KpiModelVersionDef, input: KpiInput, policy: KpiPolicy, part: "A" | "B", ranks?: Ranks) {
  const criteria: CriterionResult[] = [];
  const blocks: BlockResult[] = [];
  const sortedBlocks = [...model.blocks].sort((a, b) => a.sortOrder - b.sortOrder);
  for (const b of sortedBlocks) {
    const ctx: EvalContext = { input, policy, blockCode: b.code, part, ranks };
    const crs = [...b.criteria].sort((x, y) => x.sortOrder - y.sortOrder).map((c) => evaluateCriterion(c, ctx));
    criteria.push(...crs);
    const max = toCenti(b.max);
    const sum = crs.reduce((s, c) => s + (c.points ?? 0), 0);
    blocks.push({ code: b.code, name: b.name, max, points: Math.min(sum, max), evaluatorRole: b.evaluatorRole });
  }
  return { criteria, blocks };
}

function capLimit(policy: KpiPolicy): number | null {
  return policy.cap.mode === "allow_over" ? null : toCenti(policy.cap.limit);
}

function applyModifier(m: ModifierDef, before: Centi, input: KpiInput, model: KpiModelVersionDef, policy: KpiPolicy): ModifierResult & { cut: Centi } {
  const base = { code: m.code, kind: m.kind, value: m.value, before };
  const cond = m.condition;
  let applied = false;
  let times = 1;
  let why = "";
  switch (cond.type) {
    case "always":
      applied = true;
      break;
    case "student_count_below":
      applied = input.studentCount < cond.value;
      why = `${input.studentCount} talaba (me'yor ${model.loadNorm.min}–${model.loadNorm.max})`;
      break;
    case "student_count_above":
      applied = input.studentCount > cond.value;
      why = `${input.studentCount} talaba (me'yor ${model.loadNorm.min}–${model.loadNorm.max})`;
      if (applied && m.code === "over_norm" && input.flags.overNormConfirmed === false) {
        applied = false;
        why += ", komissiya qarori yo'q";
      }
      break;
    case "flag":
      applied = input.flags[cond.flag] === true;
      why = applied ? "tasdiqlangan belgi bor" : "tasdiqlangan belgi yo'q";
      break;
    case "flag_count_at_least": {
      const n = input.flags.studentWinners ?? 0;
      applied = n >= cond.value;
      times = applied && cond.perUnit ? Math.min(n, cond.maxTimes ?? n) : 1;
      why = `g'olib talabalar: ${n}`;
      break;
    }
  }

  if (m.kind === "cap") {
    const limit = capLimit(policy);
    if (limit === null) return { ...base, value: 0, applied: false, after: before, cut: 0, explanation: "Chegara yo'q (allow_over)" };
    const after = Math.min(before, limit);
    const cut = before - after;
    return {
      ...base,
      value: limit / 100,
      applied: cut > 0,
      after,
      cut,
      explanation: cut > 0 ? `Chegara ${fmtCenti(limit)}: +${fmtCenti(cut)} chegaradan ortiq` : `Chegara ${fmtCenti(limit)} — oshmagan`,
    };
  }
  if (!applied) {
    return { ...base, applied: false, after: before, cut: 0, explanation: `${m.code} qo'llanmadi${why ? `: ${why}` : ""}` };
  }
  if (m.kind === "mul") {
    const after = roundHalfUp(before * m.value);
    return { ...base, applied: true, after, cut: 0, explanation: `×${fmtNum(m.value, 4)}${why ? ` (${why})` : ""}: ${fmtCenti(before)} → ${fmtCenti(after)}` };
  }
  const add = toCenti(m.value) * times;
  const after = before + add;
  return { ...base, applied: true, after, cut: 0, explanation: `+${fmtCenti(add)}${why ? ` (${why})` : ""}: ${fmtCenti(before)} → ${fmtCenti(after)}` };
}

function evalThresholds(model: KpiModelVersionDef, input: KpiInput): ThresholdResult[] {
  return model.thresholds.map((t) => {
    let actual: number | boolean | null;
    if (t.source.type === "metric") {
      const v = input.metrics[t.source.key];
      actual = v === undefined || v === null || !Number.isFinite(v) ? null : v;
    } else {
      actual = t.source.key === "studentWinners" ? input.flags.studentWinners : input.flags[t.source.key];
    }
    let passed: boolean;
    if (actual === null) passed = false;
    else if (typeof t.value === "boolean" || typeof actual === "boolean") {
      const a = typeof actual === "boolean" ? actual : actual !== 0;
      const b = typeof t.value === "boolean" ? t.value : t.value !== 0;
      passed = t.op === "!=" ? a !== b : a === b;
    } else passed = compare(actual, t.op, t.value);

    const label = t.explain?.uz ?? t.code;
    const shown = actual === null ? "ma'lumot yo'q" : typeof actual === "boolean" ? (actual ? "ha" : "yo'q") : fmtNum(actual);
    return {
      code: t.code,
      passed,
      actual,
      explanation: passed ? `${label}: bajarilgan (${shown})` : `Chegaraviy talab buzildi: ${label} (${shown})`,
    };
  });
}

function lowestScale(scales: readonly ScaleDef[]): ScaleDef | null {
  return [...scales].sort((a, b) => a.minScore - b.minScore)[0] ?? null;
}

function categorize(A: Centi, model: KpiModelVersionDef, policy: KpiPolicy, thresholds: ThresholdResult[], pending: boolean, noData: boolean): CategoryResult {
  if (pending) return { code: null, label: null, bonusCapPercent: null, forced: false };
  const low = lowestScale(model.scales);
  if (thresholds.some((t) => !t.passed) && low) {
    return { code: low.code, label: low.name, bonusCapPercent: low.bonusCapPct, forced: true };
  }
  if (A <= 0 || noData) {
    if (policy.zero === "not_evaluated" || !low) {
      return { code: "not_evaluated", label: { uz: "Baholanmagan", ru: "Не оценён" }, bonusCapPercent: null, forced: false };
    }
    return { code: low.code, label: low.name, bonusCapPercent: low.bonusCapPct, forced: false };
  }
  const hit = [...model.scales].sort((a, b) => b.minScore - a.minScore).find((s) => A >= toCenti(s.minScore)) ?? low;
  return hit
    ? { code: hit.code, label: hit.name, bonusCapPercent: hit.bonusCapPct, forced: false }
    : { code: null, label: null, bonusCapPercent: null, forced: false };
}

/** B-blok (§7.8): B = round2(100·Σ(w·p/max)/Σw). `renormalize`da yo'q mezonlar hisobdan chiqadi. */
function computeB(bModel: KpiModelVersionDef, input: KpiInput, policy: KpiPolicy, ranks?: Ranks) {
  const { criteria, blocks } = evalBlocks(bModel, input, policy, "B", ranks);
  if (bModel.bScoring === "sum") {
    // D-123: ish beruvchi mezonlari — alohida 100 ballik shkala: B = min(Σ blok, totalMax).
    const pending = policy.missing === "pending" && criteria.some((c) => c.points === null);
    const sum = blocks.reduce((s, b) => s + b.points, 0);
    return { B: Math.min(sum, toCenti(bModel.totalMax || 100)), criteria, blocks, pending };
  }
  const weightOf = new Map(bModel.blocks.flatMap((b) => b.criteria.map((c) => [c.code, c.weight ?? 1] as const)));
  let num = 0;
  let den = 0;
  let pending = false;
  for (const c of criteria) {
    if (c.points === null) {
      if (policy.missing === "pending") pending = true;
      continue; // renormalize: chiqariladi
    }
    const w = weightOf.get(c.code) ?? 1;
    if (c.max <= 0 || w <= 0) continue;
    num += (w * c.points) / c.max;
    den += w;
  }
  const B = den > 0 ? roundHalfUp((10000 * num) / den) : 0;
  return { B, criteria, blocks, pending };
}

function computeOne(input: KpiInput, model: KpiModelVersionDef, policy: KpiPolicy, opts: ComputeKpiOptions = {}, ranks?: Ranks, bRanks?: Ranks) {
  const warnings: string[] = [];
  if (model.part !== "A") warnings.push("A-model kutilgan edi");
  const { criteria, blocks } = evalBlocks(model, input, policy, "A", ranks);
  const pendingA = criteria.some((c) => c.status === "pending");
  const noData = criteria.length > 0 && criteria.every((c) => c.status !== "ok");
  if (policy.missing === "renormalize") warnings.push("renormalize faqat B-blokda — A uchun zero qo'llandi");
  for (const c of criteria) if (c.kind === "competitive") warnings.push(`competitive mezon ${c.code} A-blokda (faqat B)`);

  const rawA = blocks.reduce((s, b) => s + b.points, 0);
  let A = rawA;
  let overflow = 0;
  const modifiers: ModifierResult[] = [];
  const ordered = [...model.modifiers].sort((a, b) => a.orderNo - b.orderNo);
  for (const m of ordered) {
    const r = applyModifier(m, A, input, model, policy);
    overflow += r.cut;
    A = r.after;
    const { cut: _cut, ...rest } = r;
    void _cut;
    modifiers.push(rest);
  }
  // Model `cap` modifikatorisiz bo'lsa ham siyosat chegarasi (clamp) oxirida qo'llanadi
  const limit = capLimit(policy);
  if (limit !== null && A > limit && !ordered.some((m) => m.kind === "cap")) {
    overflow += A - limit;
    modifiers.push({ code: "cap", kind: "cap", value: limit / 100, applied: true, before: A, after: limit, explanation: `Chegara ${fmtCenti(limit)} (siyosat)` });
    A = limit;
  }
  A = Math.max(A, 0);

  const thresholds = evalThresholds(model, input);

  let B: Centi | null = null;
  let pendingB = false;
  let bCriteria: CriterionResult[] | undefined;
  let bBlocks: BlockResult[] | undefined;
  const bModel = opts.bModel ?? null;
  if (bModel) {
    const b = computeB(bModel, input, policy, bRanks);
    B = b.B;
    pendingB = b.pending;
    bCriteria = b.criteria;
    bBlocks = b.blocks;
  }
  const pending = pendingA || pendingB;
  const category = categorize(A, model, policy, thresholds, pending, noData);

  const weights = { wA: policy.weights.wA, wB: policy.weights.wB };
  if (Math.abs(weights.wA + weights.wB - 1) > 1e-9) warnings.push("wA + wB ≠ 1");
  const total = B === null ? A : roundHalfUp(A * weights.wA + B * weights.wB);

  return {
    engineVersion: ENGINE_VERSION,
    modelVersionId: model.id,
    modelCode: model.modelCode,
    inputHash: computeInputHash(input),
    modelHash: model.modelHash ?? computeModelHash(model),
    completeness: pending ? ("pending" as const) : ("complete" as const),
    criteria,
    blocks,
    rawA,
    modifiers,
    A,
    overflow,
    thresholds,
    category,
    B,
    bModelVersionId: bModel?.id ?? null,
    ...(bCriteria ? { bCriteria, bBlocks } : {}),
    weights,
    total,
    warnings,
  };
}

export const computeKpi: ComputeKpiFn = (input, model, policy, opts) => computeOne(input, model, policy, opts);

function ranksFor(model: KpiModelVersionDef | null | undefined, inputs: readonly KpiInput[]): Map<string, Ranks> {
  const out = new Map<string, Ranks>(inputs.map((i) => [i.tutorId, {}]));
  if (!model) return out;
  for (const b of model.blocks) {
    for (const c of b.criteria) {
      if (c.kind !== "competitive") continue;
      const values = inputs.map((i) => {
        const raw = i.bBlock?.[c.code] ?? i.metrics[c.config.metric] ?? null;
        return { id: i.tutorId, value: raw };
      });
      const r = competitiveRanks(values, c.config.higherIsBetter);
      for (const i of inputs) out.get(i.tutorId)![c.code] = r.get(i.tutorId);
    }
  }
  return out;
}

/** Davr bo'yicha barcha tyutorlar (competitive o'rinlar uchun). Tartib kirish tartibi bilan bir xil. */
export const computeKpiBatch: ComputeKpiBatchFn = (inputs, model, policy, opts = {}) => {
  const aRanks = ranksFor(model, inputs);
  const bRanks = ranksFor(opts.bModel, inputs);
  return inputs.map((i) => computeOne(i, model, policy, opts, aRanks.get(i.tutorId), bRanks.get(i.tutorId)));
};
