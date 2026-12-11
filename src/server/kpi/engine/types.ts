/**
 * B3 · KPI dvigateli tiplari (ARCHITECTURE §7, A3 §3.2). Sof modul: hech narsa import qilmaydi.
 *
 *   computeKpi(input: KpiInput, model: KpiModelVersionDef, policy: KpiPolicy, opts?: ComputeKpiOptions): KpiResult
 *
 * Birliklar (muhim):
 *  - `KpiModelVersionDef` va `KpiPolicy` — DB/seed bilan bir xil **ball** birligida (number, ≤ 2 xona; masalan `max: 12`, `points: 7.5`).
 *    Loader (`kpi_*` jadvallari → def) hech narsa konvert qilmaydi.
 *  - `KpiResult` — **centi-butun** (`Centi`, 1 ball = 100): dvigatel ichki arifmetikasi va `kpi_results.result` jsonb.
 *  - API/UI — `KpiResultDto` (ball, 2 xona; D-40). Konvertor: `toKpiResultDto()` (`./dto.ts`).
 */

/** Butun son, 1 ball = 100 (`7.25` → `725`). */
export type Centi = number;

/** Ko'p tilli matn (§6: `jsonb {uz, ru?, en?}`). */
export type I18nText = { uz: string; ru?: string; en?: string };

export type KpiPart = "A" | "B";

/** Baholovchi rollar (§5.1 kodlari; to'liq ro'yxat B2 `rbac.ts` da). */
export type EvaluatorRole = "commission" | "leadership" | "prevention_inspector" | "dean" | (string & {});

/* ═════════════════════════ Model versiyasi ═════════════════════════ */

/** §7.2 mezon turlari (`kpi_criteria.kind`). */
export type CriterionKind = "auto_metric" | "range" | "manual_scale" | "boolean" | "quantity_capped" | "survey" | "competitive";

/** Oraliq (§7.2 `range`): kesishmaydi, bo'shliqsiz (nashr validatsiyasi). `from/to = null` — cheksiz. */
export type RangeDef = {
  from: number | null;
  to: number | null;
  fromIncl: boolean;
  toIncl: boolean;
} & ({ points: number } | { linearFrom: number; linearTo: number });

export type AutoMetricConfig = {
  /** `metric_defs.key` (masalan `visits.coverage_pct`). */
  metric: string;
  transform: "linear_to_threshold" | "ranges";
  /** `linear_to_threshold`: `p = max · min(1, v / threshold)`. */
  threshold?: number;
  /** `ranges`: `range` turi bilan bir xil. */
  ranges?: RangeDef[];
  /** Izoh uchun birlik. */
  unit?: "pct" | "count" | "hours" | "score";
};

export type RangeConfig = {
  /** Qiymat manbai — metrika kaliti (yoki tasdiqlangan dalil `value`). */
  metric?: string;
  ranges: RangeDef[];
  unit?: AutoMetricConfig["unit"];
};

export type ManualScaleConfig = {
  /** Qadam (0.5 yoki 1). Max — `CriterionDef.max`. */
  step: 0.5 | 1;
  /** Ixtiyoriy darajalar (masalan 0/3/6/8 + tavsif). */
  levels?: Array<{ score: number; label: I18nText }>;
};

export type BooleanConfig = { evidenceRequired: true };

export type QuantityCappedConfig = {
  perUnit: number;
  /** `cap ≤ max`. */
  cap: number;
  unit: I18nText;
};

export type SurveyConfig = {
  scaleMin: 1;
  scaleMax: 5;
  /** Kamida respondent (standart 5). */
  minRespondents: number;
  /** Kamida ulush (standart 0.30). */
  minShare: number;
};

/** Faqat B-blok (§7.2): `p = max · (1 − (rank−1)/(N−1))`, `computeKpiBatch` da. */
export type CompetitiveConfig = {
  metric: string;
  higherIsBetter: boolean;
};

export type CriterionConfigByKind = {
  auto_metric: AutoMetricConfig;
  range: RangeConfig;
  manual_scale: ManualScaleConfig;
  boolean: BooleanConfig;
  quantity_capped: QuantityCappedConfig;
  survey: SurveyConfig;
  competitive: CompetitiveConfig;
};

/**
 * D-123: davr (chorak) bajarish normasi — `kpi_period_norms.norm`. Nashr qilingan modelni o'zgartirmaydi; loader davr
 * normasini mezonga `norm` sifatida qo'shadi. Max ball normada yo'q (nizom bo'yicha qat'iy).
 *  - `proportional`: ball = max · min(1, qiymat / target) (normaga yetsa to'liq);
 *  - `steps`: pog'onali — qiymat ≥ `min` bo'lgan eng yuqori pog'ona bali (≤ max), hech biri → 0;
 *  - `boolean`: qiymat ≥ target → max, aks holda 0 (ha/yo'q);
 *  - `per_unit`: min(cap, qiymat · perUnit) (quantity_capped; cap ≤ max).
 * Qo'llanadi: auto_metric (metrika qiymati), quantity_capped (tasdiqlangan miqdor), range (qiymat). manual_scale/boolean —
 * dvigatel ballini o'zgartirmaydi (komissiyaga ko'rsatiladi, tavsiya ball), survey/competitive — qo'llanmaydi.
 */
