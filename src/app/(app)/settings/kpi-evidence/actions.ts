"use server";
/**
 * D-131: Sozlamalar → KPI dalil qoidalari (Server Action). Ruxsat va Zod — servis (`saveEvidenceSettings`); audit `kpi.evidence.settings`.
 * Forma: `maxEntries`, `filesPerEntry`, `maxFileMb`, mezonlar — `pc:<kod>` (bo'sh → mezon sozlamasi o'chiriladi).
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getRequestInfo, requirePageUser } from "@/server/auth";
import { coerceAppError } from "@/server/http/errors";
import { saveEvidenceSettings } from "@/server/kpi";

const PATH = "/settings/kpi-evidence";

export async function saveEvidenceSettingsAction(form: FormData): Promise<void> {
  const ctx = await requirePageUser(undefined, PATH);
  let msg: string | undefined;
  let err: string | undefined;
  try {
    const perCriterion: Record<string, string> = {};
    for (const [k, v] of form.entries()) if (k.startsWith("pc:") && typeof v === "string") perCriterion[k.slice(3)] = v.trim();
    await saveEvidenceSettings(
      ctx,
      {
        maxEntries: String(form.get("maxEntries") ?? "").trim(),
        filesPerEntry: String(form.get("filesPerEntry") ?? "").trim(),
        maxFileMb: String(form.get("maxFileMb") ?? "").trim().replace(",", "."),
        perCriterion,
      },
      await getRequestInfo(),
    );
    msg = "Saqlandi. Yangi chegaralar keyingi yozuv/fayl qo'shishda amal qiladi; mavjud yozuvlar o'zgarmaydi.";
    revalidatePath(PATH);
  } catch (e) {
    const a = coerceAppError(e);
    err = a ? [a.message, ...Object.values(a.fields ?? {})].filter((x, i, arr) => x && arr.indexOf(x) === i).join(" — ") : "Saqlab bo'lmadi";
  }
  const q = new URLSearchParams(Object.entries({ msg, err }).filter((e): e is [string, string] => !!e[1]));
  redirect(`${PATH}${q.size ? `?${q}` : ""}`);
}
