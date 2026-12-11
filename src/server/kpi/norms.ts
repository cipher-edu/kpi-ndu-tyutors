/**
 * D-123 · KPI bajarish normalari (Sozlamalar → "KPI bajarish normalari", `/settings/kpi-norms`).
 * Har mezon uchun HAR CHORAK alohida: kerakli ko'rsatkich (son/%), birlik, ball qoidasi (proporsional / pog'onali / ha-yo'q /
 * birlik × ball), perUnit/cap. Max ball O'ZGARMAYDI (nizom). Saqlash — `kpi_period_norms` (davr × qism × mezon kodi);
 * nashr qilingan model versiyasi buzilmaydi. Dvigatel: davr normasi bor → shuni, yo'q → model config (`applyPeriodNorms`).
 * Yopilgan/arxiv chorak normasi o'zgarmaydi. Ruxsat — `kpi.models.manage`. Har o'zgarish — audit `kpi.norms.update`.
 */
import "server-only";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../../db/client";
import { kpiModels, kpiModelVersions, kpiPeriodNorms, kpiPeriods } from "../../db/schema/kpi";
import { appSettings } from "../../db/schema/settings";
import { PeriodClosedError, ValidationError } from "../http/errors";
import { audit, type Actor, type RequestMeta } from "../http/service";
import { hasPermission, requirePermission } from "../rbac";
import { listNormYears } from "../visits/norms";
import type { CriterionNorm, KpiModelVersionDef } from "./engine";
import { loadModelDef } from "./model";
import { normSupported, parseNorm, rulesFor } from "./norms-apply";

export const NORM_SETTINGS_KEY = "kpi.norms";
export type NormSettings = { suggestScore: boolean };
const LOCKED = ["closed", "archived"];

export function canManageKpiNorms(actor: Actor): boolean {
  return hasPermission(actor, "kpi.models.manage");
}

export async function getNormSettings(): Promise<NormSettings> {
  const [r] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, NORM_SETTINGS_KEY)).limit(1);
  const v = (r?.value ?? {}) as { suggestScore?: unknown };
  return { suggestScore: v.suggestScore === undefined ? true : v.suggestScore === true };
}

export async function saveNormSettings(actor: Actor, input: { suggestScore: boolean }, meta: RequestMeta = {}): Promise<void> {
  requirePermission(actor, "kpi.models.manage");
  const before = await getNormSettings();
  const value = { suggestScore: input.suggestScore === true };
  await db
    .insert(appSettings)
    .values({ key: NORM_SETTINGS_KEY, value, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actor.userId, updatedAt: new Date() } });
  await audit(actor, { action: "kpi.norms.settings", entity: "app_settings", entityId: null, before, after: value }, meta);
}

/** Davr normalari: qism → (mezon kodi → norma). */
export async function loadPeriodNorms(periodId: string): Promise<{ A: Map<string, CriterionNorm>; B: Map<string, CriterionNorm> }> {
  const rows = await db.select().from(kpiPeriodNorms).where(eq(kpiPeriodNorms.periodId, periodId));
  const out = { A: new Map<string, CriterionNorm>(), B: new Map<string, CriterionNorm>() };
  for (const r of rows) (r.part === "B" ? out.B : out.A).set(r.criterionCode, r.norm as unknown as CriterionNorm);
  return out;
}

/* ═════════════════════ Matritsa (UI) ═════════════════════ */

export type NormQuarter = { id: string; no: number; name: string; status: string; locked: boolean; versionId: string | null };
export type NormCriterionView = {
  code: string;
  name: string;
  description: string | null;
  kind: string;
  max: number;
  step: number;
  supported: boolean;
  rules: CriterionNorm["rule"][];
  /** Model config'i (norma yo'q bo'lsa amal qiladi). */
  modelRule: string;
  /** Kichik mezonlar (manual_scale darajalari). */
  levels: { score: number; label: string }[];
  /** quantity_capped birligi (standart birlik nomi). */
  unitLabel: string | null;
  defaultUnit: "count" | "pct";
};
export type NormBlockView = { code: string; name: string; max: number; criteria: NormCriterionView[] };

