/**
 * K2 · KPI modellari va versiyalari (`/kpi/models`, ARCH §7, KP P1–P2).
 *  - A-model: faqat normativ shablondan (`templates.ts`), mezonlar va max ballar qat'iy — UI tahrirlamaydi [N].
 *  - B-model: mas'ul shaxs mezonlar va og'irliklarni sozlaydi; Σ og'irlik = 100% (nashr sharti).
 *  - Versiya: `draft` → (tekshiruv yashil + hujjat №/sana) → `published` (o'zgarmas, `model_hash`) → yangi nashrda `archived`.
 *  - Bir modelda bitta qoralama; faol model — har qism (A/B) uchun bitta.
 * O'qish (dvigatel modeli) — K1 `loadModelDef` (src/server/kpi/model.ts); bu fayl faqat yozadi.
 */
import "server-only";
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db, type DB } from "../../../db/client";
import { kpiBlocks, kpiCriteria, kpiModels, kpiModelVersions, kpiModifierDefs, kpiPeriods, kpiScales, kpiThresholds } from "../../../db/schema/kpi";
import { users } from "../../../db/schema/auth";
import { metricDefs } from "../../../db/schema/monitoring";
import { computeModelHash, validateModel, type CriterionDef, type KpiModelVersionDef, type ModelValidationIssue } from "../engine";
import { loadModelDef } from "../model";
import { A_TEMPLATES, isATemplateCode, type ATemplateCode, type ModelContent } from "./templates";
import { sniffMime, storeFile } from "../files";
import { audit, conflict, fail, n, need, notFound, num, optYmd, text, todayTashkent, uuid, UUID_RE, ymd, type Actor } from "./common";

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

export type VersionStatus = "draft" | "published" | "archived";

export type ModelVersionRow = {
  id: string;
  versionNo: number;
  status: VersionStatus;
  effectiveFrom: string | null;
  approvalDocNumber: string | null;
  approvalDocDate: string | null;
  /** D-123: ish beruvchi — tasdiqlagan (lavozim, F.I.O.) va buyruq fayli. */
  approverPosition: string | null;
  approverName: string | null;
  approvalDocFileId: string | null;
  modelHash: string | null;
  publishedAt: string | null;
  publishedByName: string | null;
  createdAt: string;
  periods: { id: string; name: string }[];
};

export type ModelSummary = {
  id: string;
  code: string;
  part: "A" | "B";
  name: string;
  legalBasis: string | null;
  isActive: boolean;
  templateCode: ATemplateCode | null;
  textVerified: boolean;
  versions: ModelVersionRow[];
  latestPublished: ModelVersionRow | null;
  draft: ModelVersionRow | null;
};

const BLOCK_B = { code: "1", name: { uz: "Ish beruvchi mezonlari" } };
/** D-123: ish beruvchi modeli — alohida 100 ballik shkala (Σ mezon max = 100), B = Σ ball. */
const EMPLOYER_POLICY = { cap: { mode: "clamp", limit: 100 }, missing: "zero", zero: "not_evaluated", bScoring: "sum" } as const;
const BLOCK_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,7}$/;
export const PDF_MAX_BYTES = 5 * 1024 * 1024;
const DOC_RE = /^[\p{L}\d\-/ .№]{1,40}$/u;
const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,15}$/;
const MODEL_CODE_RE = /^[a-z][a-z0-9_]{2,31}$/;

/* ═════════════════ O'qish ═════════════════ */

export async function listModels(): Promise<ModelSummary[]> {
  const models = await db.select().from(kpiModels).where(isNull(kpiModels.deletedAt)).orderBy(asc(kpiModels.part), asc(kpiModels.createdAt));
  if (!models.length) return [];
  const versions = await db
    .select({ v: kpiModelVersions, publishedByName: users.name })
    .from(kpiModelVersions)
    .leftJoin(users, eq(users.id, kpiModelVersions.publishedBy))
    .where(and(inArray(kpiModelVersions.modelId, models.map((m) => m.id)), isNull(kpiModelVersions.deletedAt)))
    .orderBy(desc(kpiModelVersions.versionNo));
  const vIds = versions.map((x) => x.v.id);
  const periods = vIds.length
    ? await db
        .select({ id: kpiPeriods.id, name: kpiPeriods.name, a: kpiPeriods.aVersionId, b: kpiPeriods.bVersionId })
        .from(kpiPeriods)
        .where(and(isNull(kpiPeriods.deletedAt), or(inArray(kpiPeriods.aVersionId, vIds), inArray(kpiPeriods.bVersionId, vIds))))
        .orderBy(desc(kpiPeriods.startsOn))
    : [];
  return models.map((m) => {
    const vs: ModelVersionRow[] = versions
      .filter((x) => x.v.modelId === m.id)
      .map(({ v, publishedByName }) => ({
        id: v.id,
        versionNo: v.versionNo,
        status: v.status as VersionStatus,
        effectiveFrom: v.effectiveFrom,
        approvalDocNumber: v.approvalDocNumber,
        approvalDocDate: v.approvalDocDate,
        approverPosition: v.approverPosition,
        approverName: v.approverName,
        approvalDocFileId: v.approvalDocFileId,
        modelHash: v.modelHash,
        publishedAt: v.publishedAt?.toISOString() ?? null,
        publishedByName: publishedByName ?? null,
        createdAt: v.createdAt.toISOString(),
        periods: periods.filter((p) => p.a === v.id || p.b === v.id).map((p) => ({ id: p.id, name: p.name })),
      }));
    const tpl = isATemplateCode(m.code) ? A_TEMPLATES[m.code] : null;
    return {
      id: m.id,
      code: m.code,
      part: m.part === "B" ? "B" : "A",
      name: m.name.uz,
      legalBasis: m.legalBasis,
      isActive: m.isActive,
      templateCode: tpl?.code ?? null,
      textVerified: tpl ? tpl.textVerified : true,
      versions: vs,
      latestPublished: vs.find((v) => v.status === "published") ?? null,
      draft: vs.find((v) => v.status === "draft") ?? null,
    };
  });
}

