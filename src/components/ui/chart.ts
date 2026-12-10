/*
 * Grafik yordamchilari (DESIGN §6). Sof funksiyalar.
 * Rang sub'ektga bog'liq, o'ringa emas: `colorKeys` tartibi (masalan barcha fakultetlar ro'yxati) slotni belgilaydi,
 * filtr seriyalar sonini o'zgartirsa ham rang saqlanadi. 7+ seriya → "Boshqa" (`--te-chart-other`).
 */
export const CHART_SLOTS = 6;
export const CHART_OTHER = "var(--te-chart-other)";

export const chartSlot = (i: number): string => (i >= 0 && i < CHART_SLOTS ? `var(--te-chart-${i + 1})` : CHART_OTHER);

/** key → rang. `colorKeys` berilsa — undagi indeks, aks holda `keys` dagi indeks. */
export function colorFor(key: string, keys: readonly string[], colorKeys?: readonly string[]): string {
  if (key === "__other") return CHART_OTHER;
  const i = (colorKeys ?? keys).indexOf(key);
  return chartSlot(i);
}

/** 0 dan boshlanuvchi "chiroyli" shkala: [0, step, 2·step, …] ≥ max. */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const top = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

export type ChartDatum = { key: string; label: string; value: number; color?: string };

/** Eng katta `max-1` ta + qolgani "Boshqa" (DESIGN §7.4 `maxSlices`). Manfiy/NaN qiymatlar tashlanadi. */
export function collapseOther(data: ChartDatum[], max: number, otherLabel: string): ChartDatum[] {
  const clean = data.filter((d) => Number.isFinite(d.value) && d.value > 0);
  if (clean.length <= max) return clean;
  const sorted = [...clean].sort((a, b) => b.value - a.value);
  const head = sorted.slice(0, max - 1);
  const rest = sorted.slice(max - 1).reduce((s, d) => s + d.value, 0);
  return [...head, { key: "__other", label: otherLabel, value: rest, color: CHART_OTHER }];
}
