"use server";
/** `/kpi/my` — tyutor dalil amallari (servis: `@/server/kpi`, ruxsat va scope servisda). */
import { revalidatePath } from "next/cache";
import { getRequestInfo, requireUser } from "@/server/auth";
import { coerceAppError } from "@/server/http/errors";
import { DisputeInput, fileDispute, SaveDraftInput, saveDraft, TransitionInput, transitionSubmission } from "@/server/kpi";

export type ActionState = { ok: boolean; message: string; fields?: Record<string, string>; id?: string; at?: number } | null;

function fail(e: unknown): ActionState {
  const a = coerceAppError(e);
  if (a) return { ok: false, message: a.message, fields: a.fields, at: Date.now() };
  return { ok: false, message: "Saqlab bo'lmadi. Qayta urinib ko'ring.", at: Date.now() };
}

export async function saveDraftAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireUser();
    const urls = String(form.get("urls") ?? "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const num = (k: string) => {
      const v = String(form.get(k) ?? "").trim().replace(",", ".");
      return v === "" ? null : v;
    };
    const parsed = SaveDraftInput.safeParse({
      periodId: form.get("periodId"),
      criterionId: form.get("criterionId"),
      note: String(form.get("note") ?? "") || null,
      claimedValue: num("claimedValue"),
      quantity: num("quantity"),
      eventDate: String(form.get("eventDate") ?? "") || null,
      urls,
      version: num("version"),
    });
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const i of parsed.error.issues) fields[String(i.path[0] ?? "form")] = i.path[0] === "urls" ? "Havola http:// yoki https:// bilan boshlanishi kerak" : i.message;
      return { ok: false, message: "Ma'lumotlar noto'g'ri", fields, at: Date.now() };
    }
    const info = await getRequestInfo();
    const s = await saveDraft(actor, parsed.data, info);
    revalidatePath("/kpi/my");
    return { ok: true, message: "Qoralama saqlandi", id: s.id, at: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function tutorTransitionAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireUser();
    const parsed = TransitionInput.safeParse({
      action: form.get("action"),
      version: form.get("version"),
      confirm: form.get("confirm") === "on" || form.get("confirm") === "1",
    });
    if (!parsed.success || !["submit", "withdraw", "resubmit"].includes(parsed.data.action)) return { ok: false, message: "Amal noto'g'ri", at: Date.now() };
    const info = await getRequestInfo();
    const r = await transitionSubmission(actor, String(form.get("id") ?? ""), parsed.data, info);
    revalidatePath("/kpi/my");
    const msg =
      parsed.data.action === "withdraw"
        ? "Dalil qoralamaga qaytdi"
        : `Topshirildi. Baholash muddati: ${r.submission.dueAt ? new Intl.DateTimeFormat("uz-UZ", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(r.submission.dueAt)) : "—"}`;
    return { ok: true, message: msg, id: r.submission.id, at: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

/** E'tiroz (nizom §14) — baholangan mezon bo'yicha. */
export async function fileDisputeAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireUser();
    const urls = String(form.get("urls") ?? "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const parsed = DisputeInput.safeParse({
      periodId: form.get("periodId"),
      criterionId: form.get("criterionId"),
      note: String(form.get("note") ?? ""),
      urls,
      confirm: form.get("confirm") === "on" || form.get("confirm") === "1",
    });
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const i of parsed.error.issues) fields[String(i.path[0] ?? "form")] = i.path[0] === "urls" ? "Havola http:// yoki https:// bilan boshlanishi kerak" : i.message;
      return { ok: false, message: "Ma'lumotlar noto'g'ri", fields, at: Date.now() };
    }
    const d = await fileDispute(actor, parsed.data, await getRequestInfo());
    revalidatePath("/kpi/my");
    return { ok: true, message: "E'tiroz komissiyaga yuborildi", id: d.id, at: Date.now() };
  } catch (e) {
    return fail(e);
  }
}