/** Davr formasi uchun: nashr qilingan versiyalar (faol model birinchi). */
export async function listPublishedVersions(part: "A" | "B"): Promise<{ id: string; label: string; modelActive: boolean }[]> {
  const rows = await db
    .select({ id: kpiModelVersions.id, no: kpiModelVersions.versionNo, name: kpiModels.name, active: kpiModels.isActive, doc: kpiModelVersions.approvalDocNumber })
    .from(kpiModelVersions)
    .innerJoin(kpiModels, eq(kpiModels.id, kpiModelVersions.modelId))
    .where(and(eq(kpiModels.part, part), eq(kpiModelVersions.status, "published"), isNull(kpiModels.deletedAt), isNull(kpiModelVersions.deletedAt)))
    .orderBy(desc(kpiModels.isActive), asc(kpiModels.code), desc(kpiModelVersions.versionNo));
  return rows.map((r) => ({ id: r.id, label: `${r.name.uz} · v${r.no}${r.doc ? ` (№ ${r.doc})` : ""}`, modelActive: r.active }));
}

export type VersionDetail = {
  model: ModelSummary;
  version: ModelVersionRow;
  def: KpiModelVersionDef;
  criteriaIds: Record<string, string>;
  /** D-123: blok kodi → id (ish beruvchi modeli bloklarini tahrirlash). */
  blockIds: Record<string, string>;
  issues: ModelValidationIssue[];
  bWeightPct: number | null;
};

export async function getVersionDetail(modelId: string, versionId?: string | null): Promise<VersionDetail | null> {
  const model = (await listModels()).find((m) => m.id === modelId);
  if (!model) return null;
  const version = (versionId && model.versions.find((v) => v.id === versionId)) || model.draft || model.latestPublished || model.versions[0];
  if (!version) return null;
  const def = await loadModelDef(version.id);
  if (!def) return null;
  const crit = await db
    .select({ id: kpiCriteria.id, code: kpiCriteria.code })
    .from(kpiCriteria)
    .innerJoin(kpiBlocks, eq(kpiBlocks.id, kpiCriteria.blockId))
    .where(eq(kpiBlocks.versionId, version.id));
  const blocks = await db.select({ id: kpiBlocks.id, code: kpiBlocks.code }).from(kpiBlocks).where(eq(kpiBlocks.versionId, version.id));
  return {
    model,
    version,
    def,
    criteriaIds: Object.fromEntries(crit.map((c) => [c.code, c.id])),
    blockIds: Object.fromEntries(blocks.map((b) => [b.code, b.id])),
    issues: validateVersion(def),
    bWeightPct: def.part === "B" ? bWeightPct(def) : null,
  };
}

export async function listMetricOptions(): Promise<{ key: string; label: string; unit: string | null }[]> {
  const rows = await db.select().from(metricDefs).orderBy(asc(metricDefs.key));
  return rows.map((r) => ({ key: r.key, label: `${(r.name as { uz?: string } | null)?.uz ?? r.key} (${r.key})`, unit: r.unit ?? null }));
}

/* ═════════════════ Tekshiruv ═════════════════ */

function bWeightPct(def: KpiModelVersionDef): number {
  const sum = def.blocks.flatMap((b) => b.criteria).reduce((s, c) => s + (c.weight ?? 0), 0);
  return Math.round(sum * 10000) / 100;
}

/** Dvigatel `validateModel` + B-blok qo'shimchalari (mezon bor, Σ og'irlik = 100%). */
export function validateVersion(def: KpiModelVersionDef): ModelValidationIssue[] {
  if (def.part === "B" && def.bScoring === "sum") {
    // D-123: ish beruvchi — har blokda mezon bor, jami aniq 100 ball (dvigatel `validateModel` qat'iy rejimi).
    const issues = validateModel(def).filter((i) => !(i.code === "bad_max" && /^blocks\[\d+\]\.max$/.test(i.path)));
    def.blocks.forEach((b, i) => {
      if (!b.criteria.length) issues.push({ path: `blocks[${i}].criteria`, code: "criteria_empty", message: `“${b.code}. ${b.name.uz}” blokida mezon yo'q` });
    });
    const total = def.blocks.reduce((s, b) => s + b.criteria.reduce((x, c) => x + c.max, 0), 0);
    if (!issues.some((i) => i.code === "block_sum") && Math.abs(total - def.totalMax) > 0.001) {
      issues.push({ path: "blocks", code: "block_sum", message: `Mezonlar jami ${Math.round(total * 100) / 100} ball, kerak aniq ${def.totalMax}` });
    }
    return issues.map((i) => (i.code === "block_sum" ? { ...i, message: `Mezonlar jami ${Math.round(total * 100) / 100} ball, kerak aniq ${def.totalMax}` } : i));
  }
  const issues = validateModel(def).filter((i) => !(def.part === "B" && i.code === "bad_max" && i.path.startsWith("blocks[") && !i.path.includes("criteria")));
  if (def.part === "B") {
    const crit = def.blocks.flatMap((b) => b.criteria);
    if (!crit.length) issues.push({ path: "blocks[0].criteria", code: "criteria_empty", message: "B-blokda kamida bitta mezon bo'lishi kerak" });
    const pct = bWeightPct(def);
    if (crit.length && Math.abs(pct - 100) > 0.001) issues.push({ path: "weights", code: "weight_sum", message: `Og'irliklar jami ${pct}%, kerak 100%` });
    crit.forEach((c) => {
      if (!(c.weight && c.weight > 0)) issues.push({ path: `criteria.${c.code}.weight`, code: "bad_weight", message: `${c.code}: og'irlik musbat bo'lishi kerak` });
    });
  }
  return issues;
}

