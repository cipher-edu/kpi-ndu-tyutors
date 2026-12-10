"use server";
/** `/kpi/periods` Server Actions — mantiq `@/server/kpi/manage/periods` da (D-91). */
import { requirePageUser } from "@/server/auth";
import { createPeriod, deleteDraftPeriod, transitionPeriod, PERIOD_ACTIONS, type PeriodAction } from "@/server/kpi/manage";
import { runAction, safeBack, str } from "@/components/kpi-admin/actions-util";

export async function createPeriodAction(f: FormData) {
  const ctx = await requirePageUser("kpi.periods.manage");
  await runAction("/kpi/periods", async () => {
    const r = await createPeriod(ctx, {
      name: str(f, "name"),
      kind: str(f, "kind"),
      parentId: str(f, "parentId"),
      startsOn: str(f, "startsOn"),
      endsOn: str(f, "endsOn"),
      submitDeadline: str(f, "submitDeadline"),
      aVersionId: str(f, "aVersionId"),
      bVersionId: str(f, "bVersionId"),
      weightSetId: str(f, "weightSetId"),
    });
    return { ok: "Davr yaratildi (qoralama). Tekshiruvdan o'tkazib oching.", next: `/kpi/periods/${r.id}` };
  });
}

export async function transitionPeriodAction(f: FormData) {
  const ctx = await requirePageUser();
  const id = str(f, "periodId");
  const action = str(f, "action") as PeriodAction;
  await runAction(safeBack(f.get("back"), `/kpi/periods/${id}`), async () => {
    const r = await transitionPeriod(ctx, id, action, { comment: str(f, "comment"), confirm: f.get("confirm") === "1" });
    return `${PERIOD_ACTIONS[action]?.label ?? "Amal"} bajarildi — holat: ${r.status}`;
  });
}

export async function deletePeriodAction(f: FormData) {
  const ctx = await requirePageUser("kpi.periods.manage");
  await runAction("/kpi/periods", async () => {
    await deleteDraftPeriod(ctx, str(f, "periodId"));
    return { ok: "Qoralama davr o'chirildi", next: "/kpi/periods" };
  });
}
