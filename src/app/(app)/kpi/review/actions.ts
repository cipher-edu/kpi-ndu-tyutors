"use server";
/** `/kpi/review` — baholovchi amallari (olish, qo'yib yuborish, tasdiqlash, qaytarish, rad, dekan izohi). Huquq/scope — servisda. */
import { revalidatePath } from "next/cache";
import { getRequestInfo, requireUser } from "@/server/auth";
import { coerceAppError } from "@/server/http/errors";
import { TransitionInput, transitionSubmission } from "@/server/kpi";
import type { ActionState } from "../my/actions";

export async function reviewTransitionAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireUser();
    const num = (k: string) => {
      const v = String(form.get(k) ?? "").trim().replace(",", ".");
      return v === "" ? null : v;
    };
    const parsed = TransitionInput.safeParse({
      action: form.get("action"),
      version: form.get("version"),
      comment: String(form.get("comment") ?? "") || null,
      score: num("score"),
      approvedQuantity: num("approvedQuantity"),
      // D-129: quantity_capped — yozuvlar bo'yicha "hisoblanadi" belgilari.
      countedEntryIds: form.get("countedMode") === "1" ? form.getAll("countedEntryIds").map(String) : null,
    });
    if (!parsed.success || ["submit", "withdraw", "resubmit"].includes(parsed.data.action)) {
      const fields: Record<string, string> = {};
      if (!parsed.success) for (const i of parsed.error.issues) fields[String(i.path[0] ?? "form")] = i.message;
      return { ok: false, message: "Ma'lumotlar noto'g'ri", fields, at: Date.now() };
    }
    const r = await transitionSubmission(actor, String(form.get("id") ?? ""), parsed.data, await getRequestInfo());
    revalidatePath("/kpi/review");
    const done: Record<string, string> = {
      take: "Dalil sizga olindi",
      release: "Qo'yib yuborildi",
      approve: "Tasdiqlandi",
      return: "Tyutorga qaytarildi",
      reject: "Rad etildi",
      precheck_note: "Izoh saqlandi",
    };
    return { ok: true, message: done[parsed.data.action] ?? "Saqlandi", id: r.submission.id, at: Date.now() };
  } catch (e) {
    const a = coerceAppError(e);
    return { ok: false, message: a?.message ?? "Saqlab bo'lmadi. Qayta urinib ko'ring.", fields: a?.fields, at: Date.now() };
  }
}
