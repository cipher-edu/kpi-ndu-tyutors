/**
 * D-125 · Erta ogohlantirish — talaba xavf balli 0–100 (sof modul, DB'siz; unit test bilan).
 *
 * Har omil 0..1 ulushga keltiriladi (chiziqli: `≤ low` → 0, `≥ high` → 1), ball = Σ og'irlik × ulush / Σ og'irlik × 100.
 * Ma'lumot yo'q omil 0 ulush (maxrajda qoladi — ma'lumotsiz talaba "xavfsiz" ko'rinishi mumkin, izohda "ma'lumot yo'q").
 * Zona: ball ≥ red → qizil (`high`), ≥ yellow → sariq (`medium`), aks holda yashil (`stable`); ≥ critical → `critical` belgisi.
 */
import { z } from "zod";

export const RISK_FACTORS = ["attendance", "debts", "gpaDrop", "contract", "rent", "visits"] as const;
export type RiskFactorKey = (typeof RISK_FACTORS)[number];

export const RISK_FACTOR_LABEL: Record<RiskFactorKey, string> = {
  attendance: "Davomat (oxirgi 30 kun, sababsiz soat)",
  debts: "Qarzdor fanlar",
  gpaDrop: "GPA pasayishi",
  contract: "Kontrakt qarzi",
  rent: "Ijarada yashash",
  visits: "Tashrif normasi (rad etilgan / bajarilmagan)",
};

const Range = z
  .object({ low: z.number().min(0).max(100000), high: z.number().min(0).max(100000) })
  .strict()
  .refine((r) => r.high > r.low, { message: "Yuqori chegara quyi chegaradan katta bo'lsin" });

export const RiskModelSchema = z
  .object({
    weights: z.object(Object.fromEntries(RISK_FACTORS.map((k) => [k, z.number().int().min(0, "0–100").max(100, "0–100")])) as Record<RiskFactorKey, z.ZodNumber>).strict(),
    thresholds: z
      .object({
        /** Oxirgi 30 kundagi sababsiz soatlar. */
        attendanceHours: Range,
        /** Qarzdor fanlar soni (oxirgi yopilgan o'quv yili). */
        debtSubjects: Range,
        /** GPA pasayishi (oldingi yil − oxirgi yil, 5 ballik). */
        gpaDrop: Range,
        /** Joriy o'quv yili kontraktining to'lanmagan qismi, %. */
        contractUnpaidPct: Range,
      })
      .strict(),
    /** "Ijarada" deb hisoblanadigan `h_accommodation` kodlari (ERP qiymati ustun). */
    rentCodes: z.array(z.string().trim().min(1).max(16)).max(20),
    zones: z
      .object({ yellow: z.number().int().min(1).max(99), red: z.number().int().min(2).max(100), critical: z.number().int().min(2).max(100) })
      .strict()
      .refine((x) => x.red > x.yellow && x.critical >= x.red, { message: "Chegaralar: sariq < qizil ≤ kritik" }),
    /** Qo'lda belgilanmagan talabalar hududi (D-120 zona) xavf zonasidan o'rnatiladi. Standart O'CHIQ. */
    autoZone: z.boolean(),
    /** Talaba qizil zonaga o'tganda tyutorga bildirishnoma. */
    notifyRed: z.boolean(),
  })
  .strict()
  .refine((m) => RISK_FACTORS.some((k) => m.weights[k] > 0), { message: "Kamida bitta omil og'irligi 0 dan katta bo'lsin" });
export type RiskModel = z.infer<typeof RiskModelSchema>;

export const RISK_MODEL_DEFAULTS: RiskModel = {
  weights: { attendance: 30, debts: 20, gpaDrop: 15, contract: 15, rent: 5, visits: 15 },
  thresholds: {
    attendanceHours: { low: 4, high: 20 },
    debtSubjects: { low: 0, high: 3 },
    gpaDrop: { low: 0.1, high: 0.5 },
    contractUnpaidPct: { low: 50, high: 100 },
  },
  rentCodes: ["14"],
  zones: { yellow: 35, red: 60, critical: 85 },
  autoZone: false,
  notifyRed: true,
};