export type NormsMatrixDto = {
  years: { key: string; name: string }[];
  year: { key: string; name: string } | null;
  part: "A" | "B";
  quarters: NormQuarter[];
  model: { versionId: string; label: string; attached: boolean } | null;
  blocks: NormBlockView[];
  /** periodId → kod → norma. */
  cells: Record<string, Record<string, CriterionNorm>>;
  /** periodId → shu chorak versiyasidagi kodlar (`null` — versiya biriktirilmagan, hammasi ruxsat). */
  available: Record<string, string[] | null>;
  settings: NormSettings;
};

function modelRuleText(c: KpiModelVersionDef["blocks"][number]["criteria"][number]): string {
  switch (c.kind) {
    case "auto_metric":
      return c.config.transform === "linear_to_threshold" ? `Avtomatik: ${c.config.threshold}${c.config.unit === "pct" ? "%" : ""}+ → ${c.max} ball (chiziqli)` : `Avtomatik: ${c.config.ranges?.length ?? 0} oraliq`;
    case "quantity_capped":
      return `${c.config.perUnit} ball × ${c.config.unit.uz}, ≤ ${c.config.cap}`;
    case "range":
      return `${c.config.ranges.length} oraliq`;
    case "manual_scale":
      return `Komissiya bahosi 0…${c.max} (qadam ${c.config.step})`;
    case "boolean":
      return `Dalil tasdiqlansa ${c.max}`;
    case "survey":
      return "Anonim so'rovnoma (norma qo'llanmaydi)";
    case "competitive":
      return "Raqobat (norma qo'llanmaydi)";
  }
}

async function versionLabel(versionId: string): Promise<string> {
  const [v] = await db
    .select({ no: kpiModelVersions.versionNo, name: kpiModels.name, doc: kpiModelVersions.approvalDocNumber })
    .from(kpiModelVersions)
    .innerJoin(kpiModels, eq(kpiModels.id, kpiModelVersions.modelId))
    .where(eq(kpiModelVersions.id, versionId))
    .limit(1);
  return v ? `${v.name.uz} · v${v.no}${v.doc ? ` (№ ${v.doc})` : ""}` : "—";
}

/** Qism uchun ma'lumotnoma versiyasi: choraklarda biriktirilgan (eng ko'p) → faol modelning nashr qilingan versiyasi. */
async function referenceVersion(part: "A" | "B", quarterVersions: (string | null)[]): Promise<{ id: string; attached: boolean } | null> {
  const counts = new Map<string, number>();
  for (const v of quarterVersions) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (top) return { id: top, attached: true };
  const [v] = await db
    .select({ id: kpiModelVersions.id })
    .from(kpiModelVersions)
    .innerJoin(kpiModels, eq(kpiModels.id, kpiModelVersions.modelId))
    .where(and(eq(kpiModels.part, part), eq(kpiModelVersions.status, "published"), isNull(kpiModels.deletedAt), isNull(kpiModelVersions.deletedAt)))
    .orderBy(desc(kpiModels.isActive), desc(kpiModelVersions.publishedAt))
    .limit(1);
  return v ? { id: v.id, attached: false } : null;
}

