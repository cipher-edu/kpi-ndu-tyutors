"use server";
/** `/kpi/review/flags` — flag taklifi va qarori (huquq/scope/davr holati — servisda, audit bilan). */
import { revalidatePath } from "next/cache";
import { getRequestInfo, requireUser } from "@/server/auth";
import { coerceAppError } from "@/server/http/errors";
import { decideFlag, FlagDecisionInput, proposeFlag, ProposeFlagInput } from "@/server/kpi";
import type { ActionState } from "../../my/actions";

function fail(e: unknown): ActionState {
  const a = coerceAppError(e);
  return { ok: false, message: a?.message ?? "Saqlab bo'lmadi. Qayta urinib ko'ring.", fields: a?.fields, at: Date.now() };
}

const str = (form: FormData, k: string) => {
  const v = String(form.get(k) ?? "").trim();
  return v === "" ? undefined : v;
};

export async function proposeFlagAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireUser();
    const parsed = ProposeFlagInput.safeParse({
      flag: str(form, "flag"),
      periodId: str(form, "periodId"),
      tutorId: str(form, "tutorId"),
      studentId: str(form, "studentId"),
      level: str(form, "level"),
      event: str(form, "event"),
      place: str(form, "place"),
      wonOn: str(form, "wonOn"),
      evidenceUrl: str(form, "evidenceUrl") ?? null,
      note: str(form, "note") ?? null,
    });
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const i of parsed.error.issues) fields[String(i.path[0] ?? "form")] = i.message === "Required" || i.code === "invalid_type" ? "Majburiy" : i.message;
      return { ok: false, message: "Ma'lumotlar noto'g'ri", fields, at: Date.now() };
    }
    await proposeFlag(actor, parsed.data, await getRequestInfo());
    revalidatePath("/kpi/review/flags");
    return { ok: true, message: "Taklif saqlandi — komissiya raisi tasdig'ini kutadi", at: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function decideFlagAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireUser();
    const parsed = FlagDecisionInput.safeParse({ action: form.get("action"), version: form.get("version"), decisionRef: str(form, "decisionRef") ?? null, reason: str(form, "reason") ?? null });
    if (!parsed.success) return { ok: false, message: "Ma'lumotlar noto'g'ri", at: Date.now() };
    const r = await decideFlag(actor, String(form.get("id") ?? ""), parsed.data, await getRequestInfo());
    revalidatePath("/kpi/review/flags");
    revalidatePath("/kpi/results");
    revalidatePath("/kpi/rating");
    return { ok: true, message: r.status === "confirmed" ? "Tasdiqlandi — natija qayta hisoblandi" : "Bekor qilindi" + (r.recalc ? " — natija qayta hisoblandi" : ""), at: Date.now() };
  } catch (e) {
    return fail(e);
  }
}