export type CriterionNorm = {
  /** Kerakli ko'rsatkich (son yoki %). `null` — faqat qoida (per_unit). */
  target: number | null;
  unit: "count" | "pct";
  /** Birlik nomi (masalan "tadbir"). */
  unitLabel?: string;
  rule: "proportional" | "steps" | "boolean" | "per_unit";
  steps?: Array<{ min: number; points: number }>;
  perUnit?: number;
  cap?: number;
  /** manual_scale: komissiya oynasida tavsiya ball ko'rsatilsinmi. */
  suggest?: boolean;
  note?: string;
};

type CriterionBase = {
  /** Versiya ichida unikal (masalan `1.1`, `V.c`). */
  code: string;
  name: I18nText;
  /** Ball (≤ 2 xona). Σ criterion.max (blok) = block.max. */
  max: number;
  evaluatorRole?: EvaluatorRole | null;
  evidenceRequired: boolean;
  frequency: "quarter" | "year";
  /** Faqat B-blok: og'irlik `w_j`. */
  weight?: number;
  visibleToTutor: boolean;
  /** "Hisob:" shabloni (§7.9): `{value},{num},{den},{pct},{points},{max},{threshold},{range}`. */
  explain?: I18nText;
  sortOrder: number;
  /** D-123: davr normasi (bo'lsa config o'rniga ishlatiladi). */
  norm?: CriterionNorm;
};

export type CriterionDef = {
  [K in CriterionKind]: CriterionBase & { kind: K; config: CriterionConfigByKind[K] };
}[CriterionKind];

export type BlockDef = {
  code: string;
  name: I18nText;
  /** Ball. A-modelda Σ block.max = 100. */
  max: number;
  evaluatorRole: EvaluatorRole | null;
  sortOrder: number;
  criteria: CriterionDef[];
};

/** Toifa (§7.7) — pastki chegara `≥` semantikasi. */
export type ScaleDef = {
  /** `excellent|good|satisfactory|unsatisfactory` (501), `high|effective|satisfactory|unsatisfactory` (656). */
  code: string;
  name: I18nText;
  /** `A ≥ minScore` (ball). Eng pastki toifa — 0. */
  minScore: number;
  /** Ustama chegarasi (%), `null` — "ichki qaror". */
  bonusCapPct: number | null;
  color?: string;
  sortOrder: number;
};

export type KpiFlagKey = "falseData" | "seriousOffense" | "studentWinners";
export type CompareOp = ">" | ">=" | "=" | "!=" | "<" | "<=";

/** Chegaraviy talab (§7.6) — buzilsa toifa majburan eng past. */
export type ThresholdDef = {
  code: "no_serious_offense" | "min_visit_coverage" | (string & {});
  source: { type: "metric"; key: string } | { type: "flag"; key: KpiFlagKey };
  op: CompareOp;
  value: number | boolean;
  effect: "force_lowest_category";
  explain?: I18nText;
};

/** Modifikator sharti (§7.4). */
export type ModifierCondition =
  | { type: "always" }
  | { type: "student_count_below"; value: number }
  | { type: "student_count_above"; value: number }
  | { type: "flag"; flag: Exclude<KpiFlagKey, "studentWinners"> }
  | { type: "flag_count_at_least"; flag: "studentWinners"; value: number; perUnit?: boolean; maxTimes?: number };

/** Modifikator — versiyada tartiblangan (`orderNo`), A ga qo'llanadi. `cap` — qiymati `policy.cap` dan. */
export type ModifierDef = {
  code: "load_coef" | "over_norm" | "student_winner" | "cap" | "false_data" | (string & {});
  kind: "mul" | "add" | "cap";
  /** mul: koeffitsient (0.95); add: ball (15); cap: e'tiborsiz. */
  value: number;
  condition: ModifierCondition;
  orderNo: number;
  requiresEvidence: boolean;
  explain?: I18nText;
};