/** Saqlangan (qisman/eski) qiymat → to'liq model; yaroqsiz bo'lsa standart. */
export function resolveRiskModel(raw: unknown): RiskModel {
  if (!raw || typeof raw !== "object") return RISK_MODEL_DEFAULTS;
  const r = raw as Partial<RiskModel>;
  const merged = {
    ...RISK_MODEL_DEFAULTS,
    ...r,
    weights: { ...RISK_MODEL_DEFAULTS.weights, ...(r.weights ?? {}) },
    thresholds: { ...RISK_MODEL_DEFAULTS.thresholds, ...(r.thresholds ?? {}) },
    zones: { ...RISK_MODEL_DEFAULTS.zones, ...(r.zones ?? {}) },
  };
  const p = RiskModelSchema.safeParse(merged);
  return p.success ? p.data : RISK_MODEL_DEFAULTS;
}

export function ramp(x: number, low: number, high: number): number {
  if (!Number.isFinite(x) || x <= low) return 0;
  if (x >= high) return 1;
  return (x - low) / (high - low);
}

export type AttendanceBasis = "delta30" | "partial" | "estimate";

export type RiskInput = {
  /** Oxirgi 30 kun sababsiz soat (yoki taxmin); null — ma'lumot yo'q. */
  unexcused30: number | null;
  attendanceBasis: AttendanceBasis | null;
  /** `partial` — necha kunlik farq. */
  attendanceDays?: number | null;
  debtSubjects: number | null;
  gpaPrev: number | null;
  gpaLast: number | null;
  contract: { amount: number; paid: number } | null;
  accommodationCode: string | null;
  accommodationFromErp: boolean;
  visits: { rejected: number; norm: number; counted: number; elapsed: number } | null;
};

export type RiskFactor = { key: RiskFactorKey; share: number; points: number; weight: number; value: number | null; note: string };
export type RiskLevel = "stable" | "medium" | "high";
export type RiskResult = { score: number; level: RiskLevel; critical: boolean; factors: RiskFactor[]; reasons: string[] };

const r1 = (x: number) => Math.round(x * 10) / 10;
/** Izoh matnida o'nlik vergul bilan (uz: 11,8; 3,20) — D-131. Faqat ko'rinish; `value` raqam bo'lib qoladi. */
const dec = (x: number, d: number) => x.toFixed(d).replace(".", ",");

export function zoneOfScore(score: number, m: RiskModel): RiskLevel {
  return score >= m.zones.red ? "high" : score >= m.zones.yellow ? "medium" : "stable";
}

