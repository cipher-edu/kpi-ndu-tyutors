/**
 * K1 · KPI natijalari: qayta hisob (dvigatel `computeKpiBatch`), ro'yxat, tafsilot, reyting.
 *
 * Kirish (`KpiInput`) — faqat real ma'lumot: avtomatik metrikalar (`./metrics`), tasdiqlangan dalillar (`kpi_submissions`),
 * tasdiqlangan flaglar (`kpi_flags`). Qatnashuvchilar — `kpi_participants` (davr ochilganda qotirilgan); bo'lmasa joriy
 * faol `tutors.kpi_participant` (UI buni ochiq aytadi).
 * Reyting tartibi (§0.8, ARCH §7.8): `total DESC, score_a DESC, raw_a DESC, full_name ASC` — server; teng uchlik → bir xil o'rin ("=").
 */
import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { kpiParticipants, kpiPeriods } from "../../db/schema/kpi";
import { kpiFlags, kpiSubmissions, type KpiFlagKind } from "../../db/schema/kpi-evidence";
import { FLAG_LABELS } from "./flags";
import { departments } from "../../db/schema/org";
import { employees, tutors } from "../../db/schema/people";
import { kpiResultDiffs, kpiResults, kpiScores } from "../../db/schema/rating";
import { ForbiddenError, NotFoundError } from "../http/errors";
import { assertUuid, audit, type Actor, type RequestMeta } from "../http/service";
import { hasPermission, requirePermission, resolveScope, scopeWhere } from "../rbac";
import { isFeatureEnabled } from "../settings";
import { centiToPoints, computeKpiBatch, ENGINE_VERSION, toKpiResultDto, type CriterionNorm, type KpiInput, type KpiModelVersionDef, type KpiResult, type KpiResultDto } from "./engine";
import { applyVisitNormOverrides, buildMetrics, optionalMetricsUsed } from "./metrics";
import { getVisitNormSettings } from "../visits/norms";
import { listCriteria, loadModelDef, loadPolicy, resolveKpiSetup, type KpiPeriodDto } from "./model";
import { loadPeriodNorms } from "./norms";
import { applyPeriodNorms, effectiveModelHash } from "./norms-apply";
import type { KpiFlagView, KpiPanelContext } from "../../components/kpi/types";

/* ═════════════════════ Qayta hisob ═════════════════════ */

type Participant = { tutorId: string; studentCount: number | null };

async function participantsOf(periodId: string): Promise<{ list: Participant[]; frozen: boolean }> {
  const rows = await db
    .select({ tutorId: kpiParticipants.tutorId, studentCount: kpiParticipants.studentCount })
    .from(kpiParticipants)
    .where(and(eq(kpiParticipants.periodId, periodId), eq(kpiParticipants.included, true)));
  if (rows.length) return { list: rows, frozen: true };
  const t = await db.select({ tutorId: tutors.id }).from(tutors).where(and(eq(tutors.active, true), eq(tutors.kpiParticipant, true)));
  return { list: t.map((x) => ({ tutorId: x.tutorId, studentCount: null })), frozen: false };
}

