/**
 * B3 · Namuna `KpiResult` (VM 656, golden misol 1: 132 talaba, rawA 79.72 → "samarali", §7.9).
 * F3 "Tyutor KPI tahlili" paneli prototipi uchun: `toKpiResultDto(SAMPLE_RESULT_656)` → API shakli.
 * Bu golden test EMAS (golden testlar Sprint 2 da `*.json` bilan) — faqat shakl namunasi; ballar yig'indisi izchil.
 */
import type { CriterionResult, KpiResult } from "../types";

type C = Omit<CriterionResult, "status" | "source" | "kind" | "evaluatorRole"> &
  Partial<Pick<CriterionResult, "status" | "source" | "kind" | "evaluatorRole">>;

const c = (x: C): CriterionResult => ({ status: "ok", source: "auto", kind: "auto_metric", evaluatorRole: null, ...x });

const criteria: CriterionResult[] = [
  c({ code: "1.1", blockCode: "1", name: { uz: "Tashrif qamrovi" }, max: 1200, points: 1200, rawValue: 84, numerator: 111, denominator: 132,
      explanation: "Hisob: Qamrov 84% — 111/132 talabaga tashrif; 80%+ maksimal ball → 12/12" }),
  c({ code: "1.2", blockCode: "1", name: { uz: "Ma'naviyat darslari" }, max: 700, points: 583, rawValue: 83.3, numerator: 10, denominator: 12,
      explanation: "Hisob: 10/12 dars o'tkazilgan (83%) → 5.83/7" }),
  c({ code: "1.3", blockCode: "1", kind: "survey", name: { uz: "Talabalar so'rovi" }, max: 600, points: 495, rawValue: 4.3, numerator: 41, denominator: 132,
      explanation: "Hisob: So'rovnoma: 4.30/5, 41/132 talaba (31%) → 4.95/6" }),
  c({ code: "2.1", blockCode: "2", kind: "range", name: { uz: "Davomat" }, max: 900, points: 700, rawValue: 91,
      explanation: "Hisob: Davomat 91% — [90; 95) oralig'i → 7/9" }),
  c({ code: "2.2", blockCode: "2", kind: "range", name: { uz: "O'zlashtirish" }, max: 900, points: 500, rawValue: 84,
      explanation: "Hisob: O'zlashtirish 84% — [80; 90) oralig'i → 5/9" }),
  c({ code: "2.3", blockCode: "2", name: { uz: "Ijtimoiy faollik" }, max: 700, points: 560, rawValue: 80, numerator: 106, denominator: 132,
      explanation: "Hisob: Ijtimoiy faollik qamrovi 80% → 5.60/7" }),
  c({ code: "3.1", blockCode: "3", kind: "manual_scale", source: "approved", evaluatorRole: "leadership", name: { uz: "Ijtimoiy-psixologik muhit" },
      max: 800, points: 600, rawValue: 6, explanation: "Hisob: Rahbariyat bo'limi bahosi: 6/8" }),
  c({ code: "3.2", blockCode: "3", kind: "manual_scale", source: "approved", evaluatorRole: "leadership", name: { uz: "Tadbir va tashriflar" },
      max: 700, points: 500, rawValue: 5, explanation: "Hisob: Rahbariyat bo'limi bahosi: 5/7" }),
  c({ code: "3.3", blockCode: "3", kind: "boolean", source: "approved", evaluatorRole: "leadership", name: { uz: "Yillik hisobot" },
      max: 500, points: 500, rawValue: 1, explanation: "Hisob: Yillik hisobot topshirilgan va tasdiqlangan — 5/5" }),
  c({ code: "4.1", blockCode: "4", kind: "manual_scale", source: "approved", evaluatorRole: "prevention_inspector", name: { uz: "Huquqbuzarlikning oldini olish" },
      max: 900, points: 700, rawValue: 7, explanation: "Hisob: Profilaktika inspektori bahosi: 7/9" }),
  c({ code: "4.2", blockCode: "4", kind: "quantity_capped", source: "approved", evaluatorRole: "prevention_inspector", name: { uz: "Hamkorlik tadbirlari" },
      max: 600, points: 400, rawValue: 2, explanation: "Hisob: 2 ta tadbir × 2 ball = 4; chegara 6 → 4/6" }),
  c({ code: "5.1", blockCode: "5", name: { uz: "Malaka oshirish" }, max: 800, points: 634, rawValue: 57, numerator: 57, denominator: 72,
      explanation: "Hisob: Malaka oshirish 57/72 soat (79%) → 6.34/8" }),
  c({ code: "5.2", blockCode: "5", name: { uz: "Tizimdan foydalanish" }, max: 700, points: 600, rawValue: 86,
      explanation: "Hisob: Tizim faolligi 86% → 6/7" }),
];

export const SAMPLE_RESULT_656: KpiResult = {
  engineVersion: "0.1.0",
  modelVersionId: "00000000-0000-4000-8000-000000000656",
  modelCode: "vm656",
  inputHash: "sample-input-hash",
  modelHash: "sample-model-hash",
  completeness: "complete",
  criteria,
  blocks: [
    { code: "1", name: { uz: "Qamrov, ma'naviyat darslari, talabalar bahosi" }, max: 2500, points: 2278, evaluatorRole: null },
    { code: "2", name: { uz: "Talabalar natijalari dinamikasi" }, max: 2500, points: 1760, evaluatorRole: null },
    { code: "3", name: { uz: "Ijtimoiy-psixologik muhit" }, max: 2000, points: 1600, evaluatorRole: "leadership" },
    { code: "4", name: { uz: "Profilaktika" }, max: 1500, points: 1100, evaluatorRole: "prevention_inspector" },
    { code: "5", name: { uz: "Malaka oshirish va tizim faolligi" }, max: 1500, points: 1234, evaluatorRole: null },
  ],
  rawA: 7972,
  modifiers: [
    { code: "load_coef", kind: "mul", value: 0.95, applied: false, before: 7972, after: 7972,
      explanation: "Yuklama koeffitsienti qo'llanmadi: 132 talaba (me'yor 120–150)" },
    { code: "cap", kind: "cap", value: 100, applied: false, before: 7972, after: 7972, explanation: "Chegara 100 — oshmagan" },
  ],
  A: 7972,
  overflow: 0,
  thresholds: [
    { code: "no_serious_offense", passed: true, actual: false, explanation: "Og'ir huquqbuzarlik qayd etilmagan" },
    { code: "min_visit_coverage", passed: true, actual: 84, explanation: "Tashrif qamrovi 84% (>10%)" },
  ],
  category: { code: "effective", label: { uz: "Samarali" }, bonusCapPercent: null, forced: false },
  B: null,
  bModelVersionId: null,
  weights: { wA: 1, wB: 0 },
  total: 7972,
  warnings: [],
};
