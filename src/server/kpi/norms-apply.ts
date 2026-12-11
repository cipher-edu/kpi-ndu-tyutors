/**
 * D-123 · KPI bajarish normalari — sof yordamchilar (DB'siz, unit test qilinadi).
 *  - `applyPeriodNorms` — nashr qilingan model nusxasiga davr normalarini `norm` sifatida qo'shadi (model DB'da o'zgarmaydi).
 *  - `effectiveModelHash` — norma bor bo'lsa natija hash'i o'zgaradi (qayta hisobda eski natija "o'zgarmagan" deb o'tkazib yuborilmaydi).
 *  - `suggestScore` — manual_scale: komissiyaga tavsiya ball (qadamga yaxlitlangan, [0, max]).
 *  - `parseNorm` — kiritishni tekshirish (o'zbekcha xabarlar); mezon turi va max balli bilan moslik.
 */
import { z } from "zod";
import { hashOf, type CriterionNorm, type KpiModelVersionDef } from "./engine";
import { normPoints } from "./engine";

export { normPoints };

/** Norma qo'llanmaydigan mezon turlari (anonim so'rovnoma, raqobat). */
export const NORM_UNSUPPORTED_KINDS = ["survey", "competitive"] as const;
export function normSupported(kind: string): boolean {
  return !(NORM_UNSUPPORTED_KINDS as readonly string[]).includes(kind);
}

/** Tur bo'yicha ruxsat etilgan qoidalar. */
export function rulesFor(kind: string): CriterionNorm["rule"][] {
  if (kind === "boolean") return ["boolean"];
  if (kind === "quantity_capped") return ["per_unit", "proportional", "steps", "boolean"];
  return ["proportional", "steps", "boolean"];
}

export const RULE_LABEL: Record<CriterionNorm["rule"], string> = {
  proportional: "Proporsional (normaga yetsa to'liq ball)",
  steps: "Pog'onali jadval",
  boolean: "Ha / yo'q (normaga yetsa to'liq ball)",
  per_unit: "Birlik × ball (chegara bilan)",
};

const zNum = z.number().finite();

