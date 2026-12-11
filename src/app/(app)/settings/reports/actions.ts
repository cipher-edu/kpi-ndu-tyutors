"use server";
/** D-122: rasmiy hisobot rekvizitlari (universitet nomi, imzo joylari) — mantiq `@/server/reports/official-settings` da. */
import { redirect } from "next/navigation";
import { getRequestInfo, requirePageUser } from "@/server/auth";
import { AppError } from "@/server/http/errors";
import { saveOfficialSettings } from "@/server/reports";

const MAX_SIGNERS = 4;

export async function saveOfficialSettingsAction(form: FormData): Promise<void> {
  const ctx = await requirePageUser("settings.manage", "/settings/reports");
  const text = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v.trim() : "";
  };
  const signers = Array.from({ length: MAX_SIGNERS }, (_, i) => ({ position: text(`position${i}`), name: text(`name${i}`) })).filter((s) => s.position || s.name);
  let target = "/settings/reports?ok=1";
  try {
    await saveOfficialSettings(ctx, { university: text("university"), signers }, await getRequestInfo());
  } catch (e) {
    const msg = e instanceof AppError ? e.message : "Kutilmagan xato. Qayta urinib ko'ring.";
    target = `/settings/reports?err=${encodeURIComponent(msg.slice(0, 200))}`;
  }
  redirect(target);
}

/** D-127: akt raqamidagi fakultet qisqa kodlari (`app_settings['visits.act_codes']`) — mantiq `@/server/visits/acts-codes` da. */
export async function saveActCodesAction(form: FormData): Promise<void> {
  const ctx = await requirePageUser("settings.manage", "/settings/reports");
  const input: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (k.startsWith("code:") && typeof v === "string") input[k.slice(5)] = v;
  let target = "/settings/reports?ok=codes#act-codes";
  try {
    const { saveFacultyActCodes } = await import("@/server/visits/acts-codes");
    await saveFacultyActCodes(ctx, input, await getRequestInfo());
  } catch (e) {
    const msg = e instanceof AppError ? e.message : "Kutilmagan xato. Qayta urinib ko'ring.";
    target = `/settings/reports?err=${encodeURIComponent(msg.slice(0, 200))}#act-codes`;
  }
  redirect(target);
}
