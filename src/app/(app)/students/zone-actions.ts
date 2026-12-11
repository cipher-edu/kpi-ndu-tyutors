"use server";
/** D-120: talaba(lar)ga hudud (yashil/sariq/qizil) — ERP belgisi (HEMIS qiymatidan ustun). Ruxsat — `settings.manage`; audit. */
import { revalidatePath } from "next/cache";
import { getRequestInfo, requireUser } from "@/server/auth";
import { coerceAppError } from "@/server/http/errors";
import { setStudentZones } from "@/server/visits";

export type ZoneFormState = { ok: boolean; message: string; at: number } | null;

export async function setZoneAction(_prev: ZoneFormState, form: FormData): Promise<ZoneFormState> {
  try {
    const actor = await requireUser();
    const ids = form.getAll("sid").map(String).filter(Boolean);
    const raw = String(form.get("zone") ?? "");
    const r = await setStudentZones(actor, ids, raw && raw !== "-" ? raw : null, await getRequestInfo());
    revalidatePath("/students");
    for (const id of ids.slice(0, 5)) revalidatePath(`/students/${id}`);
    return { ok: true, message: raw && raw !== "-" ? `Hudud belgilandi: ${r.updated} ta talaba` : `ERP belgisi olib tashlandi: ${r.updated} ta talaba`, at: Date.now() };
  } catch (e) {
    const a = coerceAppError(e);
    return { ok: false, message: a ? [a.message, ...Object.values(a.fields ?? {})].filter((x, i, arr) => x && arr.indexOf(x) === i).join(" — ") : "Saqlab bo'lmadi", at: Date.now() };
  }
}