const NormSchema = z
  .object({
    target: zNum.min(0).max(1_000_000).nullable(),
    unit: z.enum(["count", "pct"]),
    unitLabel: z.string().trim().max(40).optional(),
    rule: z.enum(["proportional", "steps", "boolean", "per_unit"]),
    steps: z.array(z.object({ min: zNum.min(0).max(1_000_000), points: zNum.min(0).max(100) }).strict()).max(10).optional(),
    perUnit: zNum.min(0).max(100).optional(),
    cap: zNum.min(0).max(100).optional(),
    suggest: z.boolean().optional(),
    note: z.string().trim().max(300).optional(),
  })
  .strict();

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Kiritishni tekshiradi va normallashtiradi. Xato → `{ error }` (o'zbekcha). */
export function parseNorm(raw: unknown, c: { code: string; kind: string; max: number }): { norm: CriterionNorm } | { error: string } {
  const p = NormSchema.safeParse(raw);
  if (!p.success) return { error: `${c.code}: norma noto'g'ri (${p.error.issues[0]?.path.join(".") || "qiymat"})` };
  const n = p.data;
  if (!normSupported(c.kind)) return { error: `${c.code}: bu mezon turi uchun norma qo'llanmaydi` };
  if (!rulesFor(c.kind).includes(n.rule)) return { error: `${c.code}: “${RULE_LABEL[n.rule]}” qoidasi bu mezon turiga mos emas` };
  if (n.unit === "pct" && n.target !== null && n.target > 100) return { error: `${c.code}: foiz 100 dan oshmaydi` };
  const out: CriterionNorm = { target: n.target === null ? null : r2(n.target), unit: n.unit, rule: n.rule };
  if (n.unitLabel) out.unitLabel = n.unitLabel;
  if (n.note) out.note = n.note;
  if (n.rule === "proportional" || n.rule === "boolean") {
    if (!(out.target !== null && out.target > 0)) return { error: `${c.code}: kerakli ko'rsatkich musbat bo'lishi kerak` };
  }
  if (n.rule === "steps") {
    const steps = (n.steps ?? []).map((s) => ({ min: r2(s.min), points: r2(s.points) })).sort((a, b) => a.min - b.min);
    if (!steps.length) return { error: `${c.code}: pog'onali jadvalda kamida bitta qator bo'lishi kerak` };
    if (new Set(steps.map((s) => s.min)).size !== steps.length) return { error: `${c.code}: pog'onalar chegarasi takrorlangan` };
    if (steps.some((s) => s.points > c.max)) return { error: `${c.code}: pog'ona bali max (${c.max}) dan katta bo'lmaydi` };
    for (let i = 1; i < steps.length; i++) if (steps[i].points < steps[i - 1].points) return { error: `${c.code}: yuqori pog'ona bali pastkisidan kam bo'lmaydi` };
    out.steps = steps;
    if (out.target === null) out.target = steps[steps.length - 1].min;
  }
  if (n.rule === "per_unit") {
    if (!(n.perUnit && n.perUnit > 0)) return { error: `${c.code}: birlik bali musbat bo'lishi kerak` };
    const cap = n.cap ?? c.max;
    if (cap > c.max) return { error: `${c.code}: chegara (cap) max (${c.max}) dan katta bo'lmaydi` };
    out.perUnit = r2(n.perUnit);
    out.cap = r2(cap);
  }
  if (c.kind === "manual_scale" && n.suggest !== undefined) out.suggest = n.suggest;
  return { norm: out };
}

/** Davr normalari → model nusxasi (mezon `norm`). Norma yo'q mezon — o'zgarishsiz (model config). */
export function applyPeriodNorms<M extends KpiModelVersionDef>(model: M, norms: ReadonlyMap<string, CriterionNorm>): M {
  if (!norms.size) return model;
  return {
    ...model,
    blocks: model.blocks.map((b) => ({
      ...b,
      criteria: b.criteria.map((c) => {
        const n = norms.get(c.code);
        return n && normSupported(c.kind) ? { ...c, norm: n } : c;
      }),
    })),
  };
}

/** Norma bor → natija hash'i: hash(asl hash + normalar). Aks holda asl hash. */
export function effectiveModelHash(baseHash: string | undefined, norms: ReadonlyMap<string, CriterionNorm>): string | undefined {
  if (!norms.size) return baseHash;
  const list = [...norms.entries()].sort(([a], [b]) => a.localeCompare(b));
  return hashOf({ base: baseHash ?? null, norms: list });
}

/** manual_scale tavsiya bali: norma qoidasi bo'yicha, qadamga (pastga) yaxlitlangan. Ko'rsatkich yo'q → null. */
export function suggestScore(norm: CriterionNorm, max: number, step: number, actual: number | null): number | null {
  if (actual === null || !Number.isFinite(actual)) return null;
  const p = normPoints(norm, max, actual);
  const s = step > 0 ? Math.floor(p / step + 1e-9) * step : p;
  return Math.max(0, Math.min(max, r2(s)));
}

/** "kerak 3 tadbir" / "kerak 80%". */
export function normTargetText(n: Pick<CriterionNorm, "target" | "unit" | "unitLabel" | "rule" | "perUnit" | "cap">): string {
  const fmt = (v: number) => (Number.isInteger(v) ? String(v) : String(v).replace(".", ","));
  if (n.rule === "per_unit" && n.target === null) return `${fmt(n.perUnit ?? 0)} ball × birlik (≤ ${fmt(n.cap ?? 0)})`;
  if (n.target === null) return "—";
  return n.unit === "pct" ? `${fmt(n.target)}%` : `${fmt(n.target)}${n.unitLabel ? ` ${n.unitLabel}` : ""}`;
}
