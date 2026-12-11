"use server";
/**
 * D-125: talabaning yashash joyi (ERP) — saqlash, PII ko'rish (audit), tashrif nuqtasini manzil sifatida qabul qilish (admin).
 * Ruxsat va scope — servis (`@/server/living`).
 */
import { revalidatePath } from "next/cache";
import { getRequestInfo, requireUser } from "@/server/auth";
import { coerceAppError } from "@/server/http/errors";
import { adoptVisitGeo, revealLivingSensitive, saveLiving, type LivingInput } from "@/server/living";

export type LivingFormState = { ok: boolean; message: string; fields?: Record<string, string>; updatedAt?: string; at: number } | null;

const str = (v: FormDataEntryValue | null) => (v === null ? undefined : String(v));
const num = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? "").replace(",", "."));
  return v === null || String(v).trim() === "" || !Number.isFinite(n) ? null : n;
};

function errState(e: unknown): LivingFormState {
  const a = coerceAppError(e);
  if (a) return { ok: false, message: a.message, fields: a.fields, at: Date.now() };
  return { ok: false, message: "Saqlab bo'lmadi. Qayta urinib ko'ring.", at: Date.now() };
}

export async function saveLivingAction(_prev: LivingFormState, form: FormData): Promise<LivingFormState> {
  try {
    const actor = await requireUser();
    const studentId = String(form.get("studentId") ?? "");
    const upd = String(form.get("updatedAt") ?? "");
    const input: LivingInput = {
      updatedAt: upd || null,
      accommodationCode: str(form.get("accommodationCode")) || null,
      provinceCode: str(form.get("provinceCode")) || null,
      districtCode: str(form.get("districtCode")) || null,
    };
    // Bo'sh PII maydoni — o'zgarmaydi; "o'chirish" belgisi — tozalanadi.
    const addr = str(form.get("address"))?.trim();
    if (addr) input.address = addr;
    else if (form.get("clearAddress") === "on") input.address = "";
    const phone = str(form.get("landlordPhone"))?.trim();
    if (phone) input.landlordPhone = phone;
    else if (form.get("clearPhone") === "on") input.landlordPhone = "";
    const lat = num(form.get("geoLat"));
    const lng = num(form.get("geoLng"));
    const acc = num(form.get("geoAccuracyM"));
    const takenAt = str(form.get("geoTakenAt"));
    if (lat !== null && lng !== null && acc !== null && takenAt) input.geo = { lat, lng, accuracyM: acc, takenAt };
    const r = await saveLiving(actor, studentId, input, "card", await getRequestInfo());
    revalidatePath(`/students/${studentId}`);
    return { ok: true, message: r.changed ? (input.geo ? "Yashash joyi va xarita nuqtasi saqlandi" : "Yashash joyi saqlandi") : "O'zgarish yo'q", updatedAt: r.updatedAt, at: Date.now() };
  } catch (e) {
    return errState(e);
  }
}

export type LivingSensitive = { address: string | null; landlordPhone: string | null; geo: { lat: number; lng: number; accuracyM: number | null } | null } | { error: string };

export async function revealLivingAction(studentId: string): Promise<LivingSensitive> {
  try {
    const actor = await requireUser();
    const r = await revealLivingSensitive(actor, studentId, await getRequestInfo());
    return { address: r.address, landlordPhone: r.landlordPhone, geo: r.geo };
  } catch (e) {
    return { error: coerceAppError(e)?.message ?? "Ko'rsatib bo'lmadi" };
  }
}

export async function adoptVisitGeoAction(_prev: LivingFormState, form: FormData): Promise<LivingFormState> {
  try {
    const actor = await requireUser();
    const visitId = String(form.get("visitId") ?? "");
    const r = await adoptVisitGeo(actor, visitId, "admin", await getRequestInfo());
    revalidatePath(`/students/${r.studentId}`);
    return { ok: true, message: "Tashrif nuqtasi talabaning yashash manzili sifatida qabul qilindi", at: Date.now() };
  } catch (e) {
    return errState(e);
  }
}