/* ═════════════════ Yozish ═════════════════ */

async function writeContent(tx: Tx, versionId: string, content: ModelContent): Promise<void> {
  for (const b of content.blocks) {
    const [blk] = await tx
      .insert(kpiBlocks)
      .values({ versionId, code: b.code, name: b.name, maxScore: b.max, evaluatorRole: b.evaluatorRole ?? null, sortOrder: b.sortOrder })
      .returning({ id: kpiBlocks.id });
    if (b.criteria.length) {
      await tx.insert(kpiCriteria).values(b.criteria.map((c) => criterionRow(blk.id, c)));
    }
  }
  if (content.scales.length) {
    await tx.insert(kpiScales).values(
      content.scales.map((s) => ({ versionId, code: s.code, name: s.name, minScore: s.minScore, bonusCapPct: s.bonusCapPct, color: s.color ?? null, sortOrder: s.sortOrder })),
    );
  }
  if (content.thresholds.length) {
    await tx.insert(kpiThresholds).values(
      content.thresholds.map((t) => ({ versionId, code: t.code, source: t.source as Record<string, unknown>, op: t.op, value: t.value, effect: t.effect, explain: t.explain ?? null })),
    );
  }
  if (content.modifiers.length) {
    await tx.insert(kpiModifierDefs).values(
      content.modifiers.map((m) => ({
        versionId,
        code: m.code,
        kind: m.kind,
        value: m.value,
        condition: m.condition as Record<string, unknown>,
        orderNo: m.orderNo,
        requiresEvidence: m.requiresEvidence,
        explain: m.explain ?? null,
      })),
    );
  }
}

function criterionRow(blockId: string, c: CriterionDef) {
  const metric = (c.config as { metric?: string }).metric ?? null;
  return {
    blockId,
    code: c.code,
    name: c.name,
    maxScore: c.max,
    kind: c.kind,
    config: c.config as Record<string, unknown>,
    dataSource: metric,
    evaluatorRole: c.evaluatorRole ?? null,
    evidenceRequired: c.evidenceRequired,
    frequency: c.frequency,
    weight: c.weight ?? null,
    visibleToTutor: c.visibleToTutor,
    explain: c.explain ?? null,
    sortOrder: c.sortOrder,
  };
}

async function nextVersionNo(tx: Tx, modelId: string): Promise<number> {
  const [r] = await tx.select({ m: sql<number>`coalesce(max(${kpiModelVersions.versionNo}), 0)::int` }).from(kpiModelVersions).where(eq(kpiModelVersions.modelId, modelId));
  return (r?.m ?? 0) + 1;
}

/** A-model (vazirlik nizomi) normativ shablondan: model + v1 qoralama. Bir shablon — bitta model. */
export async function createAModel(ctx: Actor, templateCode: unknown): Promise<{ modelId: string; versionId: string }> {
  need(ctx, "kpi.models.manage");
  if (!isATemplateCode(templateCode)) return fail("Normativ asos tanlanmagan", "template");
  const tpl = A_TEMPLATES[templateCode];
  const [exists] = await db.select({ id: kpiModels.id }).from(kpiModels).where(eq(kpiModels.code, tpl.code)).limit(1);
  if (exists) return conflict(`"${tpl.name}" modeli allaqachon yaratilgan`);
  const out = await db.transaction(async (tx) => {
    const [m] = await tx.insert(kpiModels).values({ code: tpl.code, part: "A", name: { uz: tpl.name }, legalBasis: tpl.legalBasis }).returning({ id: kpiModels.id });
    const [v] = await tx
      .insert(kpiModelVersions)
      .values({ modelId: m.id, versionNo: 1, status: "draft", totalMax: tpl.content.totalMax, policy: tpl.policy as Record<string, unknown>, loadNorm: tpl.content.loadNorm })
      .returning({ id: kpiModelVersions.id });
    await writeContent(tx, v.id, tpl.content);
    return { modelId: m.id, versionId: v.id };
  });
  await audit(ctx, "kpi.model.create", "kpi_model", out.modelId, { part: "A", template: tpl.code });
  return out;
}

