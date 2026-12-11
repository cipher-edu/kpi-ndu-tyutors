/**
 * B3 · Bitta mezon bahosi (§7.2). Sof. Natija centi; `null` — pending.
 * Manba ustuvorligi: override (dispute, §8.1) → tur bo'yicha qiymat.
 */
import { clamp, compare, fmtCenti, fmtNum, fmtPct, roundHalfUp, toCenti } from "./math";
import type { Centi, CriterionDef, CriterionNorm, CriterionResult, KpiInput, KpiPolicy, RangeDef, ScoreSource } from "./types";

export type EvalContext = {
  input: KpiInput;
  policy: KpiPolicy;
  blockCode: string;
  /** B-blok: xom qiymat `input.bBlock[code]` ustun. */
  part: "A" | "B";
  /** `competitive` uchun (computeKpiBatch): mezon kodi → { rank, n }. */
  ranks?: Record<string, { rank: number; n: number } | undefined>;
};

type Raw = {
  points: number | null; // ball (yaxlitlanmagan); null — ma'lumot yo'q
  source: ScoreSource;
  rawValue: number | null;
  numerator?: number;
  denominator?: number;
  detail: string; // izohning o'rta qismi
  vars?: Record<string, string>;
  /** D-120: shablon o'rniga `Hisob: <detail>` (metrika izohi `note` berilgan — masalan norma belgilanmagan). */
  plain?: boolean;
};

const missing = (detail = "ma'lumot yo'q"): Raw => ({ points: null, source: "none", rawValue: null, detail });

/** D-123: norma qoidasi bo'yicha ball (yaxlitlanmagan, [0, max]). */
export function normPoints(norm: CriterionNorm, max: number, v: number): number {
  const val = Number.isFinite(v) ? Math.max(0, v) : 0;
  const t = norm.target ?? 0;
  switch (norm.rule) {
    case "proportional":
      return t > 0 ? max * clamp(val / t, 0, 1) : val > 0 ? max : 0;
    case "boolean":
      return val + 1e-9 >= t && (t > 0 || val > 0) ? max : 0;
    case "steps": {
      const hit = [...(norm.steps ?? [])].sort((a, b) => b.min - a.min).find((st) => val + 1e-9 >= st.min);
      return hit ? clamp(hit.points, 0, max) : 0;
    }
    case "per_unit":
      return clamp(val * (norm.perUnit ?? 0), 0, Math.min(norm.cap ?? max, max));
  }
}

export function fmtNormValue(norm: Pick<CriterionNorm, "unit" | "unitLabel">, v: number | null): string {
  if (v === null) return "—";
  return norm.unit === "pct" ? fmtPct(v) : `${fmtNum(v)}${norm.unitLabel ? ` ${norm.unitLabel}` : ""}`;
}

function normDetail(norm: CriterionNorm, v: number): string {
  const rule = norm.rule === "proportional" ? "proporsional" : norm.rule === "steps" ? "pog'onali" : norm.rule === "boolean" ? "ha/yo'q" : `${fmtNum(norm.perUnit ?? 0)} ball × birlik`;
  const need = norm.target !== null ? `kerak ${fmtNormValue(norm, norm.target)} · ` : "";
  return `Norma: ${need}bajarildi ${fmtNormValue(norm, v)} (${rule})`;
}

/** Qiymat tushgan oraliq (§7.2 `range`). */
export function findRange(ranges: readonly RangeDef[], v: number): RangeDef | null {
  for (const r of ranges) {
    const loOk = r.from === null || (r.fromIncl ? compare(v, ">=", r.from) : compare(v, ">", r.from));
    const hiOk = r.to === null || (r.toIncl ? compare(v, "<=", r.to) : compare(v, "<", r.to));
    if (loOk && hiOk) return r;
  }
  return null;
}

export function rangePoints(r: RangeDef, v: number): number {
  if ("points" in r) return r.points;
  if (r.from === null || r.to === null || r.to === r.from) return r.linearTo;
  const t = clamp((v - r.from) / (r.to - r.from), 0, 1);
  return r.linearFrom + t * (r.linearTo - r.linearFrom);
}

export function rangeLabel(r: RangeDef): string {
  const lo = r.from === null ? "−∞" : fmtNum(r.from);
  const hi = r.to === null ? "+∞" : fmtNum(r.to);
  return `${r.fromIncl && r.from !== null ? "[" : "("}${lo}; ${hi}${r.toIncl && r.to !== null ? "]" : ")"}`;
}

function metricValue(ctx: EvalContext, code: string, metric?: string): number | null {
  if (ctx.part === "B") {
    const b = ctx.input.bBlock?.[code];
    if (b !== undefined && b !== null && Number.isFinite(b)) return b;
  }
  if (!metric) return null;
  const v = ctx.input.metrics[metric];
  return v === undefined || v === null || !Number.isFinite(v) ? null : v;
}

