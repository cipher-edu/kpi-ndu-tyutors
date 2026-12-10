"use server";
/** `/kpi/incentives` Server Actions — mantiq `@/server/kpi/manage/incentives` da (D-91). */
import { requirePageUser } from "@/server/auth";
import { approveIncentives, fillByCategory, saveRule, setPercent } from "@/server/kpi/manage";
import { runAction, safeBack, str } from "@/components/kpi-admin/actions-util";

const backOf = (f: FormData) => safeBack(f.get("back"), `/kpi/incentives?period=${str(f, "periodId")}`);

export async function saveRuleAction(f: FormData) {
  const ctx = await requirePageUser("kpi.incentives.manage");
  await runAction(backOf(f), async () => {
    await saveRule(ctx, str(f, "periodId"), str(f, "categoryCode"), str(f, "percent"));
    return "Toifa qoidasi saqlandi";
  });
}

export async function fillAction(f: FormData) {
  const ctx = await requirePageUser("kpi.incentives.manage");
  await runAction(backOf(f), async () => {
    const r = await fillByCategory(ctx, str(f, "periodId"));
    return `Toifa bo'yicha to'ldirildi: ${r.created} ta taklif${r.skipped ? `, ${r.skipped} ta mavjud o'zgartirilmadi` : ""}`;
  });
}

export async function setPercentAction(f: FormData) {
  const ctx = await requirePageUser("kpi.incentives.manage");
  await runAction(backOf(f), async () => {
    await setPercent(ctx, str(f, "periodId"), str(f, "tutorId"), str(f, "percent"));
    return "Ustama foizi saqlandi";
  });
}

export async function approveAction(f: FormData) {
  const ctx = await requirePageUser("kpi.incentives.manage");
  await runAction(backOf(f), async () => {
    const r = await approveIncentives(ctx, str(f, "periodId"), { tutorIds: "all", orderNo: str(f, "orderNo"), orderDate: str(f, "orderDate") });
    return `Tasdiqlandi: ${r.approved} ta${r.skippedOwn ? ` (${r.skippedOwn} ta o'zingiz taklif qilgan — boshqa mas'ul tasdiqlaydi)` : ""}`;
  });
}
