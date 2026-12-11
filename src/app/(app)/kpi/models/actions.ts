"use server";
/** `/kpi/models` Server Actions — mantiq faqat `@/server/kpi/manage` servisida (D-91). */
import { requirePageUser } from "@/server/auth";
import {
  activateModel,
  addBBlock,
  addBCriterion,
  createAModel,
  createBModel,
  createDraftVersion,
  createWeightSet,
  deleteBBlock,
  deleteBCriterion,
  deleteDraftVersion,
  publishVersion,
  updateBBlock,
  updateBCriterion,
} from "@/server/kpi/manage";
import { runAction, safeBack, str } from "@/components/kpi-admin/actions-util";

const crit = (f: FormData) => ({
  code: str(f, "code"),
  name: str(f, "name"),
  kind: str(f, "kind"),
  max: str(f, "max"),
  weightPct: str(f, "weightPct"),
  metric: str(f, "metric"),
  threshold: str(f, "threshold"),
  perUnit: str(f, "perUnit"),
  unit: str(f, "unit"),
  evaluatorRole: str(f, "evaluatorRole"),
  blockId: str(f, "blockId"),
});

export async function createAModelAction(f: FormData) {
  const ctx = await requirePageUser("kpi.models.manage");
  await runAction("/kpi/models", async () => {
    const r = await createAModel(ctx, str(f, "template"));
    return { ok: "A-model yaratildi (v1 qoralama). Tekshirib, hujjat raqami bilan nashr qiling.", next: `/kpi/models/${r.modelId}` };
  });
}

export async function createBModelAction(f: FormData) {
  const ctx = await requirePageUser("kpi.models.manage");
  await runAction("/kpi/models", async () => {
    const r = await createBModel(ctx, { code: str(f, "code"), name: str(f, "name"), legalBasis: str(f, "legalBasis") });
    return { ok: "Ish beruvchi modeli yaratildi. Bloklar va mezonlarni kiriting (jami aniq 100 ball), so'ng ichki buyruq bilan nashr qiling.", next: `/kpi/models/${r.modelId}` };
  });
}

export async function newVersionAction(f: FormData) {
  const ctx = await requirePageUser("kpi.models.manage");
  const modelId = str(f, "modelId");
  await runAction(safeBack(f.get("back"), "/kpi/models"), async () => {
    const r = await createDraftVersion(ctx, modelId);
    return { ok: "Yangi versiya (qoralama) yaratildi", next: `/kpi/models/${modelId}?v=${r.versionId}` };
  });
}

export async function activateAction(f: FormData) {
  const ctx = await requirePageUser("kpi.models.manage");
  await runAction(safeBack(f.get("back"), "/kpi/models"), async () => {
    await activateModel(ctx, str(f, "modelId"));
    return "Model faol qilindi. Ochiq davrlar o'z versiyasida qoladi; o'zgarish keyingi davrdan qo'llanadi.";
  });
}

export async function publishAction(f: FormData) {
  const ctx = await requirePageUser("kpi.models.manage");
  await runAction(safeBack(f.get("back"), "/kpi/models"), async () => {
    const file = f.get("docFile");
    const r = await publishVersion(ctx, str(f, "versionId"), {
      docNumber: str(f, "docNumber"),
      docDate: str(f, "docDate"),
      effectiveFrom: str(f, "effectiveFrom"),
      approverPosition: str(f, "approverPosition"),
      approverName: str(f, "approverName"),
      docFile: file instanceof File && file.size > 0 ? file : null,
    });
    return `Versiya nashr qilindi (hash ${r.modelHash.slice(0, 8)}). Endi u o'zgarmaydi.`;
  });
}

export async function deleteDraftAction(f: FormData) {
  const ctx = await requirePageUser("kpi.models.manage");
  const modelId = str(f, "modelId");
  await runAction(safeBack(f.get("back"), "/kpi/models"), async () => {
    const r = await deleteDraftVersion(ctx, str(f, "versionId"));
    return r.modelDeleted ? { ok: "Qoralama va model savatga o'tkazildi", next: "/kpi/models" } : { ok: "Qoralama savatga o'tkazildi", next: `/kpi/models/${modelId}` };
  });
}

export async function addCriterionAction(f: FormData) {
  const ctx = await requirePageUser("kpi.models.manage");
  await runAction(safeBack(f.get("back"), "/kpi/models"), async () => {
    await addBCriterion(ctx, str(f, "versionId"), crit(f));
    return "Mezon qo'shildi";
  });
}

export async function updateCriterionAction(f: FormData) {
  const ctx = await requirePageUser("kpi.models.manage");
  await runAction(safeBack(f.get("back"), "/kpi/models"), async () => {
    await updateBCriterion(ctx, str(f, "versionId"), str(f, "criterionId"), crit(f));
    return "Mezon saqlandi";
  });
}

export async function deleteCriterionAction(f: FormData) {
  const ctx = await requirePageUser("kpi.models.manage");
  await runAction(safeBack(f.get("back"), "/kpi/models"), async () => {
    await deleteBCriterion(ctx, str(f, "versionId"), str(f, "criterionId"));
    return "Mezon o'chirildi";
  });
}

export async function createWeightSetAction(f: FormData) {
  const ctx = await requirePageUser("kpi.models.manage");
  await runAction("/kpi/models?tab=weights", async () => {
    await createWeightSet(ctx, { name: str(f, "name"), wA: str(f, "wA"), docNumber: str(f, "docNumber"), docDate: str(f, "docDate") });
    return "Og'irliklar to'plami saqlandi (o'zgarmas)";
  });
}

/* D-123: ish beruvchi modeli bloklari. */
export async function addBlockAction(f: FormData) {
  const ctx = await requirePageUser("kpi.models.manage");
  await runAction(safeBack(f.get("back"), "/kpi/models"), async () => {
    await addBBlock(ctx, str(f, "versionId"), { code: str(f, "code"), name: str(f, "name") });
    return "Blok qo'shildi";
  });
}

export async function updateBlockAction(f: FormData) {
  const ctx = await requirePageUser("kpi.models.manage");
  await runAction(safeBack(f.get("back"), "/kpi/models"), async () => {
    await updateBBlock(ctx, str(f, "versionId"), str(f, "blockId"), { code: str(f, "code"), name: str(f, "name") });
    return "Blok saqlandi";
  });
}

export async function deleteBlockAction(f: FormData) {
  const ctx = await requirePageUser("kpi.models.manage");
  await runAction(safeBack(f.get("back"), "/kpi/models"), async () => {
    await deleteBBlock(ctx, str(f, "versionId"), str(f, "blockId"));
    return "Blok o'chirildi";
  });
}
