"use server";
/**
 * D-128 · `/trash` amallari (Server Action): tiklash (egasi yoki superadmin), butunlay o'chirish (faqat superadmin),
 * avtomatik tozalash sozlamasi (faqat superadmin). Qoidalar va audit — `@/server/trash`.
 */
import { revalidatePath } from "next/cache";
import { getRequestInfo, requireUser } from "@/server/auth";
import { coerceAppError } from "@/server/http/errors";
import { purgeTrashItem, restoreTrashItem, saveTrashSettings } from "@/server/trash";

export type TrashActionState = { ok: boolean; message: string; at: number } | null;

function fail(e: unknown): TrashActionState {
  const a = coerceAppError(e);
  return { ok: false, message: a?.message ?? "Amal bajarilmadi. Qayta urinib ko'ring.", at: Date.now() };
}

export async function restoreTrashAction(kind: string, id: string): Promise<TrashActionState> {
  try {
    const actor = await requireUser();
    const r = await restoreTrashItem(actor, kind, id, await getRequestInfo());
    revalidatePath("/trash");
    return { ok: true, message: `Tiklandi: ${r.title}`, at: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function purgeTrashAction(kind: string, id: string): Promise<TrashActionState> {
  try {
    const actor = await requireUser();
    const r = await purgeTrashItem(actor, kind, id, await getRequestInfo());
    revalidatePath("/trash");
    return { ok: true, message: `Butunlay o'chirildi: ${r.title}`, at: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function saveTrashSettingsAction(_prev: TrashActionState, form: FormData): Promise<TrashActionState> {
  try {
    const actor = await requireUser();
    const s = await saveTrashSettings(actor, { autoPurge: form.get("autoPurge") === "on", days: Number(form.get("days") ?? 30) }, await getRequestInfo());
    revalidatePath("/trash");
    return { ok: true, message: s.autoPurge ? `Avtomatik tozalash yoqildi: ${s.days} kundan keyin` : "Avtomatik tozalash o'chirildi", at: Date.now() };
  } catch (e) {
    return fail(e);
  }
}