async function buildInputs(period: typeof kpiPeriods.$inferSelect, parts: Participant[]): Promise<KpiInput[]> {
  const ids = parts.map((p) => p.tutorId);
  const [metrics, subs, flags, crit] = await Promise.all([
    // D-126: ixtiyoriy metrikalar faqat model mezoni so'rasa (faol model kirish xeshi o'zgarmaydi).
    listCriteria({ a: period.aVersionId, b: period.bVersionId }).then((cs) => buildMetrics(ids, period.startsOn, period.endsOn, { optional: optionalMetricsUsed(cs) })),
    ids.length
      ? db
          .select()
          .from(kpiSubmissions)
          .where(and(eq(kpiSubmissions.periodId, period.id), inArray(kpiSubmissions.tutorId, ids), isNull(kpiSubmissions.deletedAt), inArray(kpiSubmissions.status, ["approved", "rejected"])))
      : Promise.resolve([]),
    ids.length
      ? db
          .select()
          .from(kpiFlags)
          .where(and(eq(kpiFlags.periodId, period.id), eq(kpiFlags.status, "confirmed"), isNull(kpiFlags.deletedAt)))
      : Promise.resolve([]),
    listCriteria({ a: period.aVersionId, b: period.bVersionId }),
  ]);
  // So'rovnoma agregatlari (K2 `surveyAggregates`, k-anonim). Jadval/so'rovnoma yo'q → bo'sh (mezon "ma'lumot yo'q").
  const survey: Record<string, { respondents: number; eligible: number; mean: number | null }> = crit.some((c) => c.kind === "survey")
    ? await import("./manage/surveys").then((m) => m.surveyAggregates(period.id)).catch(() => ({}))
    : {};
  const cById = new Map(crit.map((c) => [c.id, c]));
  return parts.map((p) => {
    const m = metrics.get(p.tutorId) ?? { studentCount: 0, metrics: {}, details: {} };
    const input: KpiInput = {
      tutorId: p.tutorId,
      periodId: period.id,
      studentCount: p.studentCount ?? m.studentCount,
      metrics: m.metrics,
      metricDetails: m.details,
      manual: {},
      evidence: {},
      survey: {},
      overrides: {},
      flags: { falseData: false, seriousOffense: false, studentWinners: 0, overNormConfirmed: false },
    };
    for (const c of crit) {
      if (c.kind !== "survey") continue;
      const agg = survey[p.tutorId];
      if (agg) input.survey[c.code] = agg;
    }
    // D-123: e'tiroz (davr ichidagi `dispute` va yakuniydan keyingi `appeal`) qanoatlantirilsa — override; appeal ustun (keyinroq).
    const mine = subs.filter((s) => s.tutorId === p.tutorId).sort((a, b) => (a.type === "appeal" ? 1 : 0) - (b.type === "appeal" ? 1 : 0));
    for (const s of mine) {
      const c = cById.get(s.criterionId);
      if (!c) continue;
      const approved = s.status === "approved";
      if (s.type === "dispute" || s.type === "appeal") {
        if (approved && s.approvedScore !== null) input.overrides![c.code] = { score: Number(s.approvedScore), reviewerId: s.reviewerId ?? "" };
        continue;
      }
      if (c.kind === "manual_scale") {
        input.manual[c.code] = approved && s.approvedScore !== null ? { score: Number(s.approvedScore), reviewerId: s.reviewerId ?? "" } : { score: 0, reviewerId: s.reviewerId ?? "" };
      } else {
        input.evidence[c.code] = {
          approved,
          quantity: s.approvedQuantity ?? undefined,
          value: s.approvedScore !== null ? Number(s.approvedScore) : s.claimedValue !== null ? Number(s.claimedValue) : undefined,
        };
      }
    }
    for (const f of flags) {
      if (f.tutorId !== p.tutorId) continue;
      if (f.flag === "false_data") input.flags.falseData = true;
      if (f.flag === "serious_offense") input.flags.seriousOffense = true;
      if (f.flag === "student_winner") input.flags.studentWinners += f.value;
      if (f.flag === "over_norm") input.flags.overNormConfirmed = true;
    }
    return input;
  });
}

async function persist(
  period: typeof kpiPeriods.$inferSelect,
  results: { tutorId: string; r: KpiResult; input?: KpiInput }[],
  model: KpiModelVersionDef,
  bModel: KpiModelVersionDef | null,
  opts: { allowFinal?: boolean } = {},
): Promise<number> {
  let changed = 0;
  const existing = results.length
    ? await db
        .select({ tutorId: kpiResults.tutorId, inputHash: kpiResults.inputHash, modelHash: kpiResults.modelHash, engineVersion: kpiResults.engineVersion, total: kpiResults.total, status: kpiResults.status })
        .from(kpiResults)
        .where(and(eq(kpiResults.periodId, period.id), inArray(kpiResults.tutorId, results.map((x) => x.tutorId))))
    : [];
  const ex = new Map(existing.map((e) => [e.tutorId, e]));
  const final = period.status === "closed" || period.status === "archived";
  for (const { tutorId, r, input } of results) {
    const old = ex.get(tutorId);
    if (old?.status === "final" && !opts.allowFinal) continue; // yakuniy natija qayta hisobda o'zgarmaydi (faqat e'tiroz qarori — D-123)
    if (old && old.inputHash === r.inputHash && old.modelHash === r.modelHash && old.engineVersion === r.engineVersion) continue;
    const blockScores: Record<string, number> = {};
    for (const b of r.blocks) blockScores[b.code] = centiToPoints(b.points);
    const row = {
      periodId: period.id,
      tutorId,
      scoreA: centiToPoints(r.A),
      rawA: centiToPoints(r.rawA),
      overflow: centiToPoints(r.overflow),
      scoreB: r.B === null ? null : centiToPoints(r.B),
      total: centiToPoints(r.total),
      categoryCode: r.category.code,
      categoryForced: r.category.forced,
      bonusCapPct: r.category.bonusCapPercent,
      thresholdsFailed: r.thresholds.filter((t) => !t.passed).map((t) => t.code),
      blockScores,
      result: r as unknown as Record<string, unknown>,
      ...(input ? { input: input as unknown as Record<string, unknown> } : {}),
      inputHash: r.inputHash,
      modelHash: r.modelHash,
      engineVersion: r.engineVersion,
      status: final || old?.status === "final" ? "final" : "provisional",
      updatedAt: new Date(),
    };
    await db
      .insert(kpiResults)
      .values(row)
      .onConflictDoUpdate({ target: [kpiResults.periodId, kpiResults.tutorId], set: row });
    if (old && Number(old.total) !== row.total) {
      await db.insert(kpiResultDiffs).values({ periodId: period.id, tutorId, oldEngineVersion: old.engineVersion, newEngineVersion: r.engineVersion, oldTotal: Number(old.total), newTotal: row.total });
    }
    await db.delete(kpiScores).where(and(eq(kpiScores.periodId, period.id), eq(kpiScores.tutorId, tutorId)));
    // D-123: ish beruvchi (B) mezonlari ham alohida qatorlar (part = B).
    const scored = [...r.criteria.map((c) => ({ c, part: "A" as const })), ...(r.bCriteria ?? []).map((c) => ({ c, part: "B" as const }))];
    if (scored.length) {
      await db.insert(kpiScores).values(
        scored.map(({ c, part }) => ({
          periodId: period.id,
          tutorId,
          criterionCode: c.code,
          blockCode: c.blockCode,
          part,
          rawValue: c.rawValue,
          numerator: c.numerator ?? null,
          denominator: c.denominator ?? null,
          score: c.points === null ? null : centiToPoints(c.points),
          status: c.status,
          explain: c.explanation.slice(0, 1000),
          source: c.source,
        })),
      );
    }
    changed++;
  }
  return changed;
}

