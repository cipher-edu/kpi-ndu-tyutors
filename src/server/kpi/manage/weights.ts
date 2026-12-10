/**
 * K2 · A/B og'irliklar to'plami (KP P3, ARCH §7.8, NORMATIVE §8): `total = A·wA + B·wB`, `wA + wB = 1`.
 * To'plam o'zgarmas (faqat yangi), hujjat № va sana majburiy (mehnat huquqi — oldindan tanishtirish).
 * B-model nashr qilinmagan bo'lsa `wB > 0` taqiqlangan. Toifa va ustama faqat A dan (501-ilova2 §8).
 */
import "server-only";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../../../db/client";
import { kpiModels, kpiModelVersions, kpiPeriods, kpiWeightSets } from "../../../db/schema/kpi";
import { users } from "../../../db/schema/auth";
import { audit, fail, n, need, num, text, todayTashkent, ymd, type Actor } from "./common";

export type WeightSetRow = {
  id: string;
  name: string;
  wA: number;
  wB: number;
  docNumber: string;
  docDate: string;
  approvedByName: string | null;
  createdAt: string;
  periods: { id: string; name: string }[];
};

export async function listWeightSets(): Promise<WeightSetRow[]> {
  const rows = await db
    .select({ w: kpiWeightSets, by: users.name })
    .from(kpiWeightSets)
    .leftJoin(users, eq(users.id, kpiWeightSets.approvedBy))
    .orderBy(desc(kpiWeightSets.docDate), desc(kpiWeightSets.createdAt));
  const ids = rows.map((r) => r.w.id);
  const periods = ids.length
    ? await db
        .select({ id: kpiPeriods.id, name: kpiPeriods.name, ws: kpiPeriods.weightSetId })
        .from(kpiPeriods)
        .where(and(isNull(kpiPeriods.deletedAt), inArray(kpiPeriods.weightSetId, ids)))
    : [];
  return rows.map(({ w, by }) => ({
    id: w.id,
    name: w.name,
    wA: n(w.wA),
    wB: n(w.wB),
    docNumber: w.docNumber,
    docDate: w.docDate,
    approvedByName: by ?? null,
    createdAt: w.createdAt.toISOString(),
    periods: periods.filter((p) => p.ws === w.id).map((p) => ({ id: p.id, name: p.name })),
  }));
}

export async function hasPublishedB(): Promise<boolean> {
  const [r] = await db
    .select({ id: kpiModelVersions.id })
    .from(kpiModelVersions)
    .innerJoin(kpiModels, eq(kpiModels.id, kpiModelVersions.modelId))
    .where(and(eq(kpiModels.part, "B"), eq(kpiModelVersions.status, "published"), isNull(kpiModels.deletedAt)))
    .limit(1);
  return !!r;
}

export async function createWeightSet(ctx: Actor, input: { name: unknown; wA: unknown; docNumber: unknown; docDate: unknown }): Promise<{ id: string }> {
  need(ctx, "kpi.models.manage");
  const name = text(input.name, "Nomi", "name", { max: 120 });
  const wA = num(input.wA, "wA", "wA", { min: 0, max: 1, step: 0.01 });
  const wB = Math.round((1 - wA) * 100) / 100;
  if (wB > 0 && !(await hasPublishedB())) return fail("B-model nashr qilinmagan — wB faqat 0 (wA = 1)", "wA");
  const docNumber = text(input.docNumber, "Ichki tartib-qoida hujjati raqami", "docNumber", { max: 40 });
  const docDate = ymd(input.docDate, "Hujjat sanasi", "docDate");
  if (docDate > todayTashkent()) return fail("Hujjat sanasi kelajakda bo'lishi mumkin emas", "docDate");
  const [r] = await db.insert(kpiWeightSets).values({ name, wA, wB, docNumber, docDate, approvedBy: ctx.userId }).returning({ id: kpiWeightSets.id });
  await audit(ctx, "kpi.weights.create", "kpi_weight_set", r.id, { name, wA, wB, docNumber, docDate });
  return r;
}
