/**
 * B3 · Nashr validatsiyasi (§7.3): Σ blockMax = totalMax (A: 100); Σ criterionMax(blok) = blockMax; kodlar unikal;
 * oraliqlar to'liq va kesishmaydi; `competitive` faqat B; `cap ≤ max`; toifalar 0 dan boshlanadi. Bo'sh ro'yxat — model to'g'ri.
 */
import { toCenti } from "./math";
import type { KpiModelVersionDef, ModelValidationIssue, RangeDef, ValidateModelFn } from "./types";

const twoDecimals = (n: number) => Number.isFinite(n) && Math.abs(Math.round(n * 100) - n * 100) < 1e-6;

/** Oraliqlar: `from` bo'yicha tartiblanganda har keyingi oldingisining `to` sidan aynan boshlanadi (bitta chegara bitta oraliqqa). */
export function checkRanges(ranges: readonly RangeDef[], path: string): ModelValidationIssue[] {
  const issues: ModelValidationIssue[] = [];
  if (!ranges.length) return [{ path, code: "ranges_empty", message: "Oraliqlar bo'sh" }];
  const sorted = [...ranges].sort((a, b) => (a.from ?? -Infinity) - (b.from ?? -Infinity));
  sorted.forEach((r, i) => {
    const p = `${path}[${i}]`;
    if (r.from !== null && r.to !== null && (r.to < r.from || (r.to === r.from && !(r.fromIncl && r.toIncl)))) {
      issues.push({ path: p, code: "range_inverted", message: "Oraliq chegaralari teskari yoki bo'sh" });
    }
    if (!("points" in r) && (r.from === null || r.to === null)) {
      issues.push({ path: p, code: "range_linear_unbounded", message: "Chiziqli oraliq chegaralangan bo'lishi kerak" });
    }
    if (i === 0) return;
    const prev = sorted[i - 1];
    if (prev.to === null || r.from === null) {
      issues.push({ path: p, code: "range_overlap", message: "Cheksiz oraliq boshqasi bilan kesishadi" });
      return;
    }
    if (prev.to > r.from || (prev.to === r.from && prev.toIncl && r.fromIncl)) {
      issues.push({ path: p, code: "range_overlap", message: `Oraliqlar kesishadi (${prev.to})` });
    } else if (prev.to < r.from || (!prev.toIncl && !r.fromIncl)) {
      issues.push({ path: p, code: "range_gap", message: `Oraliqlar orasida bo'shliq (${prev.to}…${r.from})` });
    }
  });
  return issues;
}

export const validateModel: ValidateModelFn = (model: KpiModelVersionDef) => {
  const issues: ModelValidationIssue[] = [];
  const push = (path: string, code: string, message: string) => issues.push({ path, code, message });

  if (!model.blocks.length) push("blocks", "blocks_empty", "Model bloklari yo'q");
  const blockSum = model.blocks.reduce((s, b) => s + toCenti(b.max), 0);
  const strict = model.part === "A" || model.bScoring === "sum";
  if (strict && blockSum !== toCenti(model.totalMax)) {
    push("blocks", "block_sum", `Bloklar yig'indisi ${blockSum / 100}, kerak ${model.totalMax}`);
  }

  const blockCodes = new Set<string>();
  const critCodes = new Set<string>();
  model.blocks.forEach((b, bi) => {
    const bp = `blocks[${bi}]`;
    if (blockCodes.has(b.code)) push(`${bp}.code`, "duplicate_code", `Blok kodi takrorlangan: ${b.code}`);
    blockCodes.add(b.code);
    if (!(b.max > 0) || !twoDecimals(b.max)) push(`${bp}.max`, "bad_max", "Blok maksimumi musbat, ≤ 2 xona");
    const cSum = b.criteria.reduce((s, c) => s + toCenti(c.max), 0);
    if (strict && cSum !== toCenti(b.max)) {
      push(`${bp}.criteria`, "criteria_sum", `Blok ${b.code}: mezonlar yig'indisi ${cSum / 100}, kerak ${b.max}`);
    }
    b.criteria.forEach((c, ci) => {
      const cp = `${bp}.criteria[${ci}]`;
      if (critCodes.has(c.code)) push(`${cp}.code`, "duplicate_code", `Mezon kodi takrorlangan: ${c.code}`);
      critCodes.add(c.code);
      if (!(c.max > 0) || !twoDecimals(c.max)) push(`${cp}.max`, "bad_max", "Mezon maksimumi musbat, ≤ 2 xona");
      if (model.part === "B" && c.weight !== undefined && !(c.weight > 0)) push(`${cp}.weight`, "bad_weight", "Og'irlik musbat bo'lishi kerak");
      switch (c.kind) {
        case "auto_metric":
          if (!c.config.metric) push(`${cp}.config.metric`, "required", "Metrika kaliti majburiy");
          if (c.config.transform === "linear_to_threshold" && !(Number(c.config.threshold) > 0)) {
            push(`${cp}.config.threshold`, "required", "Chegara (threshold) musbat bo'lishi kerak");
          }
          if (c.config.transform === "ranges") issues.push(...checkRanges(c.config.ranges ?? [], `${cp}.config.ranges`));
          break;
        case "range":
          issues.push(...checkRanges(c.config.ranges, `${cp}.config.ranges`));
          for (const r of c.config.ranges) {
            const top = "points" in r ? r.points : Math.max(r.linearFrom, r.linearTo);
            if (top > c.max) push(`${cp}.config.ranges`, "range_points_over_max", "Oraliq bali mezon maksimumidan katta");
          }
          break;
        case "manual_scale":
          for (const l of c.config.levels ?? []) {
            if (l.score < 0 || l.score > c.max) push(`${cp}.config.levels`, "level_out_of_range", "Daraja bali [0, max] dan tashqarida");
          }
          break;
        case "quantity_capped":
          if (!(c.config.perUnit > 0)) push(`${cp}.config.perUnit`, "required", "Birlik bali musbat bo'lishi kerak");
          if (c.config.cap > c.max) push(`${cp}.config.cap`, "cap_over_max", "Chegara (cap) mezon maksimumidan katta");
          break;
        case "survey":
          if (c.config.minShare < 0 || c.config.minShare > 1) push(`${cp}.config.minShare`, "bad_share", "Ulush 0..1");
          break;
        case "competitive":
          if (model.part !== "B") push(`${cp}.kind`, "competitive_in_a", "competitive faqat B-blokda (§7.2)");
          break;
        case "boolean":
          break;
      }
    });
  });

  if (model.part === "A") {
    if (!model.scales.length) push("scales", "scales_empty", "Toifalar yo'q");
    else if (!model.scales.some((s) => s.minScore === 0)) push("scales", "scale_no_zero", "Eng past toifa 0 dan boshlanishi kerak");
    const sc = new Set<string>();
    model.scales.forEach((s, i) => {
      if (sc.has(s.code)) push(`scales[${i}].code`, "duplicate_code", `Toifa kodi takrorlangan: ${s.code}`);
      sc.add(s.code);
      if (s.minScore < 0 || s.minScore > model.totalMax) push(`scales[${i}].minScore`, "bad_min", "Toifa chegarasi [0, totalMax]");
    });
  }
  const mo = new Set<number>();
  model.modifiers.forEach((m, i) => {
    if (mo.has(m.orderNo)) push(`modifiers[${i}].orderNo`, "duplicate_order", "Modifikator tartib raqami takrorlangan");
    mo.add(m.orderNo);
    if (m.kind === "mul" && !(m.value > 0)) push(`modifiers[${i}].value`, "bad_value", "Koeffitsient musbat bo'lishi kerak");
  });
  return issues;
};