/**
 * Davr (yoki uning bir qismi) bo'yicha qayta hisob. Model sozlanmagan → 0.
 * D-123: davr normalari (`kpi_period_norms`) modelga qo'shiladi (DB modeli o'zgarmaydi); `appeal` — yakuniy natijani ham yangilaydi
 * va saqlangan kirish (`kpi_results.input`) ishlatiladi (yopilgan davrda faqat e'tiroz override'i o'zgaradi).
 */
export async function recalcTutors(periodId: string, onlyTutors?: string[], opts: { appeal?: boolean } = {}): Promise<{ computed: number; changed: number; frozen: boolean }> {
  const [period] = await db.select().from(kpiPeriods).where(eq(kpiPeriods.id, periodId)).limit(1);
  if (!period || !period.aVersionId) return { computed: 0, changed: 0, frozen: false };
  const [model0, bModel0] = await Promise.all([loadModelDef(period.aVersionId), period.bVersionId ? loadModelDef(period.bVersionId) : Promise.resolve(null)]);
  if (!model0 || !model0.blocks.length) return { computed: 0, changed: 0, frozen: false };
  // D-120: tashrif normasi mezoni — admin to'liq ball chegarasi va izoh (DB modeli o'zgarmaydi).
  const { fullThresholdPct } = await getVisitNormSettings();
  const norms = await loadPeriodNorms(period.id);
  const withNorms = (m: KpiModelVersionDef, n: Map<string, CriterionNorm>) => {
    const out = applyPeriodNorms(applyVisitNormOverrides(m, fullThresholdPct), n);
    return n.size ? { ...out, modelHash: effectiveModelHash(m.modelHash, n) } : out;
  };
  const model = withNorms(model0, norms.A);
  const bModel = bModel0 ? withNorms(bModel0, norms.B) : null;
  const policy = await loadPolicy({ ...period, submitDeadline: null, closedAt: null } as unknown as KpiPeriodDto);
  const { list, frozen } = await participantsOf(period.id);
  // competitive mezonlar uchun butun davr kerak — bitta tyutor so'ralsa ham batch hammasi bo'yicha, saqlash faqat so'ralganlarga
  let inputs = await buildInputs(period, list);
  if (opts.appeal) {
    const stored = await db.select({ tutorId: kpiResults.tutorId, input: kpiResults.input }).from(kpiResults).where(eq(kpiResults.periodId, period.id));
    const st = new Map(stored.filter((x) => x.input).map((x) => [x.tutorId, x.input as unknown as KpiInput]));
    inputs = inputs.map((i) => {
      const old = st.get(i.tutorId);
      return old ? { ...old, overrides: i.overrides } : i;
    });
  }
  const out = computeKpiBatch(inputs, model, policy, { bModel });
  const tagged = out.map((r, i) => ({ tutorId: inputs[i].tutorId, r, input: inputs[i] }));
  const sel = onlyTutors ? tagged.filter((x) => onlyTutors.includes(x.tutorId)) : tagged;
  const changed = await persist(period, sel, model, bModel, { allowFinal: opts.appeal === true });
  return { computed: sel.length, changed, frozen };
}

