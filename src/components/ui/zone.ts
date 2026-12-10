/*
 * Hudud (zone) — DESIGN §3. Sof funksiya; chegaralar konfiguratsiyadan (B3 risk-rules) keladi, quyidagilar standart.
 * `good` ≥ good, `warn` ≥ warn, aks holda `bad`. Teskari ko'rsatkich (kam — yaxshi) uchun `inverse`.
 * Diapazonli ko'rsatkich (tyutor yuklamasi 120–150) uchun `range`.
 */
export type Zone = "good" | "warn" | "bad" | "none";

export type ZoneThresholds =
  | { good: number; warn: number; inverse?: boolean }
  | { range: { good: [number, number]; warn: [number, number] } };

export const ZONE_DEFAULTS = {
  visitCoverage: { good: 80, warn: 50 },
  attendance: { good: 85, warn: 75 },
  gpa: { good: 3.5, warn: 2.4 },
  contract: { good: 100, warn: 50 },
  tutorLoad: { range: { good: [120, 150], warn: [100, 180] } },
} as const satisfies Record<string, ZoneThresholds>;

export function zoneOf(value: number | null | undefined, t: ZoneThresholds): Zone {
  if (value == null || Number.isNaN(value)) return "none";
  if ("range" in t) {
    const [g0, g1] = t.range.good;
    const [w0, w1] = t.range.warn;
    if (value >= g0 && value <= g1) return "good";
    if (value >= w0 && value <= w1) return "warn";
    return "bad";
  }
  if (t.inverse) return value <= t.good ? "good" : value <= t.warn ? "warn" : "bad";
  return value >= t.good ? "good" : value >= t.warn ? "warn" : "bad";
}

export const ZONE_VAR: Record<Zone, string> = {
  good: "var(--te-zone-good)",
  warn: "var(--te-zone-warn)",
  bad: "var(--te-zone-bad)",
  none: "var(--te-zone-none)",
};