/** Ish beruvchi modeli (ichki buyruq, D-123): bitta bo'sh blokli v1 qoralama; bloklar/mezonlar — jami aniq 100 ball. */
export async function createBModel(ctx: Actor, input: { code: unknown; name: unknown; legalBasis?: unknown }): Promise<{ modelId: string; versionId: string }> {
  need(ctx, "kpi.models.manage");
  const code = text(input.code, "Model kodi", "code", { max: 32 }).toLowerCase();
  if (!MODEL_CODE_RE.test(code)) return fail("Model kodi: lotin kichik harf, raqam, _ (3–32 belgi), harf bilan boshlanadi", "code");
  if (isATemplateCode(code)) return fail("Bu kod vazirlik nizomi (A-blok) uchun band", "code");
  const name = text(input.name, "Nomi", "name", { max: 120 });
  const legalBasis = typeof input.legalBasis === "string" && input.legalBasis.trim() ? text(input.legalBasis, "Huquqiy asos", "legalBasis", { max: 200 }) : null;
  const [exists] = await db.select({ id: kpiModels.id }).from(kpiModels).where(eq(kpiModels.code, code)).limit(1);
  if (exists) return conflict(`"${code}" kodli model allaqachon bor`);
  const out = await db.transaction(async (tx) => {
    const [m] = await tx.insert(kpiModels).values({ code, part: "B", name: { uz: name }, legalBasis }).returning({ id: kpiModels.id });
    const [v] = await tx
      .insert(kpiModelVersions)
      .values({ modelId: m.id, versionNo: 1, status: "draft", totalMax: 100, policy: { ...EMPLOYER_POLICY }, loadNorm: { min: 120, max: 150 } })
      .returning({ id: kpiModelVersions.id });
    await tx.insert(kpiBlocks).values({ versionId: v.id, code: BLOCK_B.code, name: BLOCK_B.name, maxScore: 0, evaluatorRole: null, sortOrder: 1 });
    return { modelId: m.id, versionId: v.id };
  });
  await audit(ctx, "kpi.model.create", "kpi_model", out.modelId, { part: "B", code });
  return out;
}

/** Yangi versiya — oxirgi versiya nusxasi (qoralama). Qoralama bor bo'lsa 409. */
export async function createDraftVersion(ctx: Actor, modelId: unknown): Promise<{ versionId: string }> {
  need(ctx, "kpi.models.manage");
  const id = uuid(modelId, "Model", "modelId");
  const [m] = await db.select().from(kpiModels).where(and(eq(kpiModels.id, id), isNull(kpiModels.deletedAt))).limit(1);
  if (!m) return notFound("Model topilmadi");
  const vs = await db.select().from(kpiModelVersions).where(and(eq(kpiModelVersions.modelId, id), isNull(kpiModelVersions.deletedAt))).orderBy(desc(kpiModelVersions.versionNo));
  const draft = vs.find((v) => v.status === "draft");
  if (draft) return conflict(`Qoralama allaqachon bor: v${draft.versionNo}`);
  const src = vs.find((v) => v.status === "published") ?? vs[0];
  const srcDef = src ? await loadModelDef(src.id) : null;
  const out = await db.transaction(async (tx) => {
    const no = await nextVersionNo(tx, id);
    const [v] = await tx
      .insert(kpiModelVersions)
      .values({
        modelId: id,
        versionNo: no,
        status: "draft",
        totalMax: src ? n(src.totalMax) : 100,
        // D-123: ish beruvchi modelining yangi versiyalari — 100 ballik yig'indi (eski og'irlikli versiyalar o'zgarmaydi).
        policy: m.part === "B" ? { ...(src?.policy ?? {}), ...EMPLOYER_POLICY } : (src?.policy ?? null),
        loadNorm: src?.loadNorm ?? { min: 120, max: 150 },
      })
      .returning({ id: kpiModelVersions.id });
    if (srcDef) await writeContent(tx, v.id, m.part === "B" ? { ...srcDef, blocks: srcDef.blocks.map((b) => ({ ...b, criteria: b.criteria.map((c) => ({ ...c, weight: undefined })) })) } : srcDef);
    else await tx.insert(kpiBlocks).values({ versionId: v.id, code: BLOCK_B.code, name: BLOCK_B.name, maxScore: 0, sortOrder: 1 });
    return { versionId: v.id };
  });
  await audit(ctx, "kpi.version.create", "kpi_model_version", out.versionId, { modelId: id, from: src?.id ?? null });
  return out;
}

async function draftOf(versionId: string) {
  const [v] = await db
    .select({ v: kpiModelVersions, part: kpiModels.part })
    .from(kpiModelVersions)
    .innerJoin(kpiModels, eq(kpiModels.id, kpiModelVersions.modelId))
    .where(and(eq(kpiModelVersions.id, versionId), isNull(kpiModelVersions.deletedAt)))
    .limit(1);
  if (!v) return notFound("Versiya topilmadi");
  if (v.v.status !== "draft") return conflict("Nashr qilingan versiya o'zgarmaydi — yangi versiya yarating");
  return v;
}

/**
 * Qoralamani o'chirish (davrga biriktirilmagan). Model boshqa (o'chirilmagan) versiyasiz qolsa — model ham o'chiriladi.
 * D-128: yumshoq — savatga (`deleted_at/by/reason`, `deleted_with_model`); tiklash/butunlay o'chirish — `/trash`.
 */