export async function recalculatePeriod(actor: Actor, periodId: string, meta: RequestMeta = {}) {
  requirePermission(actor, "kpi.results.recalculate");
  const pid = assertUuid(periodId);
  const [p] = await db.select({ status: kpiPeriods.status }).from(kpiPeriods).where(eq(kpiPeriods.id, pid)).limit(1);
  if (!p) throw new NotFoundError();
  if (p.status === "archived") throw new ForbiddenError("Arxivlangan davr qayta hisoblanmaydi", "period_closed");
  const res = await recalcTutors(pid);
  await audit(actor, { action: "kpi.results.recalculate", entity: "kpi_period", entityId: pid, after: res }, meta);
  return res;
}

/* ═════════════════════ Ro'yxat ═════════════════════ */

export type ResultRowDto = {
  tutorId: string;
  fullName: string;
  facultyId: string | null;
  facultyName: string | null;
  studentCount: number | null;
  loadCoef: number | null;
  blocks: { code: string; points: number; max: number }[];
  A: number;
  rawA: number;
  overflow: number;
  B: number | null;
  total: number;
  categoryCode: string | null;
  categoryLabel: string;
  categoryForced: boolean;
  missing: number;
  pending: number;
  status: "provisional" | "final";
  updatedAt: string;
  rank: number | null;
  rankLabel: string;
  tied: boolean;
  /** Mezonlar matritsasi: mezon kodi → ball (ball birligida) va holat (`missing` — ma'lumot yo'q). */
  cells: Record<string, { points: number | null; status: string; source: string }>;
};

export type CategoryDef = { code: string; label: string; minScore: number; bonusCapPct: number | null };

export type ResultsListDto =
  | { state: "forbidden" }
  | { state: "not_configured"; reason: "no_period" | "no_model"; message: string; periods: KpiPeriodDto[]; period: KpiPeriodDto | null }
  | {
      state: "ok";
      period: KpiPeriodDto;
      periods: KpiPeriodDto[];
      rows: ResultRowDto[];
      notEvaluated: ResultRowDto[];
      blocks: { code: string; name: string; max: number }[];
      categories: CategoryDef[];
      hasB: boolean;
      asOf: string | null;
      engineVersion: string;
      modelHash: string | null;
      participants: { count: number; frozen: boolean };
      canRecalc: boolean;
      openSubmissions: number;
      faculties: { id: string; name: string }[];
    };

export const NOT_EVALUATED_LABEL = "Baholanmagan";

function rankRows<T extends { total: number; A: number; rawA: number; categoryCode: string | null; rank: number | null; rankLabel: string; tied: boolean }>(rows: T[], key: (r: T) => [number, number, number]): T[] {
  let prev: [number, number, number] | null = null;
  let prevRank = 0;
  rows.forEach((r, i) => {
    const k = key(r);
    if (prev && prev[0] === k[0] && prev[1] === k[1] && prev[2] === k[2]) {
      r.rank = prevRank;
    } else {
      r.rank = i + 1;
      prevRank = i + 1;
    }
    prev = k;
  });
  const counts = new Map<number, number>();
  for (const r of rows) counts.set(r.rank!, (counts.get(r.rank!) ?? 0) + 1);
  for (const r of rows) {
    r.tied = (counts.get(r.rank!) ?? 0) > 1;
    r.rankLabel = r.tied ? `${r.rank}=` : String(r.rank);
  }
  return rows;
}

/** Deterministik tartib (§0.8). `scope=B` — B DESC, keyin total/A. */
export function sortForRating<T extends { total: number; A: number; rawA: number; B: number | null; fullName: string }>(rows: T[], scope: "total" | "A" | "B" = "total"): T[] {
  const primary = (r: T) => (scope === "A" ? r.A : scope === "B" ? (r.B ?? -1) : r.total);
  return [...rows].sort((a, b) => primary(b) - primary(a) || b.A - a.A || b.rawA - a.rawA || a.fullName.localeCompare(b.fullName, "uz"));
}

export function assignRanks<T extends { total: number; A: number; rawA: number; B: number | null; categoryCode: string | null; rank: number | null; rankLabel: string; tied: boolean }>(rows: T[], scope: "total" | "A" | "B" = "total"): T[] {
  return rankRows(rows, (r) => [scope === "A" ? r.A : scope === "B" ? (r.B ?? -1) : r.total, r.A, r.rawA]);
}

