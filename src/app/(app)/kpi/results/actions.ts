"use server";
/** `/kpi/results` — qayta hisoblash (`kpi.results.recalculate`, servisda tekshiriladi). */
import { revalidatePath } from "next/cache";
import { getRequestInfo, requireUser } from "@/server/auth";
import { coerceAppError } from "@/server/http/errors";
import { recalculatePeriod } from "@/server/kpi";
import type { ActionState } from "../my/actions";

export async function recalcAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireUser();
    const r = await recalculatePeriod(actor, String(form.get("periodId") ?? ""), await getRequestInfo());
    revalidatePath("/kpi/results");
    revalidatePath("/kpi/rating");
    return { ok: true, message: `${r.computed} ta tyutor hisoblandi, ${r.changed} ta natija o'zgardi${r.frozen ? "" : " (qatnashuvchilar davr ochilganda qotirilmagan — joriy faol tyutorlar olindi)"}.`, at: Date.now() };
  } catch (e) {
    const a = coerceAppError(e);
    return { ok: false, message: a?.message ?? "Qayta hisoblab bo'lmadi.", at: Date.now() };
  }
}
