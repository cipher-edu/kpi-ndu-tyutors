/**
 * D-131 · KPI dalil qoidalari sozlamasi (`/settings/kpi-evidence`) — `app_settings['kpi.evidence']`:
 *   `{ maxEntries?: 1–50, filesPerEntry: 1–5, maxFileMb: 0.5–2, perCriterion: { [criterionCode]: 1–50 } }`.
 * Yozuvlar chegarasi tartibi: perCriterion[code] → mezon `config.maxEntries` → umumiy `maxEntries` → 10 (quantity_capped —
 * kamida ⌈cap/perUnit⌉; mutlaq 50). Nashr qilingan model O'ZGARMAYDI (mezon bo'yicha qiymat sozlamada saqlanadi).
 * Fayl chegaralari (yozuvga fayl soni, fayl hajmi) — server (`files.ts`) va klient (props) shu yerdan o'qiydi; 2 MB dan oshmaydi.
 * Kamaytirilsa — mavjud yozuv/fayllar SAQLANADI, faqat yangi qo'shish bloklanadi. Ruxsat — `kpi.models.manage` yoki `settings.manage`.
 */
import "server-only";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { kpiBlocks, kpiCriteria, kpiModels, kpiModelVersions } from "../../db/schema/kpi";
import { appSettings } from "../../db/schema/settings";
import { ForbiddenError, ValidationError } from "../http/errors";
import { audit, type Actor, type RequestMeta } from "../http/service";
import { hasPermission } from "../rbac";
import { criterionNeedsEvidence } from "./submissions";
import {
  EVIDENCE_BOUNDS,
  EVIDENCE_SETTINGS_KEY,
  fileLimitsOf,
  maxEntriesFor,
  maxEntriesSource,
  minEntriesFor,
  parseEvidenceSettings,
  type EvidenceFileLimits,
  type EvidenceSettings,
} from "./evidence-rules";

export function canManageEvidenceSettings(actor: Actor): boolean {
  return hasPermission(actor, "kpi.models.manage") || hasPermission(actor, "settings.manage");
}

export async function getEvidenceSettings(): Promise<EvidenceSettings> {
  const [r] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, EVIDENCE_SETTINGS_KEY)).limit(1);
  return parseEvidenceSettings(r?.value);
}

export async function getEvidenceFileLimits(): Promise<EvidenceFileLimits> {
  return fileLimitsOf(await getEvidenceSettings());
}

/** Mezon uchun amaldagi yozuvlar chegarasi (tartib — yuqorida). */
export async function maxEntriesForCriterion(c: { code?: string | null; kind: string; config: Record<string, unknown> }, settings?: EvidenceSettings): Promise<number> {
  const s = settings ?? (await getEvidenceSettings());
  return maxEntriesFor(c.kind, c.config, s.maxEntries, c.code ? s.perCriterion[c.code] : null);
}

/* ═════════════════════ Jadval (UI) ═════════════════════ */

export type EvidenceCriterionRow = {
  code: string;
  name: string;
  kind: string;
  /** Mezon bo'yicha sozlama (yo'q — null). */
  override: number | null;
  /** Model config'idagi qiymat (nashr qilingan, o'zgarmaydi). */
  modelValue: number | null;
  /** quantity_capped minimumi ⌈cap/perUnit⌉. */
  min: number | null;
  effective: number;
  source: ReturnType<typeof maxEntriesSource>;
};
export type EvidenceBlockRow = { part: "A" | "B"; code: string; name: string; criteria: EvidenceCriterionRow[] };
export type EvidenceSettingsView = { settings: EvidenceSettings; models: { part: "A" | "B"; label: string }[]; blocks: EvidenceBlockRow[] };

/** Faol modellarning eng so'nggi nashr qilingan versiyasidagi dalil talab qiladigan mezonlar. */
async function activeEvidenceCriteria() {
  const versions = await db
    .select({ id: kpiModelVersions.id, part: kpiModels.part, no: kpiModelVersions.versionNo, name: kpiModels.name })
    .from(kpiModelVersions)
    .innerJoin(kpiModels, eq(kpiModels.id, kpiModelVersions.modelId))
    .where(and(eq(kpiModels.isActive, true), eq(kpiModelVersions.status, "published"), isNull(kpiModels.deletedAt), isNull(kpiModelVersions.deletedAt)))
    .orderBy(kpiModels.part, desc(kpiModelVersions.publishedAt));
  const byPart = new Map<string, (typeof versions)[number]>();
  for (const v of versions) if (!byPart.has(v.part)) byPart.set(v.part, v);
  const picked = [...byPart.values()].sort((a, b) => a.part.localeCompare(b.part));
  if (!picked.length) return { models: [], rows: [] };
  const rows = await db
    .select({
      versionId: kpiBlocks.versionId,
      blockCode: kpiBlocks.code,
      blockName: kpiBlocks.name,
      blockSort: kpiBlocks.sortOrder,
      code: kpiCriteria.code,
      name: kpiCriteria.name,
      kind: kpiCriteria.kind,
      config: kpiCriteria.config,
      evidenceRequired: kpiCriteria.evidenceRequired,
      sort: kpiCriteria.sortOrder,
    })
    .from(kpiCriteria)
    .innerJoin(kpiBlocks, eq(kpiBlocks.id, kpiCriteria.blockId))
    .where(inArray(kpiBlocks.versionId, picked.map((v) => v.id)))
    .orderBy(kpiBlocks.sortOrder, kpiCriteria.sortOrder);
  const partOf = new Map(picked.map((v) => [v.id, (v.part === "B" ? "B" : "A") as "A" | "B"]));
  return {
    models: picked.map((v) => ({ part: (v.part === "B" ? "B" : "A") as "A" | "B", label: `${v.name.uz} · v${v.no}` })),
    rows: rows.filter((r) => criterionNeedsEvidence(r.kind, r.evidenceRequired)).map((r) => ({ ...r, part: partOf.get(r.versionId)! })),
  };
}