export async function listResults(actor: Actor, opts: { periodId?: string | null; facultyId?: string | null; q?: string | null; category?: string | null; forced?: boolean }): Promise<ResultsListDto> {
  if (!hasPermission(actor, "kpi.read")) return { state: "forbidden" };
  const setup = await resolveKpiSetup(opts.periodId);
  if (!setup.ok) return { state: "not_configured", reason: setup.reason, message: setup.message, periods: setup.periods, period: setup.period };
  const { period, periods } = setup;
  const model = (await loadModelDef(period.aVersionId!))!;
  const scope = scopeWhere(actor, "kpi.read", { facultyId: tutors.facultyId, tutorId: tutors.id });
  const rows = await db
    .select({
      r: kpiResults,
      fullName: employees.fullName,
      facultyId: tutors.facultyId,
      facultyName: sql<string | null>`${departments.name}->>'uz'`,
      studentCount: kpiParticipants.studentCount,
      loadCoef: kpiParticipants.loadCoef,
    })
    .from(kpiResults)
    .innerJoin(tutors, eq(tutors.id, kpiResults.tutorId))
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .leftJoin(departments, eq(departments.id, tutors.facultyId))
    .leftJoin(kpiParticipants, and(eq(kpiParticipants.periodId, kpiResults.periodId), eq(kpiParticipants.tutorId, kpiResults.tutorId)))
    .where(and(eq(kpiResults.periodId, period.id), scope));
  const missingCounts = rows.filter((x) => x.studentCount === null).map((x) => x.r.tutorId);
  const liveCounts = new Map<string, number>();
  if (missingCounts.length) {
    const m = await buildMetrics(missingCounts, period.startsOn, period.endsOn);
    for (const [id, v] of m) liveCounts.set(id, v.studentCount);
  }
  const cats: CategoryDef[] = [...model.scales].sort((a, b) => b.minScore - a.minScore).map((s) => ({ code: s.code, label: s.name.uz, minScore: s.minScore, bonusCapPct: s.bonusCapPct }));
  const catLabel = new Map(cats.map((c) => [c.code, c.label]));
  const blocksMeta = [...model.blocks].sort((a, b) => a.sortOrder - b.sortOrder).map((b) => ({ code: b.code, name: b.name.uz, max: b.max }));
  let asOf: Date | null = null;
  let modelHash: string | null = null;
  const all: ResultRowDto[] = rows.map(({ r, fullName, facultyId, facultyName, studentCount, loadCoef }) => {
    if (!asOf || r.updatedAt > asOf) asOf = r.updatedAt;
    modelHash ??= r.modelHash;
    const res = r.result as unknown as KpiResult;
    const crit = res.criteria ?? [];
    return {
      tutorId: r.tutorId,
      fullName,
      facultyId,
      facultyName,
      studentCount: studentCount ?? liveCounts.get(r.tutorId) ?? null,
      loadCoef: loadCoef === null || loadCoef === undefined ? null : Number(loadCoef),
      blocks: blocksMeta.map((b) => ({ code: b.code, max: b.max, points: Number(r.blockScores?.[b.code] ?? 0) })),
      A: Number(r.scoreA),
      rawA: Number(r.rawA),
      overflow: Number(r.overflow),
      B: r.scoreB === null ? null : Number(r.scoreB),
      total: Number(r.total),
      categoryCode: r.categoryCode,
      categoryLabel: r.categoryCode === "not_evaluated" || !r.categoryCode ? NOT_EVALUATED_LABEL : (catLabel.get(r.categoryCode) ?? r.categoryCode),
      categoryForced: r.categoryForced,
      missing: crit.filter((c) => c.status === "missing").length,
      pending: crit.filter((c) => c.status === "pending").length,
      status: r.status === "final" ? "final" : "provisional",
      updatedAt: r.updatedAt.toISOString(),
      rank: null,
      rankLabel: "—",
      tied: false,
      cells: Object.fromEntries(crit.map((c) => [c.code, { points: c.points === null ? null : centiToPoints(c.points), status: c.status, source: c.source }])),
    };
  });
  const evaluated = assignRanks(sortForRating(all.filter((r) => r.categoryCode && r.categoryCode !== "not_evaluated")));
  const notEvaluated = all.filter((r) => !r.categoryCode || r.categoryCode === "not_evaluated").sort((a, b) => a.fullName.localeCompare(b.fullName, "uz"));
  const filt = (r: ResultRowDto) =>
    (!opts.facultyId || r.facultyId === opts.facultyId) &&
    (!opts.q || r.fullName.toLowerCase().includes(opts.q.toLowerCase())) &&
    (!opts.category || (opts.category === "not_evaluated" ? r.categoryCode === "not_evaluated" || !r.categoryCode : r.categoryCode === opts.category)) &&
    (!opts.forced || r.categoryForced);
  const { list, frozen } = await participantsOf(period.id);
  const [{ n: openSubs }] = (await db
    .select({ n: sql<number>`count(*)::int` })
    .from(kpiSubmissions)
    .where(and(eq(kpiSubmissions.periodId, period.id), inArray(kpiSubmissions.status, ["submitted", "in_review"]), isNull(kpiSubmissions.deletedAt)))) as [{ n: number }];
  const facMap = new Map<string, string>();
  for (const r of all) if (r.facultyId && r.facultyName) facMap.set(r.facultyId, r.facultyName);
  return {
    state: "ok",
    period,
    periods,
    rows: evaluated.filter(filt),
    notEvaluated: notEvaluated.filter(filt),
    blocks: blocksMeta,
    categories: cats,
    hasB: !!period.bVersionId,
    asOf: asOf ? (asOf as Date).toISOString() : null,
    engineVersion: ENGINE_VERSION,
    modelHash,
    participants: { count: list.length, frozen },
    canRecalc: hasPermission(actor, "kpi.results.recalculate"),
    openSubmissions: openSubs,
    faculties: [...facMap].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "uz")),
  };
}