export async function deleteDraftVersion(ctx: Actor, versionId: unknown, reason: string | null = null): Promise<{ modelDeleted: boolean }> {
  need(ctx, "kpi.models.manage");
  const id = uuid(versionId, "Versiya", "versionId");
  const d = await draftOf(id);
  const others = await db
    .select({ id: kpiModelVersions.id })
    .from(kpiModelVersions)
    .where(and(eq(kpiModelVersions.modelId, d.v.modelId), ne(kpiModelVersions.id, id), isNull(kpiModelVersions.deletedAt)));
  const now = new Date();
  const note = (reason ?? "").trim().slice(0, 500) || null;
  await db.transaction(async (tx) => {
    await tx
      .update(kpiModelVersions)
      .set({ deletedAt: now, deletedBy: ctx.userId, deletedReason: note, deletedWithModel: !others.length, version: sql`${kpiModelVersions.version} + 1` })
      .where(and(eq(kpiModelVersions.id, id), isNull(kpiModelVersions.deletedAt)));
    if (!others.length) await tx.update(kpiModels).set({ deletedAt: now, isActive: false }).where(eq(kpiModels.id, d.v.modelId));
  });
  await audit(ctx, "kpi.version.delete", "kpi_model_version", id, { modelId: d.v.modelId, modelDeleted: !others.length, trash: true, reason: note });
  return { modelDeleted: !others.length };
}

export type BCriterionInput = {
  code: unknown;
  name: unknown;
  kind: unknown;
  max: unknown;
  /** Eski og'irlikli B-modellar uchun; ish beruvchi (sum) modelida e'tiborsiz. */
  weightPct?: unknown;
  /** D-123: mezon bloki (`kpi_blocks.id`). Bo'sh — birinchi blok. */
  blockId?: unknown;
  description?: unknown;
  metric?: unknown;
  threshold?: unknown;
  perUnit?: unknown;
  unit?: unknown;
  evaluatorRole?: unknown;
};

const B_KINDS = ["manual_scale", "boolean", "quantity_capped", "auto_metric"] as const;
const B_EVALUATORS = ["commission", "commission_chair", "leadership", "prevention_inspector"] as const;

/** B-mezon kiritishini dvigatel `CriterionDef` ga aylantiradi (zod o'rniga qo'lda — xabarlar o'zbekcha). */
export async function parseBCriterion(input: BCriterionInput, sortOrder: number, scoring: "sum" | "weighted" = "weighted"): Promise<CriterionDef> {
  const code = text(input.code, "Kod", "code", { max: 16 });
  if (!CODE_RE.test(code)) return fail("Kod: harf/raqam, . _ - (≤16)", "code");
  const name = text(input.name, "Nomi", "name", { max: 200 });
  const kind = B_KINDS.find((k) => k === input.kind) ?? fail("Hisoblash turi tanlanmagan", "kind");
  const max = num(input.max, "Max ball", "max", { min: 0.5, max: 100, step: 0.5 });
  const weight = scoring === "sum" ? undefined : Math.round((num(input.weightPct, "Og'irlik", "weightPct", { min: 0.01, max: 100 }) / 100) * 10000) / 10000;
  const evaluatorRole = B_EVALUATORS.find((r) => r === input.evaluatorRole) ?? "commission";
  const base = { code, name: { uz: name }, max, ...(weight !== undefined ? { weight } : {}), frequency: "quarter" as const, visibleToTutor: true, sortOrder, evaluatorRole };
  switch (kind) {
    case "manual_scale":
      return { ...base, kind, evidenceRequired: true, config: { step: 0.5 } };
    case "boolean":
      return { ...base, kind, evidenceRequired: true, config: { evidenceRequired: true } };
    case "quantity_capped": {
      const perUnit = num(input.perUnit, "Birlik uchun ball", "perUnit", { min: 0.5, max, step: 0.5 });
      const unit = text(input.unit, "Birlik nomi", "unit", { max: 60 });
      return { ...base, kind, evidenceRequired: true, config: { perUnit, cap: max, unit: { uz: unit } } };
    }
    case "auto_metric": {
      const metric = text(input.metric, "Metrika", "metric", { max: 80 });
      const [md] = await db.select({ key: metricDefs.key, unit: metricDefs.unit }).from(metricDefs).where(eq(metricDefs.key, metric)).limit(1);
      if (!md) return fail("Metrika ro'yxatda yo'q", "metric");
      const threshold = num(input.threshold, "Chegara (to'liq ball)", "threshold", { min: 0.01, max: 1_000_000 });
      const unit = md.unit === "pct" || md.unit === "count" || md.unit === "hours" || md.unit === "score" ? md.unit : undefined;
      return { ...base, kind, evidenceRequired: false, evaluatorRole: null, config: { metric, transform: "linear_to_threshold", threshold, ...(unit ? { unit } : {}) } };
    }
  }
}

async function bBlockOf(tx: Tx | DB, versionId: string, blockId?: unknown) {
  const id = typeof blockId === "string" && UUID_RE.test(blockId) ? blockId : null;
  const [b] = await tx
    .select()
    .from(kpiBlocks)
    .where(id ? and(eq(kpiBlocks.versionId, versionId), eq(kpiBlocks.id, id)) : eq(kpiBlocks.versionId, versionId))
    .orderBy(asc(kpiBlocks.sortOrder))
    .limit(1);
  return b ?? notFound("Blok topilmadi");
}