export type KpiModelVersionDef = {
  /** `kpi_model_versions.id`. */
  id: string;
  /** `otfiv501 | vm656 | internal_b`. */
  modelCode: string;
  part: KpiPart;
  versionNo: number;
  status: "draft" | "published" | "archived";
  /** A: 100. */
  totalMax: number;
  blocks: BlockDef[];
  /** Faqat A (B toifaga ta'sir qilmaydi). */
  scales: ScaleDef[];
  thresholds: ThresholdDef[];
  modifiers: ModifierDef[];
  /** Tyutor yuklama me'yori (§6 tutors.norm_min/max standarti). */
  loadNorm: { min: number; max: number };
  /** `kpi_model_versions.model_hash` (nashrda hisoblanadi). */
  modelHash?: string;
  /**
   * Faqat B (ish beruvchi): `sum` — D-123, B = Σ blok bali (jami aniq 100); `weighted` (standart, eski) — B = 100·Σ(w·s)/Σw.
   */
  bScoring?: "sum" | "weighted";
};

/* ═════════════════════════ Siyosat ═════════════════════════ */

export type KpiCapPolicy =
  | { mode: "clamp"; limit: 100 }
  | { mode: "clamp_custom"; limit: number }
  | { mode: "allow_over" };

export type KpiPolicy = {
  /** §7.5 (standart `clamp 100`, Q-04). */
  cap: KpiCapPolicy;
  /** §7.2: `zero` (standart), `pending`, `renormalize` (faqat B). */
  missing: "zero" | "pending" | "renormalize";
  /** §7.7: A = 0 / hech qanday ma'lumot yo'q → `not_evaluated` (standart, Q-06) yoki `unsatisfactory`. */
  zero: "not_evaluated" | "unsatisfactory";
  /** §7.8 (`kpi_weight_sets`): wA + wB = 1. B-model yo'q → `{wA:1, wB:0}`. */
  weights: { wA: number; wB: number; weightSetId?: string | null };
  /** Izoh tili (standart `uz`). */
  locale?: "uz" | "ru";
};

export const DEFAULT_KPI_POLICY: Readonly<KpiPolicy> = Object.freeze({
  cap: { mode: "clamp", limit: 100 } as const,
  missing: "zero",
  zero: "not_evaluated",
  weights: { wA: 1, wB: 0 },
  locale: "uz",
});

/* ═════════════════════════ Kirish ═════════════════════════ */

/** Kirish — `kpi_input_snapshots.input` (B1 `buildMetrics` + servis: manual/evidence/flags). Faqat JSON-qiymatlar (hash uchun). */
export type KpiInput = {
  tutorId: string;
  periodId: string;
  /** Biriktirilgan talabalar soni (davr ochilganda qotirilgan, `kpi_participants.student_count`). */
  studentCount: number;
  /** Avtomatik metrikalar: `metric_defs.key` → qiymat (`null` = ma'lumot yo'q). */
  metrics: Record<string, number | null>;
  /** Izoh uchun surat/maxraj (masalan qamrov 111/132). */
  metricDetails?: Record<string, { num?: number; den?: number; note?: string }>;
  /** Tasdiqlangan qo'lda ballar (manual_scale): mezon kodi → ball. */
  manual: Record<string, { score: number; reviewerId: string; decidedAt?: string } | undefined>;
  /** Tasdiqlangan dalillar: mezon kodi → holat (boolean/quantity_capped/range). */
  evidence: Record<string, { approved: boolean; quantity?: number; value?: number } | undefined>;
  /** So'rovnoma natijalari: mezon kodi → agregat (anonim, §12). */
  survey: Record<string, { respondents: number; eligible: number; mean: number | null } | undefined>;
  /** Dispute → override (§8.1): mezon kodi → komissiya qo'ygan ball. */
  overrides?: Record<string, { score: number; reviewerId: string } | undefined>;
  /** Tasdiqlangan `kpi_flags` (§6 #45). */
  flags: {
    falseData: boolean;
    seriousOffense: boolean;
    studentWinners: number;
    /**
     * 501 §12: `over_norm` faqat Ishchi komissiya qarori bilan (NORMATIVE-SPEC §5.1). `false` — tasdiq yo'q → qo'llanmaydi;
     * `undefined` — eski xulq (faqat talabalar soni sharti; golden fiksturalar).
     */
    overNormConfirmed?: boolean;
  };
  /** B-blok mezonlari xom qiymatlari (mezon kodi → qiymat; `competitive` uchun ham). */
  bBlock?: Record<string, number | null>;
};

/* ═════════════════════════ Natija ═════════════════════════ */

export type CriterionStatus = "ok" | "missing" | "pending";
/** `kpi_scores.source`. */
export type ScoreSource = "auto" | "approved" | "override" | "none";