export function computeRisk(i: RiskInput, m: RiskModel): RiskResult {
  const t = m.thresholds;
  const parts: { key: RiskFactorKey; share: number; value: number | null; note: string }[] = [];

  if (i.unexcused30 === null) parts.push({ key: "attendance", share: 0, value: null, note: "ma'lumot yo'q (davomat sinxronlanmagan)" });
  else {
    const basis = i.attendanceBasis === "delta30" ? "oxirgi 30 kun" : i.attendanceBasis === "partial" ? `oxirgi ${i.attendanceDays ?? "?"} kun farqi 30 kunga keltirilgan (tarix yig'ilmoqda)` : "taxmin: semestr o'rtachasi 30 kunga";
    parts.push({ key: "attendance", share: ramp(i.unexcused30, t.attendanceHours.low, t.attendanceHours.high), value: r1(i.unexcused30), note: `sababsiz ${dec(r1(i.unexcused30), Number.isInteger(r1(i.unexcused30)) ? 0 : 1)} soat — ${basis}` });
  }

  if (i.debtSubjects === null) parts.push({ key: "debts", share: 0, value: null, note: "ma'lumot yo'q (yopilgan o'quv yili topilmadi)" });
  else parts.push({ key: "debts", share: ramp(i.debtSubjects, t.debtSubjects.low, t.debtSubjects.high), value: i.debtSubjects, note: i.debtSubjects ? `${i.debtSubjects} ta qarzdor fan` : "qarzdor fan yo'q" });

  if (i.gpaPrev === null || i.gpaLast === null) parts.push({ key: "gpaDrop", share: 0, value: null, note: "ma'lumot yo'q (ikki o'quv yili GPA'si kerak)" });
  else {
    const drop = Math.round((i.gpaPrev - i.gpaLast) * 100) / 100;
    parts.push({ key: "gpaDrop", share: ramp(drop, t.gpaDrop.low, t.gpaDrop.high), value: drop, note: drop > 0 ? `GPA ${dec(i.gpaPrev, 2)} → ${dec(i.gpaLast, 2)} (−${dec(drop, 2)})` : `GPA pasaymagan (${dec(i.gpaPrev, 2)} → ${dec(i.gpaLast, 2)})` });
  }

  if (!i.contract || !(i.contract.amount > 0)) parts.push({ key: "contract", share: 0, value: null, note: "kontrakt yo'q (grant yoki shartnoma topilmadi)" });
  else {
    const unpaid = Math.max(0, Math.min(100, ((i.contract.amount - i.contract.paid) / i.contract.amount) * 100));
    parts.push({ key: "contract", share: ramp(unpaid, t.contractUnpaidPct.low, t.contractUnpaidPct.high), value: r1(unpaid), note: unpaid > 0 ? `to'lanmagan ${Math.round(unpaid)}%` : "to'langan" });
  }

  const rent = !!i.accommodationCode && m.rentCodes.includes(i.accommodationCode);
  parts.push({ key: "rent", share: rent ? 1 : 0, value: rent ? 1 : 0, note: i.accommodationCode ? `${rent ? "ijarada" : "ijarada emas"} (${i.accommodationFromErp ? "ERP" : "HEMIS"})` : "yashash turi noma'lum" });

  if (!i.visits) parts.push({ key: "visits", share: 0, value: null, note: "tyutor biriktirilmagan yoki chorak normasi yo'q" });
  else if (i.visits.rejected > 0) parts.push({ key: "visits", share: 1, value: i.visits.rejected, note: `joriy chorakda rad etilgan tashrif: ${i.visits.rejected}` });
  else if (i.visits.norm <= 0) parts.push({ key: "visits", share: 0, value: 0, note: "chorak normasi 0" });
  else {
    const expected = i.visits.norm * Math.max(0, Math.min(1, i.visits.elapsed));
    const lag = Math.max(0, expected - i.visits.counted) / i.visits.norm;
    parts.push({ key: "visits", share: Math.min(1, lag), value: r1(lag * 100), note: `qabul qilingan ${i.visits.counted}/${i.visits.norm} (chorakning ${Math.round(i.visits.elapsed * 100)}% o'tdi)` });
  }

  const wsum = RISK_FACTORS.reduce((a, k) => a + m.weights[k], 0) || 1;
  const factors: RiskFactor[] = parts.map((p) => ({ ...p, weight: m.weights[p.key], points: r1((m.weights[p.key] * p.share * 100) / wsum) }));
  const score = Math.max(0, Math.min(100, Math.round(factors.reduce((a, f) => a + (f.weight * f.share * 100) / wsum, 0))));
  const level = zoneOfScore(score, m);
  const reasons = factors
    .filter((f) => f.points > 0)
    .sort((a, b) => b.points - a.points)
    .map((f) => `${RISK_FACTOR_LABEL[f.key]}: ${f.note}`);
  return { score, level, critical: score >= m.zones.critical, factors, reasons };
}

/** 30 kunlik sababsiz soat: snapshotlar (kun, davr, soat) — farq; tarix yo'q → semestr o'rtachasi taxmini. */
export function unexcusedLast30(
  current: { period: string; unexcused: number } | null,
  older: { day: string; period: string; unexcused: number }[],
  today: string,
  semesterDays: number,
): { value: number | null; basis: AttendanceBasis | null; days: number | null } {
  if (!current) return { value: null, basis: null, days: null };
  const dayMs = 86_400_000;
  const t = Date.parse(`${today}T00:00:00Z`);
  const same = older.filter((o) => o.period === current.period && o.day < today).sort((a, b) => (a.day < b.day ? 1 : -1));
  const at30 = same.find((o) => t - Date.parse(`${o.day}T00:00:00Z`) >= 30 * dayMs);
  if (at30) return { value: Math.max(0, current.unexcused - at30.unexcused), basis: "delta30", days: 30 };
  const oldest = same[same.length - 1];
  if (oldest) {
    const days = Math.round((t - Date.parse(`${oldest.day}T00:00:00Z`)) / dayMs);
    if (days >= 7) return { value: Math.max(0, ((current.unexcused - oldest.unexcused) * 30) / days), basis: "partial", days };
  }
  const d = Math.max(semesterDays, 30);
  return { value: (current.unexcused * 30) / d, basis: "estimate", days: null };
}