async function scoringOf(versionId: string): Promise<"sum" | "weighted"> {
  const [v] = await db.select({ policy: kpiModelVersions.policy }).from(kpiModelVersions).where(eq(kpiModelVersions.id, versionId)).limit(1);
  return (v?.policy as { bScoring?: unknown } | null)?.bScoring === "sum" ? "sum" : "weighted";
}

/** Versiyadagi barcha mezon kodlari (bloklar bo'yicha unikal bo'lishi shart). */
async function versionCodes(versionId: string, exceptId?: string): Promise<Set<string>> {
  const rows = await db
    .select({ id: kpiCriteria.id, code: kpiCriteria.code })
    .from(kpiCriteria)
    .innerJoin(kpiBlocks, eq(kpiBlocks.id, kpiCriteria.blockId))
    .where(eq(kpiBlocks.versionId, versionId));
  return new Set(rows.filter((r) => r.id !== exceptId).map((r) => r.code));
}

/* ── D-123: ish beruvchi modeli bloklari ── */

export async function addBBlock(ctx: Actor, versionId: unknown, input: { code: unknown; name: unknown }): Promise<void> {
  need(ctx, "kpi.models.manage");
  const vid = uuid(versionId, "Versiya", "versionId");
  const d = await draftOf(vid);
  if (d.part !== "B") return fail("Vazirlik nizomi bloklari normativ — o'zgartirib bo'lmaydi");
  const code = text(input.code, "Blok kodi", "blockCode", { max: 8 });
  if (!BLOCK_CODE_RE.test(code)) return fail("Blok kodi: harf/raqam, . _ - (≤8)", "blockCode");
  const name = text(input.name, "Blok nomi", "blockName", { max: 160 });
  const blocks = await db.select({ code: kpiBlocks.code, sort: kpiBlocks.sortOrder }).from(kpiBlocks).where(eq(kpiBlocks.versionId, vid));
  if (blocks.some((b) => b.code === code)) return conflict(`Blok kodi takrorlangan: ${code}`);
  if (blocks.length >= 20) return fail("Ko'pi bilan 20 ta blok");
  await db.insert(kpiBlocks).values({ versionId: vid, code, name: { uz: name }, maxScore: 0, evaluatorRole: null, sortOrder: blocks.reduce((m, b) => Math.max(m, b.sort), 0) + 1 });
  await audit(ctx, "kpi.block.create", "kpi_model_version", vid, { code, name });
}

export async function updateBBlock(ctx: Actor, versionId: unknown, blockId: unknown, input: { code: unknown; name: unknown }): Promise<void> {
  need(ctx, "kpi.models.manage");
  const vid = uuid(versionId, "Versiya", "versionId");
  const bid = uuid(blockId, "Blok", "blockId");
  const d = await draftOf(vid);
  if (d.part !== "B") return fail("Vazirlik nizomi bloklari normativ — o'zgartirib bo'lmaydi");
  const code = text(input.code, "Blok kodi", "blockCode", { max: 8 });
  if (!BLOCK_CODE_RE.test(code)) return fail("Blok kodi: harf/raqam, . _ - (≤8)", "blockCode");
  const name = text(input.name, "Blok nomi", "blockName", { max: 160 });
  const [cur] = await db.select().from(kpiBlocks).where(and(eq(kpiBlocks.id, bid), eq(kpiBlocks.versionId, vid))).limit(1);
  if (!cur) return notFound("Blok topilmadi");
  const [dup] = await db.select({ id: kpiBlocks.id }).from(kpiBlocks).where(and(eq(kpiBlocks.versionId, vid), eq(kpiBlocks.code, code), ne(kpiBlocks.id, bid))).limit(1);
  if (dup) return conflict(`Blok kodi takrorlangan: ${code}`);
  await db.update(kpiBlocks).set({ code, name: { uz: name } }).where(eq(kpiBlocks.id, bid));
  await audit(ctx, "kpi.block.update", "kpi_model_version", vid, { code, name }, { code: cur.code, name: cur.name.uz });
}

export async function deleteBBlock(ctx: Actor, versionId: unknown, blockId: unknown): Promise<void> {
  need(ctx, "kpi.models.manage");
  const vid = uuid(versionId, "Versiya", "versionId");
  const bid = uuid(blockId, "Blok", "blockId");
  const d = await draftOf(vid);
  if (d.part !== "B") return fail("Vazirlik nizomi bloklari normativ — o'chirib bo'lmaydi");
  const [cnt] = await db.select({ n: sql<number>`count(*)::int` }).from(kpiCriteria).where(eq(kpiCriteria.blockId, bid));
  if ((cnt?.n ?? 0) > 0) return conflict("Blokda mezonlar bor — avval ularni o'chiring yoki boshqa blokka o'tkazing");
  const all = await db.select({ id: kpiBlocks.id }).from(kpiBlocks).where(eq(kpiBlocks.versionId, vid));
  if (all.length <= 1) return fail("Kamida bitta blok qolishi kerak");
  const del = await db.delete(kpiBlocks).where(and(eq(kpiBlocks.id, bid), eq(kpiBlocks.versionId, vid))).returning({ code: kpiBlocks.code });
  if (!del.length) return notFound("Blok topilmadi");
  await audit(ctx, "kpi.block.delete", "kpi_model_version", vid, { code: del[0].code });
}