/** Bitta tyutor natijasi (tahlil). Tyutor — faqat o'ziniki; boshqalar — `kpi.read` scope. */
export async function getResultDetail(actor: Actor, periodId: string, tutorId: string): Promise<{ result: KpiResultDto; fullName: string; facultyName: string | null; status: string; updatedAt: string; categoryLabel: string } | null> {
  requirePermission(actor, "kpi.read");
  const pid = assertUuid(periodId);
  const tid = assertUuid(tutorId);
  const [row] = await db
    .select({ r: kpiResults, fullName: employees.fullName, facultyName: sql<string | null>`${departments.name}->>'uz'` })
    .from(kpiResults)
    .innerJoin(tutors, eq(tutors.id, kpiResults.tutorId))
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .leftJoin(departments, eq(departments.id, tutors.facultyId))
    .where(and(eq(kpiResults.periodId, pid), eq(kpiResults.tutorId, tid), scopeWhere(actor, "kpi.read", { facultyId: tutors.facultyId, tutorId: tutors.id })))
    .limit(1);
  if (!row) {
    const [t] = await db.select({ id: tutors.id }).from(tutors).where(and(eq(tutors.id, tid), scopeWhere(actor, "kpi.read", { facultyId: tutors.facultyId, tutorId: tutors.id }))).limit(1);
    if (!t) throw new NotFoundError();
    return null;
  }
  const res = row.r.result as unknown as KpiResult;
  const [p] = await db.select({ aVersionId: kpiPeriods.aVersionId }).from(kpiPeriods).where(eq(kpiPeriods.id, pid)).limit(1);
  const model = p?.aVersionId ? await loadModelDef(p.aVersionId) : null;
  const label = res.category.code === "not_evaluated" || !res.category.code ? NOT_EVALUATED_LABEL : (model?.scales.find((s) => s.code === res.category.code)?.name.uz ?? res.category.code);
  return { result: toKpiResultDto(res), fullName: row.fullName, facultyName: row.facultyName, status: row.r.status, updatedAt: row.r.updatedAt.toISOString(), categoryLabel: label };
}

/* ═════════════════════ Reyting ═════════════════════ */

export const RATING_MIN_FOR_STATS = 10;

export type RatingDto =
  | { state: "forbidden" }
  | { state: "feature_off" }
  | { state: "not_configured"; reason: "no_period" | "no_model"; message: string; periods: KpiPeriodDto[]; period: KpiPeriodDto | null }
  | {
      state: "ok";
      period: KpiPeriodDto;
      periods: KpiPeriodDto[];
      scope: "total" | "A" | "B";
      rows: (ResultRowDto & { facultyRank: number | null })[];
      notEvaluatedCount: number;
      n: number;
      /** `n < 10` → null (kichik tanlovda o'rtacha ko'rsatilmaydi). */
      stats: { mean: number; median: number } | null;
      distribution: { code: string; label: string; count: number }[];
      hasB: boolean;
      final: boolean;
      asOf: string | null;
      myTutorId: string | null;
      faculties: { id: string; name: string }[];
    };

