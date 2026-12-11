"use server";
/**
 * D-120: tashriflarni qabul qilish / rad etish (Server Actions). Ruxsat, scope, "o'zinikini emas", yopilgan chorak,
 * sabab majburiyligi va audit — servis `reviewVisits`.
 */
import { revalidatePath } from "next/cache";
import { getRequestInfo, requireUser } from "@/server/auth";
import { coerceAppError } from "@/server/http/errors";
import { reviewVisits } from "@/server/visits";

export type ReviewFormState = { ok: boolean; message: string; at: number } | null;

const SKIP: Record<string, string> = { own: "o'zingizniki", period_closed: "chorak yopilgan", same: "qaror o'zgarmagan", note_required: "sabab kerak" };

export async function reviewVisitsAction(_prev: ReviewFormState, form: FormData): Promise<ReviewFormState> {
  try {
    const actor = await requireUser();
    const ids = form.getAll("ids").map(String).filter(Boolean);
    const decision = form.get("decision") === "rejected" ? "rejected" : "approved";
    const r = await reviewVisits(actor, { ids, decision, note: String(form.get("note") ?? "") || null, household: form.get("household") !== "off" }, await getRequestInfo());
    revalidatePath("/visits");
    for (const id of ids) revalidatePath(`/visits/${id}`);
    const skipped = r.skipped.length
      ? ` O'tkazib yuborildi: ${Object.entries(r.skipped.reduce<Record<string, number>>((a, x) => ({ ...a, [x.reason]: (a[x.reason] ?? 0) + 1 }), {}))
          .map(([k, n]) => `${n} (${SKIP[k] ?? k})`)
          .join(", ")}.`
      : "";
    return { ok: r.updated > 0 || !r.skipped.length, message: `${decision === "approved" ? "Qabul qilindi" : "Rad etildi"}: ${r.updated} ta.${skipped}`, at: Date.now() };
  } catch (e) {
    const a = coerceAppError(e);
    return { ok: false, message: a ? [a.message, ...Object.values(a.fields ?? {})].filter((x, i, arr) => x && arr.indexOf(x) === i).join(" — ") : "Saqlab bo'lmadi", at: Date.now() };
  }
}