async function syncBlockMax(tx: Tx, blockId: string) {
  await tx
    .update(kpiBlocks)
    .set({ maxScore: sql`(select coalesce(sum(${kpiCriteria.maxScore}), 0) from ${kpiCriteria} where ${kpiCriteria.blockId} = ${blockId})` })
    .where(eq(kpiBlocks.id, blockId));
}

export async function addBCriterion(ctx: Actor, versionId: unknown, input: BCriterionInput): Promise<void> {
  need(ctx, "kpi.models.manage");
  const id = uuid(versionId, "Versiya", "versionId");
  const d = await draftOf(id);
  if (d.part !== "B") return fail("A-blok mezonlari normativ — o'zgartirib bo'lmaydi (501-ilova2 §3)");
  const blk = await bBlockOf(db, id, input.blockId);
  const existing = await db.select({ code: kpiCriteria.code, sort: kpiCriteria.sortOrder }).from(kpiCriteria).where(eq(kpiCriteria.blockId, blk.id));
  const c = await parseBCriterion(input, existing.reduce((m, x) => Math.max(m, x.sort), 0) + 1, await scoringOf(id));
  if ((await versionCodes(id)).has(c.code)) return conflict(`Kod takrorlangan: ${c.code}`);
  await db.transaction(async (tx) => {
    await tx.insert(kpiCriteria).values(criterionRow(blk.id, c));
    await syncBlockMax(tx, blk.id);
  });
  await audit(ctx, "kpi.criterion.create", "kpi_model_version", id, { code: c.code, kind: c.kind, max: c.max, weight: c.weight });
}

export async function updateBCriterion(ctx: Actor, versionId: unknown, criterionId: unknown, input: BCriterionInput): Promise<void> {
  need(ctx, "kpi.models.manage");
  const vid = uuid(versionId, "Versiya", "versionId");
  const cid = uuid(criterionId, "Mezon", "criterionId");
  const d = await draftOf(vid);
  if (d.part !== "B") return fail("A-blok mezonlari normativ — o'zgartirib bo'lmaydi (501-ilova2 §3)");
  const [cur] = await db
    .select({ c: kpiCriteria })
    .from(kpiCriteria)
    .innerJoin(kpiBlocks, eq(kpiBlocks.id, kpiCriteria.blockId))
    .where(and(eq(kpiCriteria.id, cid), eq(kpiBlocks.versionId, vid)))
    .limit(1)
    .then((r) => r.map((x) => x.c));
  if (!cur) return notFound("Mezon topilmadi");
  const blk = typeof input.blockId === "string" && input.blockId ? await bBlockOf(db, vid, input.blockId) : await bBlockOf(db, vid, cur.blockId);
  const c = await parseBCriterion(input, cur.sortOrder, await scoringOf(vid));
  if ((await versionCodes(vid, cid)).has(c.code)) return conflict(`Kod takrorlangan: ${c.code}`);
  await db.transaction(async (tx) => {
    const row = criterionRow(blk.id, c);
    await tx.update(kpiCriteria).set(row).where(eq(kpiCriteria.id, cid));
    await syncBlockMax(tx, blk.id);
    if (cur.blockId !== blk.id) await syncBlockMax(tx, cur.blockId);
  });
  await audit(ctx, "kpi.criterion.update", "kpi_model_version", vid, { code: c.code, kind: c.kind, max: c.max, weight: c.weight }, { code: cur.code, max: n(cur.maxScore), weight: n(cur.weight) });
}

export async function deleteBCriterion(ctx: Actor, versionId: unknown, criterionId: unknown): Promise<void> {
  need(ctx, "kpi.models.manage");
  const vid = uuid(versionId, "Versiya", "versionId");
  const cid = uuid(criterionId, "Mezon", "criterionId");
  const d = await draftOf(vid);
  if (d.part !== "B") return fail("A-blok mezonlari normativ — o'chirib bo'lmaydi");
  const blocks = await db.select({ id: kpiBlocks.id }).from(kpiBlocks).where(eq(kpiBlocks.versionId, vid));
  const del = await db.transaction(async (tx) => {
    const r = await tx
      .delete(kpiCriteria)
      .where(and(eq(kpiCriteria.id, cid), inArray(kpiCriteria.blockId, blocks.map((b) => b.id))))
      .returning({ code: kpiCriteria.code, blockId: kpiCriteria.blockId });
    if (r[0]) await syncBlockMax(tx, r[0].blockId);
    return r[0];
  });
  if (!del) return notFound("Mezon topilmadi");
  await audit(ctx, "kpi.criterion.delete", "kpi_model_version", vid, { code: del.code });
}

/** Nashr: tekshiruv yashil + tasdiqlovchi hujjat № va sana (NORMATIVE §2: ichki hujjat raqami). Oldingi nashr → `archived`. */
export type PublishInput = {
  docNumber: unknown;
  docDate: unknown;
  effectiveFrom?: unknown;
  /** D-123: ish beruvchi modeli uchun MAJBURIY — tasdiqlagan shaxs lavozimi, F.I.O. va ichki buyruq fayli (PDF ≤ 5 MB). */
  approverPosition?: unknown;
  approverName?: unknown;
  docFile?: File | null;
};