export async function getEvidenceSettingsView(actor: Actor): Promise<EvidenceSettingsView> {
  if (!canManageEvidenceSettings(actor)) throw new ForbiddenError();
  const settings = await getEvidenceSettings();
  const { models, rows } = await activeEvidenceCriteria();
  const blocks: EvidenceBlockRow[] = [];
  for (const part of ["A", "B"] as const) {
    for (const r of rows.filter((x) => x.part === part)) {
      let b = blocks.find((x) => x.part === part && x.code === r.blockCode);
      if (!b) blocks.push((b = { part, code: r.blockCode, name: r.blockName.uz, criteria: [] }));
      const override = settings.perCriterion[r.code] ?? null;
      const mv = Number(r.config?.maxEntries);
      b.criteria.push({
        code: r.code,
        name: r.name.uz,
        kind: r.kind,
        override,
        modelValue: Number.isFinite(mv) && mv >= 1 ? Math.floor(mv) : null,
        min: minEntriesFor(r.kind, r.config),
        effective: maxEntriesFor(r.kind, r.config, settings.maxEntries, override),
        source: maxEntriesSource(r.config, settings.maxEntries, override),
      });
    }
  }
  return { settings, models, blocks };
}

/* ═════════════════════ Saqlash ═════════════════════ */

const intField = (label: string, b: { min: number; max: number }) =>
  z.coerce.number({ error: `${label}: son kiriting` }).int(`${label}: butun son`).min(b.min, `${label}: ${b.min}–${b.max}`).max(b.max, `${label}: ${b.min}–${b.max}`);

/** Bo'sh qator/null → null, aks holda butun son chegarada. */
const optInt = (label: string, b: { min: number; max: number }) => z.preprocess((v) => (v === "" || v === null || v === undefined ? null : v), intField(label, b).nullable());

/** Saqlash sxemasi (forma → JSON). `maxEntries` bo'sh → null (standart 10). `perCriterion[code]` bo'sh/null → o'chiriladi. */
export const evidenceSettingsSchema = z.object({
  maxEntries: optInt("Umumiy yozuvlar soni", EVIDENCE_BOUNDS.maxEntries),
  filesPerEntry: intField("Yozuvga fayllar soni", EVIDENCE_BOUNDS.filesPerEntry),
  maxFileMb: z.coerce
    .number({ error: "Fayl hajmi: son kiriting" })
    .min(EVIDENCE_BOUNDS.maxFileMb.min, `Fayl hajmi: ${EVIDENCE_BOUNDS.maxFileMb.min}–${EVIDENCE_BOUNDS.maxFileMb.max} MB`)
    .max(EVIDENCE_BOUNDS.maxFileMb.max, `Fayl hajmi: ${EVIDENCE_BOUNDS.maxFileMb.min}–${EVIDENCE_BOUNDS.maxFileMb.max} MB`)
    .transform((n) => Math.round(n * 10) / 10),
  perCriterion: z
    .record(z.string().trim().min(1).max(40), optInt("Mezon yozuvlari soni", EVIDENCE_BOUNDS.maxEntries))
    .default({}),
});
export type EvidenceSettingsInput = z.input<typeof evidenceSettingsSchema>;

export async function saveEvidenceSettings(actor: Actor, input: unknown, meta: RequestMeta = {}): Promise<EvidenceSettings> {
  if (!canManageEvidenceSettings(actor)) throw new ForbiddenError();
  const parsed = evidenceSettingsSchema.safeParse(input);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const i of parsed.error.issues) fields[i.path.join(".") || "_"] ??= i.message;
    throw new ValidationError(Object.values(fields)[0] ?? "Ma'lumotlar noto'g'ri", fields);
  }
  const p = parsed.data;
  const known = new Set((await activeEvidenceCriteria()).rows.map((r) => r.code));
  const before = await getEvidenceSettings();
  const per: Record<string, number> = {};
  // Faol modelda yo'q kodlar (eski versiya) — avvalgi qiymati saqlanadi; formadan kelgan noma'lum kod — xato.
  for (const [code, n] of Object.entries(before.perCriterion)) if (!known.has(code)) per[code] = n;
  for (const [code, n] of Object.entries(p.perCriterion)) {
    if (!known.has(code)) throw new ValidationError(`Mezon topilmadi: ${code}`, { [`perCriterion.${code}`]: "Mezon faol modelda yo'q" });
    if (n !== null) per[code] = n;
  }
  const value: EvidenceSettings = { maxEntries: p.maxEntries, filesPerEntry: p.filesPerEntry, maxFileMb: p.maxFileMb, perCriterion: per };
  await db
    .insert(appSettings)
    .values({ key: EVIDENCE_SETTINGS_KEY, value, updatedBy: actor.userId })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actor.userId, updatedAt: new Date() } });
  await audit(actor, { action: "kpi.evidence.settings", entity: "app_settings", entityId: null, before, after: value }, meta);
  return value;
}