export async function getNormsMatrix(actor: Actor, opts: { year?: string | null; part?: string | null } = {}, today = new Date().toISOString().slice(0, 10)): Promise<NormsMatrixDto> {
  requirePermission(actor, "kpi.models.manage");
  const part: "A" | "B" = opts.part === "B" ? "B" : "A";
  const years = await listNormYears();
  const y = years.find((x) => x.key === opts.year) ?? years.find((x) => x.quarters.some((q) => q.startsOn <= today && q.endsOn >= today)) ?? years[0] ?? null;
  const settings = await getNormSettings();
  const empty: NormsMatrixDto = { years: years.map((x) => ({ key: x.key, name: x.name })), year: y ? { key: y.key, name: y.name } : null, part, quarters: [], model: null, blocks: [], cells: {}, available: {}, settings };
  if (!y) return empty;
  const qIds = y.quarters.map((q) => q.id);
  const prow = qIds.length ? await db.select({ id: kpiPeriods.id, a: kpiPeriods.aVersionId, b: kpiPeriods.bVersionId }).from(kpiPeriods).where(inArray(kpiPeriods.id, qIds)) : [];
  const vOf = new Map(prow.map((p) => [p.id, part === "B" ? p.b : p.a]));
  const quarters: NormQuarter[] = y.quarters.map((q) => ({ id: q.id, no: q.no, name: q.name, status: q.status, locked: LOCKED.includes(q.status), versionId: vOf.get(q.id) ?? null }));
  const ref = await referenceVersion(part, quarters.map((q) => q.versionId));
  const def = ref ? await loadModelDef(ref.id) : null;
  const available: NormsMatrixDto["available"] = {};
  const codesByVersion = new Map<string, string[]>();
  for (const q of quarters) {
    if (!q.versionId) {
      available[q.id] = null;
      continue;
    }
    if (!codesByVersion.has(q.versionId)) {
      const d = q.versionId === ref?.id ? def : await loadModelDef(q.versionId);
      codesByVersion.set(q.versionId, d ? d.blocks.flatMap((b) => b.criteria.map((c) => c.code)) : []);
    }
    available[q.id] = codesByVersion.get(q.versionId)!;
  }
  const blocks: NormBlockView[] = (def?.blocks ?? [])
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((b) => ({
      code: b.code,
      name: b.name.uz,
      max: b.max,
      criteria: [...b.criteria]
        .sort((a, c) => a.sortOrder - c.sortOrder)
        .map((c) => ({
          code: c.code,
          name: c.name.uz,
          description: null,
          kind: c.kind,
          max: c.max,
          step: c.kind === "manual_scale" ? Number(c.config.step) || 0.5 : 0.5,
          supported: normSupported(c.kind),
          rules: rulesFor(c.kind),
          modelRule: modelRuleText(c),
          levels: c.kind === "manual_scale" ? (c.config.levels ?? []).map((l) => ({ score: l.score, label: l.label.uz })) : [],
          unitLabel: c.kind === "quantity_capped" ? c.config.unit.uz : null,
          defaultUnit: (c.kind === "auto_metric" || c.kind === "range") && c.config.unit === "pct" ? "pct" : "count",
        })),
    }));
  const cells: NormsMatrixDto["cells"] = {};
  if (qIds.length) {
    const rows = await db.select().from(kpiPeriodNorms).where(and(inArray(kpiPeriodNorms.periodId, qIds), eq(kpiPeriodNorms.part, part)));
    for (const r of rows) (cells[r.periodId] ??= {})[r.criterionCode] = r.norm as unknown as CriterionNorm;
  }
  return { ...empty, quarters, model: ref ? { versionId: ref.id, label: await versionLabel(ref.id), attached: ref.attached } : null, blocks, cells, available };
}

/* ═════════════════════ Saqlash ═════════════════════ */

export type NormChange = { periodId: string; code: string; norm: unknown | null };

/**
 * O'zgarishlarni saqlaydi (`norm = null` → norma o'chiriladi, model config amal qiladi). Faqat o'zgargan kataklar yoziladi.
 * Tekshiruv: chorak (kind=quarter), yopilmagan; mezon shu chorak versiyasida (yo'q bo'lsa — ma'lumotnoma versiyasida) bor;
 * qoida mezon turiga mos; pog'ona/cap ≤ max (max o'zgarmaydi).
 */
