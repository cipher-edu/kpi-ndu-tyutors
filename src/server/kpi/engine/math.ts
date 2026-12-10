/**
 * B3 · Dvigatel arifmetikasi (§7.1): ichki birlik — centi-butun (1 ball = 100), yaxlitlash ROUND_HALF_UP.
 * Suzuvchi nuqta xatosi (`0.1 + 0.2`, `8700 · 1.1 = 9570.000000000002`) EPS bilan neytrallanadi.
 */
import type { Centi } from "./types";

const EPS = 1e-9;

/** ROUND_HALF_UP butun songa (manfiy qiymatlar uchun ham simmetrik: −2.5 → −3). */
export function roundHalfUp(x: number): number {
  if (!Number.isFinite(x)) return 0;
  const s = Math.sign(x);
  return s * Math.floor(Math.abs(x) + 0.5 + EPS);
}

/** Ball (number) → centi, ROUND_HALF_UP (mezon bali 2 xonaga yaxlitlanadi, §7.3 `round2`). */
export function toCenti(points: number): Centi {
  return roundHalfUp(points * 100);
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/** Centi → izoh uchun matn: `1200 → "12"`, `583 → "5.83"`, `560 → "5.6"` (§7.9: "ball 2 xona (`12`, `5.83`)"). */
export function fmtCenti(c: Centi): string {
  return fmtNum(c / 100);
}

/** Raqam → qisqa matn (≤ 2 xona, ortiqcha nollarsiz). */
export function fmtNum(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return "—";
  const f = 10 ** digits;
  const r = roundHalfUp(n * f) / f;
  return String(Number(r.toFixed(digits)));
}

/** Foiz matni (butun yoki 1 xona): `84 → "84%"`, `83.33 → "83.3%"`. */
export function fmtPct(n: number): string {
  return `${fmtNum(n, 1)}%`;
}

export function compare(a: number, op: ">" | ">=" | "=" | "!=" | "<" | "<=", b: number): boolean {
  switch (op) {
    case ">":
      return a > b + EPS;
    case ">=":
      return a >= b - EPS;
    case "<":
      return a < b - EPS;
    case "<=":
      return a <= b + EPS;
    case "=":
      return Math.abs(a - b) <= EPS;
    case "!=":
      return Math.abs(a - b) > EPS;
  }
}