function withRanges(ranges: readonly RangeDef[], v: number, unitPct: boolean): Raw {
  const r = findRange(ranges, v);
  const shown = unitPct ? fmtPct(v) : fmtNum(v);
  if (!r) return { points: 0, source: "auto", rawValue: v, detail: `${shown} — oraliqlarga tushmadi`, vars: { range: "—" } };
  return { points: rangePoints(r, v), source: "auto", rawValue: v, detail: `${shown} — ${rangeLabel(r)} oralig'i`, vars: { range: rangeLabel(r) } };
}

function evalRaw(c: CriterionDef, ctx: EvalContext): Raw {
  const { input } = ctx;
  const ov = input.overrides?.[c.code];
  if (ov && Number.isFinite(ov.score)) {
    return { points: ov.score, source: "override", rawValue: ov.score, detail: "qo'lda tuzatilgan (e'tiroz bo'yicha)" };
  }
  switch (c.kind) {
    case "auto_metric": {
      const v = metricValue(ctx, c.code, c.config.metric);
      const det = input.metricDetails?.[c.config.metric];
      if (v === null) return missing(det?.note ?? "ma'lumot yo'q");
      if (c.norm && !det?.note) {
        return { points: normPoints(c.norm, c.max, v), source: "auto", rawValue: v, numerator: det?.num, denominator: det?.den, detail: normDetail(c.norm, v), plain: true };
      }
      const pct = c.config.unit === "pct";
      if (c.config.transform === "ranges") {
        const r = withRanges(c.config.ranges ?? [], v, pct);
        return { ...r, numerator: det?.num, denominator: det?.den };
      }
      const th = c.config.threshold ?? 0;
      const ratio = th > 0 ? clamp(v / th, 0, 1) : v > 0 ? 1 : 0;
      const frac = det?.num !== undefined && det?.den !== undefined ? ` — ${fmtNum(det.num)}/${fmtNum(det.den)}` : "";
      const shown = pct ? fmtPct(v) : fmtNum(v);
      const thShown = pct ? fmtPct(th) : fmtNum(th);
      return {
        points: c.max * ratio,
        source: "auto",
        rawValue: v,
        numerator: det?.num,
        denominator: det?.den,
        detail: det?.note ?? `${shown}${frac}; ${thShown}+ maksimal ball`,
        vars: { threshold: thShown },
        ...(det?.note ? { plain: true } : {}),
      };
    }
    case "range": {
      let v = metricValue(ctx, c.code, c.config.metric);
      let source: ScoreSource = "auto";
      if (v === null) {
        const ev = input.evidence[c.code];
        if (ev?.approved && ev.value !== undefined && Number.isFinite(ev.value)) {
          v = ev.value;
          source = "approved";
        }
      }
      if (v === null) return missing();
      if (c.norm) return { points: normPoints(c.norm, c.max, v), source, rawValue: v, detail: normDetail(c.norm, v), plain: true };
      return { ...withRanges(c.config.ranges, v, c.config.unit === "pct"), source };
    }
    case "manual_scale": {
      const m = input.manual[c.code];
      if (!m || !Number.isFinite(m.score)) return missing("baho qo'yilmagan");
      return { points: m.score, source: "approved", rawValue: m.score, detail: "baholovchi bahosi" };
    }
    case "boolean": {
      const ev = input.evidence[c.code];
      if (!ev) return missing("dalil topshirilmagan");
      return {
        points: ev.approved ? c.max : 0,
        source: "approved",
        rawValue: ev.approved ? 1 : 0,
        detail: ev.approved ? "dalil tasdiqlangan" : "dalil tasdiqlanmagan",
      };
    }
    case "quantity_capped": {
      const ev = input.evidence[c.code];
      if (!ev) return missing("dalil topshirilmagan");
      const n = ev.approved ? Math.max(0, ev.quantity ?? 0) : 0;
      if (c.norm) return { points: normPoints(c.norm, c.max, n), source: "approved", rawValue: n, detail: normDetail(c.norm, n), plain: true };
      const p = Math.min(c.config.cap, n * c.config.perUnit);
      return {
        points: p,
        source: "approved",
        rawValue: n,
        detail: `${fmtNum(n)} ${c.config.unit.uz} × ${fmtNum(c.config.perUnit)} ball = ${fmtNum(n * c.config.perUnit)}; chegara ${fmtNum(c.config.cap)}`,
      };
    }
    case "survey": {
      const s = input.survey[c.code];
      if (!s || s.mean === null || !Number.isFinite(s.mean)) return missing("so'rovnoma natijasi yo'q");
      const share = s.eligible > 0 ? s.respondents / s.eligible : 0;
      const base = { rawValue: s.mean, numerator: s.respondents, denominator: s.eligible };
      if (s.respondents < c.config.minRespondents || share + 1e-9 < c.config.minShare) {
        return {
          ...base,
          points: null,
          source: "none",
          detail: `respondentlar yetarli emas: ${s.respondents}/${s.eligible} (${fmtPct(share * 100)}; kamida ${c.config.minRespondents} va ${fmtPct(c.config.minShare * 100)})`,
        };
      }
      const span = c.config.scaleMax - c.config.scaleMin;
      const ratio = span > 0 ? clamp((s.mean - c.config.scaleMin) / span, 0, 1) : 0;
      return {
        ...base,
        points: c.max * ratio,
        source: "auto",
        detail: `So'rovnoma: ${s.mean.toFixed(2)}/${c.config.scaleMax}, ${s.respondents}/${s.eligible} talaba (${fmtPct(share * 100)})`,
      };
    }
    case "competitive": {
      const r = ctx.ranks?.[c.code];
      if (!r) return missing("o'rin hisoblanmagan (faqat davr bo'yicha hisob)");
      const ratio = r.n <= 1 ? 1 : 1 - (r.rank - 1) / (r.n - 1);
      return { points: c.max * ratio, source: "auto", rawValue: r.rank, detail: `o'rin ${r.rank}/${r.n}` };
    }
  }
}

