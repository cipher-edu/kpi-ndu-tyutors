"use server";
/**
 * `/visits/[id]/edit` (D-94, I-QZ10): tahrirlash va o'chirish (Server Action). Servis — `patchVisit` / `deleteVisit`:
 * faqat muallif tyutor, `source=erp`, yaratilgandan 24 soat ichida, `version` (409), o'chirish sababi majburiy, audit.
 */
import { revalidatePath } from "next/cache";
import { getRequestInfo, requireUser } from "@/server/auth";
import { coerceAppError } from "@/server/http/errors";
import { deleteVisit, patchVisit, PatchVisitInput } from "@/server/visits";
import { fieldErrors, formLivingCheck, formNum, formStr, formVisitedAt } from "@/components/visits/formData.server";
import type { VisitFormState } from "../../new/actions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(e: unknown): VisitFormState {
  const a = coerceAppError(e);
  if (a?.code === "CONFLICT") return { ok: false, message: "Tashrif boshqa oynada o'zgartirilgan. Sahifani yangilang — kiritganlaringiz shu yerda qoladi.", at: Date.now() };
  if (a) return { ok: false, message: a.message, fields: a.fields, at: Date.now() };
  return { ok: false, message: "Saqlab bo'lmadi. Qayta urinib ko'ring.", at: Date.now() };
}

export async function updateVisitAction(_prev: VisitFormState, form: FormData): Promise<VisitFormState> {
  try {
    const actor = await requireUser();
    const id = String(form.get("id") ?? "");
    if (!UUID.test(id)) return { ok: false, message: "Tashrif topilmadi", at: Date.now() };
    const parsed = PatchVisitInput.safeParse({
      version: formNum(form.get("version")) ?? -1,
      visitedAt: formVisitedAt(form),
      kind: String(form.get("kind") ?? ""),
      result: formStr(form.get("result")),
      note: formStr(form.get("note")),
      livingCheck: formLivingCheck(form),
    });
    if (!parsed.success) return { ok: false, message: "Formani tekshiring", fields: fieldErrors(parsed.error.issues), at: Date.now() };
    const v = await patchVisit(actor, id, parsed.data, await getRequestInfo());
    revalidatePath("/visits");
    revalidatePath(`/visits/${id}`);
    return { ok: true, message: `Tashrif yangilandi: ${v.studentName}`, id: v.id, at: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteVisitAction(_prev: VisitFormState, form: FormData): Promise<VisitFormState> {
  try {
    const actor = await requireUser();
    const id = String(form.get("id") ?? "");
    if (!UUID.test(id)) return { ok: false, message: "Tashrif topilmadi", at: Date.now() };
    await deleteVisit(actor, id, formNum(form.get("version")) ?? undefined, String(form.get("reason") ?? ""), await getRequestInfo());
    // revalidatePath YO'Q: joriy sahifa (/edit) qayta render bo'lsa o'chirilgan tashrif → 404 va klient yo'naltirishi ishlamaydi.
    // /visits — force-dynamic, klient `router.push` + `refresh` yangi ma'lumotni oladi.
    return { ok: true, message: "Tashrif savatga o'tkazildi (Savat sahifasidan tiklash mumkin)", at: Date.now() };
  } catch (e) {
    return fail(e);
  }
}