export async function getRating(actor: Actor, opts: { periodId?: string | null; scope?: "total" | "A" | "B"; facultyId?: string | null; q?: string | null }): Promise<RatingDto> {
  if (!hasPermission(actor, "kpi.rating.read")) return { state: "forbidden" };
  const tutorOnly = resolveScope(actor, "kpi.rating.read");
  const isTutorView = tutorOnly.kind === "limited" && tutorOnly.self && tutorOnly.facultyIds.length === 0;
  if (isTutorView && !(await isFeatureEnabled("rating.visible_to_tutors"))) return { state: "feature_off" };
  // Reyting ro'yxati — o'rinlar universitet bo'yicha (scope'dan qat'i nazar hisoblanadi), ko'rinish scope bilan
  const sysActor = { ...actor, grants: [{ role: "leadership" as const, scopeKind: "global" as const, facultyId: null }] };
  const base = await listResults(sysActor, { periodId: opts.periodId });
  if (base.state === "forbidden") return { state: "forbidden" };
  if (base.state === "not_configured") return base;
  const scope = opts.scope === "A" || (opts.scope === "B" && base.hasB) ? opts.scope : "total";
  const ranked = assignRanks(sortForRating(base.rows, scope), scope);
  const sc = resolveScope(actor, "kpi.rating.read");
  const visible = (r: ResultRowDto) => (isTutorView ? true : sc.kind === "all" ? true : sc.kind === "limited" ? (!!r.facultyId && sc.facultyIds.includes(r.facultyId)) || (sc.self && r.tutorId === actor.tutorId) : false);
  const facRank = new Map<string, number>();
  const perFac = new Map<string, number>();
  for (const r of ranked) {
    if (!r.facultyId) continue;
    const k = (perFac.get(r.facultyId) ?? 0) + 1;
    perFac.set(r.facultyId, k);
    facRank.set(r.tutorId, k);
  }
  let rows = ranked.filter(visible).map((r) => ({ ...r, facultyRank: facRank.get(r.tutorId) ?? null }));
  if (opts.facultyId) rows = rows.filter((r) => r.facultyId === opts.facultyId);
  if (opts.q) rows = rows.filter((r) => r.fullName.toLowerCase().includes(opts.q!.toLowerCase()));
  const vals = rows.map((r) => (scope === "A" ? r.A : scope === "B" ? (r.B ?? 0) : r.total)).sort((a, b) => a - b);
  const n = vals.length;
  const stats =
    n >= RATING_MIN_FOR_STATS
      ? { mean: Math.round((vals.reduce((s, v) => s + v, 0) / n) * 100) / 100, median: n % 2 ? vals[(n - 1) / 2] : Math.round(((vals[n / 2 - 1] + vals[n / 2]) / 2) * 100) / 100 }
      : null;
  const ne = base.notEvaluated.filter(visible).filter((r) => !opts.facultyId || r.facultyId === opts.facultyId);
  const distribution = [
    ...base.categories.map((c) => ({ code: c.code, label: c.label, count: rows.filter((r) => r.categoryCode === c.code).length })),
    { code: "not_evaluated", label: NOT_EVALUATED_LABEL, count: ne.length },
  ];
  return {
    state: "ok",
    period: base.period,
    periods: base.periods,
    scope,
    rows,
    notEvaluatedCount: ne.length,
    n,
    stats,
    distribution,
    hasB: base.hasB,
    final: rows.length > 0 && rows.every((r) => r.status === "final"),
    asOf: base.asOf,
    myTutorId: actor.tutorId,
    faculties: base.faculties,
  };
}

/* ═════════════════════ "Tyutor KPI tahlili" paneli ═════════════════════ */

export type PanelData = { result: KpiResultDto; context: KpiPanelContext } | null;

const FLAG_KIND: Record<string, KpiFlagView["kind"]> = { false_data: "falseData", serious_offense: "seriousOffense", student_winner: "studentWinners", over_norm: "overNorm" };

