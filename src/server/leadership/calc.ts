/**
 * D-122 · Rahbariyat paneli hisoblari (sof funksiyalar — unit testlanadi). DB/Next importi yo'q.
 * Issiqlik xaritasi shkalasi — MUTLAQ (ko'rsatkich domeni bo'yicha), nisbiy emas: filtr o'zgarsa ham rang ma'nosi bir xil.
 */

export type HeatMetricKey = "kpi" | "visitPct" | "attendancePct" | "gpa" | "academicDebtPct" | "contractDebtPct";

export type HeatMetricDef = { key: HeatMetricKey; label: string; short: string; unit: string; min: number; max: number; higherIsBetter: boolean; digits: number };

/** Ustunlar tartibi = issiqlik xaritasi tartibi. Domen chegaralari — rang shkalasining 0 va 1 nuqtalari. */
export const HEAT_METRICS: readonly HeatMetricDef[] = [
  { key: "kpi", label: "KPI ball (chorak)", short: "KPI", unit: "", min: 40, max: 90, higherIsBetter: true, digits: 1 },
  { key: "visitPct", label: "Tashrif normasi bajarilishi, %", short: "Tashrif", unit: "%", min: 0, max: 100, higherIsBetter: true, digits: 1 },
  { key: "attendancePct", label: "Talabalar davomati, %", short: "Davomat", unit: "%", min: 60, max: 100, higherIsBetter: true, digits: 1 },
  { key: "gpa", label: "O'rtacha GPA (5 ballik)", short: "GPA", unit: "", min: 3, max: 5, higherIsBetter: true, digits: 2 },
  { key: "academicDebtPct", label: "Akademik qarzdorlar, %", short: "Akad. qarz", unit: "%", min: 0, max: 30, higherIsBetter: false, digits: 1 },
  { key: "contractDebtPct", label: "Kontrakt qarzdorlari, %", short: "Kontrakt", unit: "%", min: 0, max: 100, higherIsBetter: false, digits: 1 },
];

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Qiymat → 0..1 daraja (1 — eng yaxshi). `null` — ma'lumot yo'q. */
export function heatLevel(value: number | null | undefined, def: Pick<HeatMetricDef, "min" | "max" | "higherIsBetter">): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const span = def.max - def.min;
  const t = span > 0 ? clamp01((value - def.min) / span) : 0.5;
  return Math.round((def.higherIsBetter ? t : 1 - t) * 1000) / 1000;
}

/** Bir nechta darajaning o'rtachasi (0..100) — mavjudlari bo'yicha; hammasi yo'q → null. */
export function compositeIndex(levels: readonly (number | null)[]): number | null {
  const v = levels.filter((x): x is number => x !== null);
  if (!v.length) return null;
  return Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 1000) / 10;
}

export type FacultyScoreInput = { kpiAvg: number | null; attendancePct: number | null; academicDebtPct: number | null; visitPct: number | null };

/**
 * Fakultet reyting balli (0..100): mavjud ko'rsatkichlarning o'rtachasi — KPI o'rtacha ball, davomat %, (100 − akademik qarzdorlar %),
 * tashrif normasi bajarilishi %. Ma'lumot yo'q ko'rsatkich hisobga olinmaydi (soxta 0 emas).
 */
export function facultyScore(m: FacultyScoreInput): number | null {
  const parts = [m.kpiAvg, m.attendancePct, m.academicDebtPct === null ? null : 100 - m.academicDebtPct, m.visitPct].filter((x): x is number => x !== null && Number.isFinite(x));
  if (!parts.length) return null;
  return Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 10) / 10;
}

/** Kamayish tartibida o'rin (teng qiymat — bir xil o'rin, "1, 2, 2, 4"). `null` qiymat — o'rinsiz, oxirida. */
export function rankDesc<T>(rows: readonly T[], value: (r: T) => number | null): (T & { rank: number | null })[] {
  const sorted = [...rows].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    return vb - va;
  });
  let prev: number | null = null;
  let prevRank = 0;
  return sorted.map((r, i) => {
    const v = value(r);
    if (v === null) return { ...r, rank: null };
    const rank = prev !== null && v === prev ? prevRank : i + 1;
    prev = v;
    prevRank = rank;
    return { ...r, rank };
  });
}

/** Eng yaxshi / eng zaif `n` ta (bahosi borlar orasidan). Kam bo'lsa ikki ro'yxat kesishmaydi. */
export function topBottom<T>(rows: readonly T[], score: (r: T) => number | null, n = 10): { top: T[]; bottom: T[] } {
  const scored = rows.filter((r) => score(r) !== null).sort((a, b) => score(b)! - score(a)!);
  const cut = scored.length >= 2 * n ? n : Math.ceil(scored.length / 2);
  return { top: scored.slice(0, cut), bottom: scored.slice(cut).reverse().slice(0, n) };
}

/** Ulush (%), 1 xona; maxraj 0 → null. */
export function pct(num: number, den: number): number | null {
  return den > 0 ? Math.round((num / den) * 1000) / 10 : null;
}

/** Tashrif normasi: Σ hisobga olingan / Σ norma (tyutorlar yig'indisi). */
export function sumFulfillment(items: readonly { num: number; den: number }[]): { num: number; den: number; pct: number | null } {
  let num = 0;
  let den = 0;
  for (const i of items) {
    num += i.num;
    den += i.den;
  }
  return { num, den, pct: den > 0 ? Math.round((num / den) * 1000) / 10 : null };
}

/** Choraklar ro'yxatidan tanlangan chorak bilan tugaydigan oxirgi `n` tasi (boshlanish sanasi bo'yicha). */
export function lastQuarters<Q extends { id: string; startsOn: string }>(all: readonly Q[], selectedId: string, n = 4): Q[] {
  const sorted = [...all].sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const i = sorted.findIndex((q) => q.id === selectedId);
  if (i < 0) return [];
  return sorted.slice(Math.max(0, i - n + 1), i + 1);
}