export type CriterionResult = {
  code: string;
  blockCode: string;
  kind: CriterionKind;
  name: I18nText;
  max: Centi;
  /** `null` — `pending` (natija provisional). */
  points: Centi | null;
  status: CriterionStatus;
  source: ScoreSource;
  rawValue: number | null;
  numerator?: number;
  denominator?: number;
  evaluatorRole: EvaluatorRole | null;
  /** "Hisob: …" (policy.locale tilida). */
  explanation: string;
  /** D-123: davr normasi bo'lsa — "kerak X · bajarildi Y". */
  norm?: { target: number | null; unit: "count" | "pct"; unitLabel?: string; rule: CriterionNorm["rule"]; actual: number | null };
};

export type BlockResult = {
  code: string;
  name: I18nText;
  max: Centi;
  /** min(Σ mezon, block.max). */
  points: Centi;
  evaluatorRole: EvaluatorRole | null;
};

export type ModifierResult = {
  code: string;
  kind: "mul" | "add" | "cap";
  value: number;
  applied: boolean;
  before: Centi;
  after: Centi;
  explanation: string;
};

export type ThresholdResult = {
  code: string;
  passed: boolean;
  actual: number | boolean | null;
  explanation: string;
};

export type CategoryResult = {
  /** Toifa kodi yoki `not_evaluated`. `null` — pending (toifa berilmaydi). */
  code: string | null;
  label: I18nText | null;
  /** Ustama chegarasi (%) — aniq foiz `incentives` da inson qarori (≤ cap). */
  bonusCapPercent: number | null;
  /** Chegaraviy talab buzilgani uchun majburiy eng past toifa. */
  forced: boolean;
};

export type KpiResult = {
  engineVersion: string;
  modelVersionId: string;
  modelCode: string;
  /** `sha256(canonicalJson(input))`. */
  inputHash: string;
  modelHash: string;
  /** `pending` — `policy.missing=pending` da yetishmayotgan ma'lumot bor (toifa yo'q). */
  completeness: "complete" | "pending";
  criteria: CriterionResult[];
  blocks: BlockResult[];
  /** Modifikatorlardan oldin (Σ blok). */
  rawA: Centi;
  modifiers: ModifierResult[];
  /** Cap va jarimadan keyingi A (≥ 0). */
  A: Centi;
  /** Cap kesgan qism (UI: "+10.70 chegaradan ortiq"). */
  overflow: Centi;
  thresholds: ThresholdResult[];
  category: CategoryResult;
  /** B-model yo'q → `null`. */
  B: Centi | null;
  bModelVersionId: string | null;
  /** D-123: ish beruvchi (B) mezonlari va bloklari natijasi (B-model bo'lsa). */
  bCriteria?: CriterionResult[];
  bBlocks?: BlockResult[];
  weights: { wA: number; wB: number };
  /** round2(A·wA + B·wB); B yo'q → A. */
  total: Centi;
  warnings: string[];
};

/* ═════════════════════════ API ko'rinishi (D-40: ball, 2 xona) ═════════════════════════ */

export type CriterionResultDto = Omit<CriterionResult, "max" | "points"> & { max: number; points: number | null };
export type BlockResultDto = Omit<BlockResult, "max" | "points"> & { max: number; points: number };
export type ModifierResultDto = Omit<ModifierResult, "before" | "after"> & { before: number; after: number };

/** `GET /api/v1/kpi/results/:tutorId` javobi (F3 "Tyutor KPI tahlili" paneli). */
export type KpiResultDto = Omit<KpiResult, "criteria" | "blocks" | "modifiers" | "rawA" | "A" | "overflow" | "B" | "total" | "bCriteria" | "bBlocks"> & {
  criteria: CriterionResultDto[];
  blocks: BlockResultDto[];
  bCriteria?: CriterionResultDto[];
  bBlocks?: BlockResultDto[];
  modifiers: ModifierResultDto[];
  rawA: number;
  A: number;
  overflow: number;
  B: number | null;
  total: number;
};

/* ═════════════════════════ Funksiya shartnomalari (Sprint 2) ═════════════════════════ */

export type ComputeKpiOptions = {
  /** B-blok modeli (part B) — davrning `b_version_id`. */
  bModel?: KpiModelVersionDef | null;
};

export type ComputeKpiFn = (input: KpiInput, model: KpiModelVersionDef, policy: KpiPolicy, opts?: ComputeKpiOptions) => KpiResult;

/** `competitive` mezonlar uchun (tyutorlararo o'rin) — bir davrdagi barcha kirishlar. */
export type ComputeKpiBatchFn = (
  inputs: readonly KpiInput[],
  model: KpiModelVersionDef,
  policy: KpiPolicy,
  opts?: ComputeKpiOptions,
) => KpiResult[];

/** Nashr validatsiyasi (§7.3): Σ blockMax = 100, Σ criterionMax(blok) = blockMax, kodlar unikal, oraliqlar to'liq. */
export type ModelValidationIssue = { path: string; code: string; message: string };
export type ValidateModelFn = (model: KpiModelVersionDef) => ModelValidationIssue[];