/** `KpiAnalysisPanel` uchun natija + kontekst (scope `kpi.read`; tyutor — faqat o'zi). Natija yo'q → null. */
export async function getPanelData(actor: Actor, periodId: string, tutorId: string): Promise<PanelData> {
  const d = await getResultDetail(actor, periodId, tutorId);
  if (!d) return null;
  const pid = assertUuid(periodId);
  const [p] = await db.select().from(kpiPeriods).where(eq(kpiPeriods.id, pid)).limit(1);
  const model = p?.aVersionId ? await loadModelDef(p.aVersionId) : null;
  const [t] = await db
    .select({ position: employees.staffPositionName, hiredAt: employees.hiredAt, studentCount: kpiParticipants.studentCount, loadCoef: kpiParticipants.loadCoef })
    .from(tutors)
    .innerJoin(employees, eq(employees.id, tutors.employeeId))
    .leftJoin(kpiParticipants, and(eq(kpiParticipants.tutorId, tutors.id), eq(kpiParticipants.periodId, pid)))
    .where(eq(tutors.id, tutorId))
    .limit(1);
  const crit = p ? await listCriteria({ a: p.aVersionId, b: p.bVersionId }) : [];
  const cCode = new Map(crit.map((c) => [c.id, c.code]));
  const decided = await db
    .select({ criterionId: kpiSubmissions.criterionId, decidedAt: kpiSubmissions.decidedAt, reviewer: sql<string | null>`(select u.name from users u where u.id = ${kpiSubmissions.reviewerId})` })
    .from(kpiSubmissions)
    .where(and(eq(kpiSubmissions.periodId, pid), eq(kpiSubmissions.tutorId, tutorId), eq(kpiSubmissions.status, "approved"), isNull(kpiSubmissions.deletedAt)));
  const decisions: KpiPanelContext["decisions"] = {};
  for (const x of decided) {
    const code = cCode.get(x.criterionId);
    if (code && x.decidedAt) decisions[code] = { by: x.reviewer ?? "Komissiya", at: x.decidedAt.toISOString() };
  }
  const fl = await db
    .select()
    .from(kpiFlags)
    .where(and(eq(kpiFlags.periodId, pid), eq(kpiFlags.tutorId, tutorId), isNull(kpiFlags.deletedAt)));
  const rating = await getRating({ ...actor, grants: [{ role: "leadership", scopeKind: "global", facultyId: null }] }, { periodId: pid }).catch(() => null);
  const place = rating && rating.state === "ok" ? (rating.rows.find((r) => r.tutorId === tutorId)?.rank ?? null) : null;
  const hired = t?.hiredAt ? new Date(t.hiredAt as unknown as string) : null;
  const res = d.result;
  const sc = await (async () => {
    if (t?.studentCount !== null && t?.studentCount !== undefined) return t.studentCount;
    const m = p ? await buildMetrics([tutorId], p.startsOn, p.endsOn) : null;
    return m?.get(tutorId)?.studentCount ?? 0;
  })();
  return {
    result: res,
    context: {
      tutor: {
        id: tutorId,
        fullName: d.fullName,
        faculty: d.facultyName ?? "—",
        position: t?.position ?? "Tyutor",
        tenureYears: hired && !Number.isNaN(hired.getTime()) ? Math.max(0, Math.floor((Date.now() - hired.getTime()) / (365.25 * 86_400_000))) : null,
        studentCount: sc,
        loadCoef: t?.loadCoef ? Number(t.loadCoef) : (res.modifiers.find((m) => m.code === "load_coef" && m.applied)?.value ?? 1),
        ratingPlace: place,
      },
      period: { id: pid, label: p?.name ?? "" },
      model: { code: model?.modelCode ?? res.modelCode, label: model?.modelCode === "vm656" ? "VM 656-son qarori" : model?.modelCode === "otfiv501" ? "OTFIV 501-son buyrug'i" : (model?.modelCode ?? res.modelCode), versionNo: model?.versionNo ?? 1 },
      resultStatus: d.status === "final" ? "final" : "provisional",
      scales: (model?.scales ?? []).map((s) => ({ code: s.code, label: s.name.uz, min: s.minScore })),
      decisions,
      flags: fl
        .filter((f) => FLAG_KIND[f.flag])
        .map((f) => {
          const lbl = FLAG_LABELS[f.flag as KpiFlagKind];
          const d = (f.details ?? {}) as { studentName?: string; event?: string };
          const extra = f.flag === "student_winner" && d.studentName ? ` — ${d.studentName}${d.event ? `, ${d.event}` : ""}` : "";
          const ref = f.status === "confirmed" && f.decisionRef ? ` · qaror ${f.decisionRef}` : "";
          return { id: f.id, kind: FLAG_KIND[f.flag], status: f.status as KpiFlagView["status"], note: `${lbl ? `${lbl.label} (${lbl.effect})` : f.flag}${extra}${ref}${f.note && f.flag !== "false_data" ? `: ${f.note}` : ""}` };
        }),
    },
  };
}

/** Tyutorning barcha davrlardagi natijalari (Tarix tabi). */
export async function myHistory(actor: Actor): Promise<{ periodId: string; periodName: string; startsOn: string; A: number; B: number | null; total: number; categoryCode: string | null; categoryForced: boolean; status: string; modelCode: string }[]> {
  requirePermission(actor, "kpi.read");
  if (!actor.tutorId) return [];
  const rows = await db
    .select({ r: kpiResults, name: kpiPeriods.name, startsOn: kpiPeriods.startsOn })
    .from(kpiResults)
    .innerJoin(kpiPeriods, eq(kpiPeriods.id, kpiResults.periodId))
    .where(eq(kpiResults.tutorId, actor.tutorId))
    .orderBy(sql`${kpiPeriods.startsOn} desc`);
  return rows.map(({ r, name, startsOn }) => ({
    periodId: r.periodId,
    periodName: name,
    startsOn,
    A: Number(r.scoreA),
    B: r.scoreB === null ? null : Number(r.scoreB),
    total: Number(r.total),
    categoryCode: r.categoryCode,
    categoryForced: r.categoryForced,
    status: r.status,
    modelCode: String((r.result as { modelCode?: string }).modelCode ?? ""),
  }));
}
