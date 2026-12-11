/**
 * K1 · KPI konfiguratsiyasi (o'qish): davrlar va model versiyasi → dvigatel `KpiModelVersionDef`.
 * Jadvallar — `src/db/schema/kpi.ts` (K2 yozadi). Hech narsa konvert qilinmaydi (ball birligi).
 * Sozlanmagan holat: davr yo'q / davrda A-versiya yo'q / versiyada blok yo'q → `KpiSetupState` (UI "Sozlanmagan").
 */
import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../../db/client";
import {
  kpiBlocks,
  kpiCriteria,
  kpiModels,
  kpiModelVersions,
  kpiModifierDefs,
  kpiPeriods,
  kpiScales,
  kpiThresholds,
  kpiWeightSets,
  type KpiPeriodStatus,
} from "../../db/schema/kpi";
import { DEFAULT_KPI_POLICY, type CriterionDef, type KpiModelVersionDef, type KpiPolicy, type ModifierDef, type ThresholdDef } from "./engine";

export type KpiPeriodDto = {
  id: string;
  name: string;
  kind: string;
  startsOn: string;
  endsOn: string;
  submitDeadline: string | null;
  status: KpiPeriodStatus;
  aVersionId: string | null;
  bVersionId: string | null;
  weightSetId: string | null;
  closedAt: string | null;
};

export type KpiSetupState =
  | { ok: true; period: KpiPeriodDto; periods: KpiPeriodDto[] }
  | { ok: false; reason: "no_period" | "no_model"; message: string; periods: KpiPeriodDto[]; period: KpiPeriodDto | null };

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function toPeriod(r: typeof kpiPeriods.$inferSelect): KpiPeriodDto {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    startsOn: r.startsOn,
    endsOn: r.endsOn,
    submitDeadline: iso(r.submitDeadline),
    status: r.status as KpiPeriodStatus,
    aVersionId: r.aVersionId,
    bVersionId: r.bVersionId,
    weightSetId: r.weightSetId,
    closedAt: iso(r.closedAt),
  };
}

/** `draft` dan tashqari barcha davrlar (yangi → eski). */
export async function listPeriods(): Promise<KpiPeriodDto[]> {
  const rows = await db
    .select()
    .from(kpiPeriods)
    .where(and(isNull(kpiPeriods.deletedAt), sql`${kpiPeriods.status} <> 'draft'`))
    .orderBy(desc(kpiPeriods.startsOn), asc(kpiPeriods.name));
  return rows.map(toPeriod);
}

/** Tanlangan davr: `periodId` (bo'lsa) → eng so'nggi `open`/`review` → oxirgi `closed`/`archived` (§0.3). */
export function pickPeriod(periods: KpiPeriodDto[], periodId?: string | null): KpiPeriodDto | null {
  if (periodId) {
    const p = periods.find((x) => x.id === periodId);
    if (p) return p;
  }
  return periods.find((p) => p.status === "open" || p.status === "review") ?? periods[0] ?? null;
}