export async function saveNorms(actor: Actor, input: { part: unknown; changes: unknown }, meta: RequestMeta = {}): Promise<{ changed: number; periods: string[] }> {
  requirePermission(actor, "kpi.models.manage");
  const part: "A" | "B" = input.part === "B" ? "B" : "A";
  if (!Array.isArray(input.changes)) throw new ValidationError("Normalar noto'g'ri", { norms: "Ro'yxat kutilgan" });
  if (input.changes.length > 600) throw new ValidationError("Bir martada juda ko'p o'zgarish", { norms: "≤ 600" });
  const changes = input.changes as NormChange[];
  const uuidRe = /^[0-9a-f-]{36}$/i;
  for (const c of changes) {
    if (!c || typeof c !== "object" || typeof c.periodId !== "string" || !uuidRe.test(c.periodId) || typeof c.code !== "string" || !c.code || c.code.length > 32) {
      throw new ValidationError("Normalar noto'g'ri", { norms: "Chorak yoki mezon kodi noto'g'ri" });
    }
  }
  if (!changes.length) return { changed: 0, periods: [] };
  const pids = [...new Set(changes.map((c) => c.periodId))];
  const periods = await db.select().from(kpiPeriods).where(and(inArray(kpiPeriods.id, pids), isNull(kpiPeriods.deletedAt)));
  const pm = new Map(periods.map((p) => [p.id, p]));
  const defs = new Map<string, KpiModelVersionDef | null>();
  const defOf = async (versionId: string) => {
    if (!defs.has(versionId)) defs.set(versionId, await loadModelDef(versionId));
    return defs.get(versionId) ?? null;
  };
  const fallback = await referenceVersion(part, []);
  const existing = await db.select().from(kpiPeriodNorms).where(and(inArray(kpiPeriodNorms.periodId, pids), eq(kpiPeriodNorms.part, part)));
  const ex = new Map(existing.map((r) => [`${r.periodId}:${r.criterionCode}`, r]));
  const out: { periodId: string; code: string; before: CriterionNorm | null; after: CriterionNorm | null }[] = [];
  for (const ch of changes) {
    const p = pm.get(ch.periodId);
    if (!p || p.kind !== "quarter") throw new ValidationError("Chorak topilmadi", { norms: "Chorak noto'g'ri" });
    const versionId = (part === "B" ? p.bVersionId : p.aVersionId) ?? fallback?.id ?? null;
    const def = versionId ? await defOf(versionId) : null;
    const crit = def?.blocks.flatMap((b) => b.criteria).find((c) => c.code === ch.code);
    if (!crit) throw new ValidationError(`Mezon topilmadi: ${ch.code}`, { norms: `"${p.name}" modelida ${ch.code} mezoni yo'q` });
    const old = ex.get(`${p.id}:${ch.code}`);
    const before = old ? (old.norm as unknown as CriterionNorm) : null;
    let after: CriterionNorm | null = null;
    if (ch.norm !== null && ch.norm !== undefined) {
      const r = parseNorm(ch.norm, { code: crit.code, kind: crit.kind, max: crit.max });
      if ("error" in r) throw new ValidationError(r.error, { norms: r.error });
      after = r.norm;
    }
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    if (LOCKED.includes(p.status)) throw new PeriodClosedError(`"${p.name}" yopilgan — uning normalarini o'zgartirib bo'lmaydi`);
    out.push({ periodId: p.id, code: crit.code, before, after });
  }
  if (!out.length) return { changed: 0, periods: [] };
  await db.transaction(async (tx) => {
    for (const ch of out) {
      if (ch.after === null) {
        await tx.delete(kpiPeriodNorms).where(and(eq(kpiPeriodNorms.periodId, ch.periodId), eq(kpiPeriodNorms.part, part), eq(kpiPeriodNorms.criterionCode, ch.code)));
      } else {
        const norm = ch.after as unknown as Record<string, unknown>;
        await tx
          .insert(kpiPeriodNorms)
          .values({ periodId: ch.periodId, part, criterionCode: ch.code, norm, updatedBy: actor.userId })
          .onConflictDoUpdate({ target: [kpiPeriodNorms.periodId, kpiPeriodNorms.part, kpiPeriodNorms.criterionCode], set: { norm, updatedBy: actor.userId, updatedAt: new Date() } });
      }
    }
  });
  const touched = [...new Set(out.map((c) => c.periodId))];
  await audit(actor, { action: "kpi.norms.update", entity: "kpi_period_norms", entityId: touched.length === 1 ? touched[0] : null, after: { part, changes: out } }, meta);
  return { changed: out.length, periods: touched };
}

/** Bitta mezonning davr normasi (komissiya baholash oynasi, tyutor sahifasi). */
export async function criterionNorm(periodId: string, part: "A" | "B", code: string): Promise<CriterionNorm | null> {
  const [r] = await db
    .select({ norm: kpiPeriodNorms.norm })
    .from(kpiPeriodNorms)
    .where(and(eq(kpiPeriodNorms.periodId, periodId), eq(kpiPeriodNorms.part, part), eq(kpiPeriodNorms.criterionCode, code)))
    .limit(1);
  return r ? (r.norm as unknown as CriterionNorm) : null;
}
