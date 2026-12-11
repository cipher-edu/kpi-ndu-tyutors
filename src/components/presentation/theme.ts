/**
 * D-132 · Taqdimot vizual tokenlari (docs/design/presentation-spec.md §2). Sof modul.
 * Ranglar CSS o'zgaruvchilari orqali (`presentation.css`: `.pres-root` — qorong'i sahna; `@media print` — yorug' xarita §8).
 * Fakultet rangi — identifikator (barqaror slot: fakultet id tartibi), holat barlarida ishlatilmaydi.
 */
export const C = {
  bg: "var(--p-bg)",
  surface: "var(--p-surface)",
  surface2: "var(--p-surface-2)",
  border: "var(--p-border)",
  borderStrong: "var(--p-border-strong)",
  grid: "var(--p-grid)",
  track: "var(--p-track)",
  t1: "var(--p-t1)",
  t2: "var(--p-t2)",
  t3: "var(--p-t3)",
  off: "var(--p-off)",
  accent: "var(--p-accent)",
  accentSoft: "var(--p-accent-soft)",
  good: "var(--p-good)",
  warn: "var(--p-warn)",
  bad: "var(--p-bad)",
  info: "var(--p-info)",
  neutral: "var(--p-neutral)",
  prev: "var(--p-prev)",
  female: "var(--p-female)",
  male: "var(--p-male)",
  onBar: "var(--p-on-bar)",
} as const;

/** §2.3 — 7 slot + "boshqa". */
export const FACULTY_SLOTS = 7;
export const OTHER = "var(--p-t3)";

/** Fakultet tartibi: id bo'yicha (filtr/saralashdan mustaqil, barcha slaydlarda bir xil). */
export const facultyOrder = (ids: readonly string[]) => [...ids].sort((a, b) => a.localeCompare(b));

export function facultyColor(id: string | null | undefined, order: readonly string[]): string {
  if (!id) return OTHER;
  const i = order.indexOf(id);
  return i >= 0 && i < FACULTY_SLOTS ? `var(--p-f${i + 1})` : OTHER;
}

/** §6.7 — qisqa nom (≤ 18 belgi): "fakulteti" olib tashlanadi; uzun bo'lsa "va" dan oldingi qism (bitta so'z qolsa + oxirgi so'z). */
export function shortFaculty(name: string | null | undefined): string {
  if (!name) return "—";
  const s = name.replace(/\s+/g, " ").replace(/\s*fakulteti\s*$/i, "").trim();
  if (s.length <= 18) return s;
  const left = s.split(/ va /i)[0]!.trim();
  const words = s.split(" ");
  const out = left.includes(" ") ? left : left === s ? words.slice(0, 2).join(" ") : `${left} ${words.at(-1)}`;
  return out.length <= 22 ? out : `${out.slice(0, 20)}…`;
}

/** F.I.Sh. → Title Case; slaydda familiya + ism (otasining ismi faqat hisobotda). */
export function personName(full: string, withPatronymic = false): string {
  const tc = (w: string) => w.toLocaleLowerCase("uz").replace(/(^|-)(\p{L})/gu, (_m, p: string, c: string) => p + c.toLocaleUpperCase("uz"));
  const words = full.replace(/\s+/g, " ").trim().split(" ").map(tc);
  return (withPatronymic ? words : words.slice(0, 2)).join(" ");
}

export type Zone = "good" | "warn" | "bad";
export const zoneColor = (z: Zone) => (z === "good" ? C.good : z === "warn" ? C.warn : C.bad);
/** Yuqori — yaxshi (davomat, to'lov, qamrov). */
export const zoneHigh = (v: number | null, good: number, warn: number): Zone => (v === null ? "warn" : v >= good ? "good" : v >= warn ? "warn" : "bad");
/** Past — yaxshi (qarz ulushi). */
export const zoneLow = (v: number | null, good: number, warn: number): Zone => (v === null ? "warn" : v <= good ? "good" : v <= warn ? "warn" : "bad");
/** Rang yolg'iz emas — belgi bilan (§2.2). */
export const zoneMark = (z: Zone) => (z === "good" ? "✓" : z === "warn" ? "!" : "✕");
export const zoneWord = (z: Zone) => (z === "good" ? "me'yorda" : z === "warn" ? "diqqat" : "xavf");

/** §2.5 — ketma-ket shkalalar (5 qadam). */
export const SEQ_TEAL = ["#0F2A2E", "#12514F", "#138A7E", "#2DD4BF", "#A7F3E4"] as const;
export const SEQ_RISK = ["#2A1A22", "#5A2433", "#9B3447", "#E0566F", "#FDA4AF"] as const;

/* ───────── raqam formatlari (§2.6: minglik — U+202F, kasr — vergul, minus — "−") ───────── */
const NB = " ";
function base(v: number, digits: number): string {
  const s = Math.abs(v).toFixed(digits);
  const [i, f] = s.split(".");
  const int = i!.replace(/\B(?=(\d{3})+(?!\d))/g, NB);
  return `${v < 0 && Number(s) !== 0 ? "−" : ""}${int}${f ? `,${f}` : ""}`;
}
export const EMPTY = "—";
const ok = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
export const nInt = (v: number | null | undefined) => (ok(v) ? base(Math.round(v), 0) : EMPTY);
export const n1 = (v: number | null | undefined) => (ok(v) ? base(v, 1) : EMPTY);
export const n2 = (v: number | null | undefined) => (ok(v) ? base(v, 2) : EMPTY);
export const pct1 = (v: number | null | undefined) => (ok(v) ? `${base(v, 1)}%` : EMPTY);
/** ± qiymat (▲/▼ bilan). */
export const signed = (v: number, unit = "") => `${v >= 0 ? "▲" : "▼"}${base(Math.abs(v), 1)}${unit}`;
/** So'm → { num, unit }: ≥ 1 mlrd → "88,4" + "mlrd so'm", aks holda "mln so'm". */
export function moneyParts(v: number | null | undefined): { num: string; unit: string } {
  if (!ok(v)) return { num: EMPTY, unit: "" };
  return Math.abs(v) >= 1e9 ? { num: base(v / 1e9, 1), unit: "mlrd so'm" } : { num: base(v / 1e6, 1), unit: "mln so'm" };
}
export const money = (v: number | null | undefined) => {
  const p = moneyParts(v);
  return p.unit ? `${p.num} ${p.unit}` : p.num;
};

export type NumFormat = "int" | "d1" | "d2" | "pct";
export function formatAs(kind: NumFormat, v: number | null | undefined): string {
  switch (kind) {
    case "int":
      return nInt(v);
    case "d1":
      return n1(v);
    case "d2":
      return n2(v);
    case "pct":
      return pct1(v);
  }
}
