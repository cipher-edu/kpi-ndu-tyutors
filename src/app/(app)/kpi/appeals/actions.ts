"use server";
/** `/kpi/appeals` (D-123) — komissiya raisi qarori. Mantiq va ruxsat — `@/server/kpi/appeals`. */
import { revalidatePath } from "next/cache";
import { getRequestInfo, requirePageUser } from "@/server/auth";
import { decideAppeal } from "@/server/kpi";
import { runAction, safeBack, str } from "@/components/kpi-admin/actions-util";

export async function decideAppealAction(f: FormData) {
  const ctx = await requirePageUser(undefined, "/kpi/appeals");
  await runAction(safeBack(f.get("back"), "/kpi/appeals"), async () => {
    const decision = str(f, "decision");
    const r = await decideAppeal(ctx, str(f, "id"), { decision, score: str(f, "score"), comment: str(f, "comment"), version: str(f, "version") }, await getRequestInfo());
    revalidatePath("/kpi/results");
    revalidatePath("/kpi/rating");
    if (decision === "approve")
      return { ok: `E'tiroz qanoatlantirildi. Natija qayta hisoblandi${r.snapshotSeq ? `, reyting snapshoti #${r.snapshotSeq}` : ""}. Tyutorga xabar yuborildi.`, next: "/kpi/appeals" };
    return { ok: "E'tiroz rad etildi. Tyutorga xabar yuborildi.", next: "/kpi/appeals" };
  });
}