function render(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? vars[k] : m));
}

/** Mezon natijasi (centi). `policy.missing`: zero → 0 + "ma'lumot yo'q"; pending → null; renormalize (B) → null (blokdan chiqariladi). */
export function evaluateCriterion(c: CriterionDef, ctx: EvalContext): CriterionResult {
  const max: Centi = toCenti(c.max);
  const raw = evalRaw(c, ctx);
  let points: Centi | null;
  let status: CriterionResult["status"] = "ok";
  if (raw.points === null) {
    const mode = ctx.policy.missing === "renormalize" && ctx.part === "A" ? "zero" : ctx.policy.missing;
    status = mode === "zero" ? "missing" : "pending";
    points = mode === "zero" ? 0 : null;
  } else {
    points = clamp(toCenti(raw.points), 0, max);
  }

  const vars: Record<string, string> = {
    value: raw.rawValue === null ? "—" : fmtNum(raw.rawValue),
    num: raw.numerator === undefined ? "—" : fmtNum(raw.numerator),
    den: raw.denominator === undefined ? "—" : fmtNum(raw.denominator),
    pct:
      raw.numerator !== undefined && raw.denominator
        ? fmtPct((raw.numerator / raw.denominator) * 100)
        : raw.rawValue === null
          ? "—"
          : fmtPct(raw.rawValue),
    points: points === null ? "—" : fmtCenti(points),
    max: fmtCenti(max),
    threshold: "—",
    range: "—",
    ...(raw.vars ?? {}),
  };
  const locale = ctx.policy.locale ?? "uz";
  const tpl = c.explain ? (locale === "ru" ? (c.explain.ru ?? c.explain.uz) : c.explain.uz) : null;
  const tail = points === null ? "kutilmoqda" : `${fmtCenti(points)}/${fmtCenti(max)}`;
  const explanation =
    tpl && raw.points !== null && !raw.plain ? render(tpl, vars) : `Hisob: ${raw.detail} → ${tail}`;

  const norm = c.norm
    ? { target: c.norm.target, unit: c.norm.unit, ...(c.norm.unitLabel ? { unitLabel: c.norm.unitLabel } : {}), rule: c.norm.rule, actual: c.kind === "manual_scale" || c.kind === "boolean" || c.kind === "survey" || c.kind === "competitive" ? null : raw.rawValue }
    : undefined;
  return {
    code: c.code,
    blockCode: ctx.blockCode,
    kind: c.kind,
    name: c.name,
    max,
    points,
    status,
    source: raw.points === null ? "none" : raw.source,
    rawValue: raw.rawValue,
    ...(norm ? { norm } : {}),
    ...(raw.numerator !== undefined ? { numerator: raw.numerator } : {}),
    ...(raw.denominator !== undefined ? { denominator: raw.denominator } : {}),
    evaluatorRole: c.evaluatorRole ?? null,
    explanation,
  };
}

/** `competitive` o'rinlari: teng qiymat — teng o'rin (1 + o'zidan yaxshilar soni). Qiymati yo'qlar o'rinsiz. */
export function competitiveRanks(
  values: ReadonlyArray<{ id: string; value: number | null }>,
  higherIsBetter: boolean,
): Map<string, { rank: number; n: number }> {
  const present = values.filter((x): x is { id: string; value: number } => x.value !== null && Number.isFinite(x.value));
  const n = present.length;
  const out = new Map<string, { rank: number; n: number }>();
  for (const x of present) {
    const better = present.filter((y) => (higherIsBetter ? y.value > x.value : y.value < x.value)).length;
    out.set(x.id, { rank: better + 1, n });
  }
  return out;
}

export { roundHalfUp };
