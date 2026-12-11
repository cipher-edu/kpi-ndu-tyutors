/** D-125 · Xavf modeli (sof): ulush, ball, zona, ma'lumot yo'q holatlar, 30 kunlik davomat, sozlama validatsiyasi. */
import { describe, expect, it } from "vitest";
import { computeRisk, ramp, resolveRiskModel, RiskModelSchema, RISK_MODEL_DEFAULTS, unexcusedLast30, zoneOfScore, type RiskInput } from "@/server/risk/model";

const empty: RiskInput = {
  unexcused30: null,
  attendanceBasis: null,
  debtSubjects: null,
  gpaPrev: null,
  gpaLast: null,
  contract: null,
  accommodationCode: null,
  accommodationFromErp: false,
  visits: null,
};
const M = RISK_MODEL_DEFAULTS;

describe("ramp", () => {
  it("chegaralar va chiziqli oraliq", () => {
    expect(ramp(0, 4, 20)).toBe(0);
    expect(ramp(4, 4, 20)).toBe(0);
    expect(ramp(12, 4, 20)).toBe(0.5);
    expect(ramp(20, 4, 20)).toBe(1);
    expect(ramp(99, 4, 20)).toBe(1);
    expect(ramp(Number.NaN, 0, 1)).toBe(0);
  });
});