/** Sahifalar uchun yagona kirish: davr va model sozlanganmi. */
export async function resolveKpiSetup(periodId?: string | null): Promise<KpiSetupState> {
  const periods = await listPeriods();
  const period = pickPeriod(periods, periodId);
  if (!period) return { ok: false, reason: "no_period", message: "KPI davri hali ochilmagan.", periods, period: null };
  if (!period.aVersionId) {
    return { ok: false, reason: "no_model", message: `"${period.name}" davriga A-blok modeli (vazirlik nizomi) biriktirilmagan.`, periods, period };
  }
  const [{ n }] = (await db
    .select({ n: sql<number>`count(*)::int` })
    .from(kpiBlocks)
    .where(eq(kpiBlocks.versionId, period.aVersionId))) as [{ n: number }];
  if (!n) return { ok: false, reason: "no_model", message: "Faol KPI modeli versiyasida bloklar/mezonlar yo'q.", periods, period };
  return { ok: true, period, periods };
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

/** Versiya → dvigatel modeli. Topilmasa `null`. */
export async function loadModelDef(versionId: string): Promise<KpiModelVersionDef | null> {
  const [v] = await db
    .select({ v: kpiModelVersions, code: kpiModels.code, part: kpiModels.part })
    .from(kpiModelVersions)
    .innerJoin(kpiModels, eq(kpiModels.id, kpiModelVersions.modelId))
    .where(eq(kpiModelVersions.id, versionId))
    .limit(1);
  if (!v) return null;
  const blocks = await db.select().from(kpiBlocks).where(eq(kpiBlocks.versionId, versionId)).orderBy(asc(kpiBlocks.sortOrder));
  const crit = blocks.length
    ? await db
        .select()
        .from(kpiCriteria)
        .where(inArray(kpiCriteria.blockId, blocks.map((b) => b.id)))
        .orderBy(asc(kpiCriteria.sortOrder))
    : [];
  const [scales, thresholds, modifiers] = await Promise.all([
    db.select().from(kpiScales).where(eq(kpiScales.versionId, versionId)).orderBy(asc(kpiScales.sortOrder)),
    db.select().from(kpiThresholds).where(eq(kpiThresholds.versionId, versionId)),
    db.select().from(kpiModifierDefs).where(eq(kpiModifierDefs.versionId, versionId)).orderBy(asc(kpiModifierDefs.orderNo)),
  ]);
  const norm = v.v.loadNorm ?? { min: 120, max: 150 };
  const bScoring = (v.v.policy as { bScoring?: unknown } | null)?.bScoring;
  return {
    id: v.v.id,
    modelCode: v.code,
    part: v.part === "B" ? "B" : "A",
    // D-123: B (ish beruvchi) — yangi versiyalar `sum` (100 ball), eski (migratsiya 0013) — `weighted`.
    ...(v.part === "B" ? { bScoring: bScoring === "sum" ? ("sum" as const) : ("weighted" as const) } : {}),
    versionNo: v.v.versionNo,
    status: v.v.status as KpiModelVersionDef["status"],
    totalMax: num(v.v.totalMax),
    loadNorm: { min: norm.min, max: norm.max },
    modelHash: v.v.modelHash ?? undefined,
    blocks: blocks.map((b) => ({
      code: b.code,
      name: b.name,
      max: num(b.maxScore),
      evaluatorRole: b.evaluatorRole,
      sortOrder: b.sortOrder,
      criteria: crit
        .filter((c) => c.blockId === b.id)
        .map(
          (c) =>
            ({
              code: c.code,
              name: c.name,
              max: num(c.maxScore),
              evaluatorRole: c.evaluatorRole ?? b.evaluatorRole,
              evidenceRequired: c.evidenceRequired,
              frequency: c.frequency === "year" ? "year" : "quarter",
              weight: c.weight === null ? undefined : num(c.weight),
              visibleToTutor: c.visibleToTutor,
              explain: c.explain ?? undefined,
              sortOrder: c.sortOrder,
              kind: c.kind,
              config: c.config,
            }) as unknown as CriterionDef,
        ),
    })),
    scales: scales.map((s) => ({
      code: s.code,
      name: s.name,
      minScore: num(s.minScore),
      bonusCapPct: s.bonusCapPct === null ? null : num(s.bonusCapPct),
      color: s.color ?? undefined,
      sortOrder: s.sortOrder,
    })),
    thresholds: thresholds.map(
      (t) => ({ code: t.code, source: t.source, op: t.op, value: t.value, effect: "force_lowest_category", explain: t.explain ?? undefined }) as unknown as ThresholdDef,
    ),
    modifiers: modifiers.map(
      (m) =>
        ({
          code: m.code,
          kind: m.kind,
          value: num(m.value),
          condition: m.condition,
          orderNo: m.orderNo,
          requiresEvidence: m.requiresEvidence,
          explain: m.explain ?? undefined,
        }) as unknown as ModifierDef,
    ),
  };
}

/** Versiya siyosati + davr og'irliklari → `KpiPolicy`. */
export async function loadPolicy(period: KpiPeriodDto): Promise<KpiPolicy> {
  let base: Partial<KpiPolicy> = {};
  if (period.aVersionId) {
    const [v] = await db.select({ policy: kpiModelVersions.policy }).from(kpiModelVersions).where(eq(kpiModelVersions.id, period.aVersionId)).limit(1);
    base = (v?.policy ?? {}) as Partial<KpiPolicy>;
  }
  let weights = { wA: 1, wB: 0, weightSetId: null as string | null };
  if (period.bVersionId && period.weightSetId) {
    const [w] = await db.select().from(kpiWeightSets).where(eq(kpiWeightSets.id, period.weightSetId)).limit(1);
    if (w) weights = { wA: num(w.wA), wB: num(w.wB), weightSetId: w.id };
  }
  return {
    cap: base.cap ?? DEFAULT_KPI_POLICY.cap,
    missing: base.missing ?? DEFAULT_KPI_POLICY.missing,
    zero: base.zero ?? DEFAULT_KPI_POLICY.zero,
    weights,
    locale: "uz",
  };
}

/** Mezon id ↔ kod xaritasi (A va B versiyalari). */
export type CriterionRow = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  kind: string;
  maxScore: number;
  config: Record<string, unknown>;
  evidenceRequired: boolean;
  visibleToTutor: boolean;
  evaluatorRole: string | null;
  blockCode: string;
  blockName: string;
  blockSort: number;
  sortOrder: number;
  part: "A" | "B";
};

export async function listCriteria(versionIds: { a: string | null; b: string | null }): Promise<CriterionRow[]> {
  const ids = [versionIds.a, versionIds.b].filter((x): x is string => !!x);
  if (!ids.length) return [];
  const rows = await db
    .select({ c: kpiCriteria, b: kpiBlocks })
    .from(kpiCriteria)
    .innerJoin(kpiBlocks, eq(kpiBlocks.id, kpiCriteria.blockId))
    .where(inArray(kpiBlocks.versionId, ids))
    .orderBy(asc(kpiBlocks.sortOrder), asc(kpiCriteria.sortOrder));
  return rows.map(({ c, b }) => ({
    id: c.id,
    code: c.code,
    name: c.name.uz,
    description: c.description,
    kind: c.kind,
    maxScore: num(c.maxScore),
    config: c.config,
    evidenceRequired: c.evidenceRequired,
    visibleToTutor: c.visibleToTutor,
    evaluatorRole: c.evaluatorRole ?? b.evaluatorRole,
    blockCode: b.code,
    blockName: b.name.uz,
    blockSort: b.sortOrder,
    sortOrder: c.sortOrder,
    part: b.versionId === versionIds.b ? "B" : "A",
  }));
}