export async function publishVersion(ctx: Actor, versionId: unknown, input: PublishInput): Promise<{ modelHash: string }> {
  need(ctx, "kpi.models.manage");
  const id = uuid(versionId, "Versiya", "versionId");
  const d = await draftOf(id);
  const employer = d.part === "B";
  const docNumber = text(input.docNumber, employer ? "Ichki buyruq raqami" : "Tasdiqlovchi hujjat №", "docNumber", { max: 40 });
  if (!DOC_RE.test(docNumber)) return fail("Hujjat №: harf, raqam, - / . № (≤40)", "docNumber");
  const docDate = ymd(input.docDate, "Hujjat sanasi", "docDate");
  if (docDate > todayTashkent()) return fail("Hujjat sanasi kelajakda bo'lishi mumkin emas", "docDate");
  const effectiveFrom = optYmd(input.effectiveFrom, "Kuchga kirish sanasi", "effectiveFrom") ?? docDate;
  if (effectiveFrom < docDate) return fail("Kuchga kirish sanasi hujjat sanasidan oldin bo'lmaydi", "effectiveFrom");
  let approverPosition: string | null = null;
  let approverName: string | null = null;
  if (employer) {
    approverPosition = text(input.approverPosition, "Tasdiqlagan shaxs lavozimi", "approverPosition", { min: 3, max: 120 });
    approverName = text(input.approverName, "Tasdiqlagan shaxs F.I.O.", "approverName", { min: 5, max: 120 });
    const f = input.docFile;
    if (!f || typeof f !== "object" || !("size" in f) || f.size === 0) return fail("Ichki buyruq fayli (PDF) majburiy", "docFile");
    if (f.size > PDF_MAX_BYTES) return fail("Buyruq fayli 5 MB dan katta", "docFile");
  }
  const def = await loadModelDef(id);
  if (!def) return notFound("Versiya topilmadi");
  const issues = validateVersion(def);
  if (issues.length) return fail(`Tekshiruvdan o'tmadi: ${issues.slice(0, 3).map((i) => i.message).join("; ")}${issues.length > 3 ? ` (+${issues.length - 3})` : ""}`);
  let approvalDocFileId: string | null = null;
  if (employer && input.docFile) {
    const buf = new Uint8Array(await input.docFile.arrayBuffer());
    if (sniffMime(buf, input.docFile.name) !== "application/pdf") return fail("Buyruq fayli PDF bo'lishi kerak", "docFile");
    approvalDocFileId = (await storeFile({ userId: ctx.userId, tutorId: ctx.tutorId, grants: ctx.grants }, buf, input.docFile.name, "application/pdf", "kpi")).id;
  }
  const modelHash = computeModelHash({ ...def, status: "published" });
  await db.transaction(async (tx) => {
    await tx
      .update(kpiModelVersions)
      .set({ status: "archived" })
      .where(and(eq(kpiModelVersions.modelId, d.v.modelId), eq(kpiModelVersions.status, "published")));
    await tx
      .update(kpiModelVersions)
      .set({
        status: "published",
        approvalDocNumber: docNumber,
        approvalDocDate: docDate,
        effectiveFrom,
        ...(employer ? { approverPosition, approverName, approvalDocFileId } : {}),
        modelHash,
        publishedAt: new Date(),
        publishedBy: ctx.userId,
        version: sql`${kpiModelVersions.version} + 1`,
      })
      .where(eq(kpiModelVersions.id, id));
  });
  await audit(ctx, "kpi.version.publish", "kpi_model_version", id, { docNumber, docDate, effectiveFrom, modelHash, ...(employer ? { approverPosition, approverName, approvalDocFileId } : {}) });
  return { modelHash };
}

/** Faol model (har qism uchun bitta). Nashr qilingan versiya talab qilinadi. Ochiq davrlar o'z versiyasida qoladi. */
export async function activateModel(ctx: Actor, modelId: unknown): Promise<void> {
  need(ctx, "kpi.models.manage");
  const id = uuid(modelId, "Model", "modelId");
  const [m] = await db.select().from(kpiModels).where(and(eq(kpiModels.id, id), isNull(kpiModels.deletedAt))).limit(1);
  if (!m) return notFound("Model topilmadi");
  const [pub] = await db.select({ id: kpiModelVersions.id }).from(kpiModelVersions).where(and(eq(kpiModelVersions.modelId, id), eq(kpiModelVersions.status, "published"))).limit(1);
  if (!pub) return fail("Avval versiyani nashr qiling — faqat nashr qilingan model faol bo'ladi");
  await db.transaction(async (tx) => {
    await tx.update(kpiModels).set({ isActive: false }).where(and(eq(kpiModels.part, m.part), eq(kpiModels.isActive, true)));
    await tx.update(kpiModels).set({ isActive: true }).where(eq(kpiModels.id, id));
  });
  await audit(ctx, "kpi.model.activate", "kpi_model", id, { part: m.part, code: m.code });
}

/** A-shablonlar ro'yxati (qaysilari hali yaratilmagan). */
export async function aTemplateOptions(): Promise<{ code: ATemplateCode; name: string; legalBasis: string; textVerified: boolean; created: boolean; criteria: number }[]> {
  const existing = new Set((await db.select({ code: kpiModels.code }).from(kpiModels)).map((r) => r.code));
  return Object.values(A_TEMPLATES).map((t) => ({
    code: t.code,
    name: t.name,
    legalBasis: t.legalBasis,
    textVerified: t.textVerified,
    created: existing.has(t.code),
    criteria: t.content.blocks.reduce((s, b) => s + b.criteria.length, 0),
  }));
}