describe("computeRisk", () => {
  it("ma'lumot yo'q → 0 ball, yashil, har omil izohi bor", () => {
    const r = computeRisk(empty, M);
    expect(r.score).toBe(0);
    expect(r.level).toBe("stable");
    expect(r.factors).toHaveLength(6);
    expect(r.factors.find((f) => f.key === "attendance")?.note).toMatch(/ma'lumot yo'q/);
    expect(r.reasons).toEqual([]);
  });

  it("hamma omil to'liq → 100, qizil, kritik", () => {
    const r = computeRisk(
      {
        unexcused30: 40,
        attendanceBasis: "delta30",
        debtSubjects: 5,
        gpaPrev: 4.2,
        gpaLast: 3.2,
        contract: { amount: 10_000_000, paid: 0 },
        accommodationCode: "14",
        accommodationFromErp: true,
        visits: { rejected: 1, norm: 2, counted: 0, elapsed: 0.5 },
      },
      M,
    );
    expect(r.score).toBe(100);
    expect(r.level).toBe("high");
    expect(r.critical).toBe(true);
    expect(r.reasons[0]).toMatch(/Davomat/);
    expect(r.factors.find((f) => f.key === "rent")?.note).toMatch(/ERP/);
  });

  it("og'irliklar bo'yicha ball: faqat davomat (30/100) yarmi → 15", () => {
    const r = computeRisk({ ...empty, unexcused30: 12, attendanceBasis: "delta30" }, M);
    expect(r.score).toBe(15);
    expect(r.factors.find((f) => f.key === "attendance")?.points).toBe(15);
  });

  it("og'irlik 0 bo'lgan omil hisobga olinmaydi; normallashtirish", () => {
    const m = { ...M, weights: { attendance: 0, debts: 1, gpaDrop: 0, contract: 0, rent: 1, visits: 0 } };
    const r = computeRisk({ ...empty, unexcused30: 999, attendanceBasis: "delta30", accommodationCode: "14" }, m);
    expect(r.score).toBe(50);
  });

  it("GPA o'sgan → 0; kontrakt to'langan → 0; grant (kontrakt yo'q) → izoh", () => {
    const r = computeRisk({ ...empty, gpaPrev: 3.5, gpaLast: 4.0, contract: { amount: 100, paid: 100 } }, M);
    expect(r.factors.find((f) => f.key === "gpaDrop")?.share).toBe(0);
    expect(r.factors.find((f) => f.key === "contract")?.share).toBe(0);
    expect(computeRisk(empty, M).factors.find((f) => f.key === "contract")?.note).toMatch(/kontrakt yo'q/);
  });

  it("tashrif normasi: chorak o'tgan qismiga nisbatan kechikish; rad etilgan → to'liq", () => {
    const lag = computeRisk({ ...empty, visits: { rejected: 0, norm: 2, counted: 0, elapsed: 0.5 } }, M);
    expect(lag.factors.find((f) => f.key === "visits")?.share).toBe(0.5);
    const ok = computeRisk({ ...empty, visits: { rejected: 0, norm: 2, counted: 2, elapsed: 1 } }, M);
    expect(ok.factors.find((f) => f.key === "visits")?.share).toBe(0);
    const rej = computeRisk({ ...empty, visits: { rejected: 1, norm: 1, counted: 0, elapsed: 0.1 } }, M);
    expect(rej.factors.find((f) => f.key === "visits")?.share).toBe(1);
  });

  it("zona chegaralari", () => {
    expect(zoneOfScore(34, M)).toBe("stable");
    expect(zoneOfScore(35, M)).toBe("medium");
    expect(zoneOfScore(60, M)).toBe("high");
  });
});

describe("unexcusedLast30", () => {
  const today = "2026-12-11";
  it("30 kunlik snapshot bor → farq", () => {
    const r = unexcusedLast30({ period: "2026:13", unexcused: 30 }, [{ day: "2026-11-10", period: "2026:13", unexcused: 18 }], today, 100);
    expect(r).toEqual({ value: 12, basis: "delta30", days: 30 });
  });
  it("semestr almashgan snapshot e'tiborsiz; tarix 7+ kun → 30 kunga keltiriladi", () => {
    const r = unexcusedLast30(
      { period: "2026:13", unexcused: 20 },
      [
        { day: "2026-11-01", period: "2025:12", unexcused: 90 },
        { day: "2026-12-01", period: "2026:13", unexcused: 10 },
      ],
      today,
      100,
    );
    expect(r.basis).toBe("partial");
    expect(r.days).toBe(10);
    expect(r.value).toBe(30);
  });
  it("tarix yo'q → semestr o'rtachasi; joriy yo'q → null", () => {
    expect(unexcusedLast30({ period: "x", unexcused: 60 }, [], today, 100)).toEqual({ value: 18, basis: "estimate", days: null });
    expect(unexcusedLast30(null, [], today, 100).value).toBeNull();
  });
  it("kamaygan (qayta hisoblangan) — manfiy emas", () => {
    expect(unexcusedLast30({ period: "p", unexcused: 5 }, [{ day: "2026-11-01", period: "p", unexcused: 9 }], today, 100).value).toBe(0);
  });
});

describe("model sozlamasi", () => {
  it("standart — yaroqli; avtomatik zona standart o'chiq", () => {
    expect(RiskModelSchema.safeParse(M).success).toBe(true);
    expect(M.autoZone).toBe(false);
  });
  it("noto'g'ri chegaralar rad etiladi", () => {
    expect(RiskModelSchema.safeParse({ ...M, zones: { yellow: 70, red: 60, critical: 90 } }).success).toBe(false);
    expect(RiskModelSchema.safeParse({ ...M, thresholds: { ...M.thresholds, debtSubjects: { low: 3, high: 1 } } }).success).toBe(false);
    expect(RiskModelSchema.safeParse({ ...M, weights: { attendance: 0, debts: 0, gpaDrop: 0, contract: 0, rent: 0, visits: 0 } }).success).toBe(false);
  });
  it("qisman/eski saqlangan qiymat standart bilan to'ldiriladi; buzuq → standart", () => {
    expect(resolveRiskModel({ zones: { yellow: 30 } }).zones).toEqual({ yellow: 30, red: 60, critical: 85 });
    expect(resolveRiskModel({ weights: { attendance: -5 } })).toEqual(M);
    expect(resolveRiskModel(null)).toEqual(M);
  });
});

describe("bildirishnoma (student.risk_red)", async () => {
  const { renderNotification, NOTIFY_TYPE_META, typesForRoles } = await import("@/server/notify/types");
  it("matn, havola va faqat tyutor roli", () => {
    const r = renderNotification("student.risk_red", { count: 3, names: ["A", "B", "C"], day: "2026-12-11" });
    expect(r.title).toMatch(/3 ta talabangiz qizil/);
    expect(r.link).toBe("/students?risk=red&sort=risk_desc");
    expect(NOTIFY_TYPE_META["student.risk_red"].roles).toEqual(["tutor"]);
    expect(typesForRoles(["tutor"])).toContain("student.risk_red");
  });
});
