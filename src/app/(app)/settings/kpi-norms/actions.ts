"use server";
/**
 * D-123: Sozlamalar → KPI bajarish normalari (Server Actions). Ruxsat — servis (`kpi.models.manage`); har amal audit.
 * Natija — `?msg=` / `?err=` bilan qayta yo'naltirish.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getRequestInfo, requirePageUser } from "@/server/auth";
import { coerceAppError } from "@/server/http/errors";
import { saveAppealSettings, saveNorms, saveNormSettings } from "@/server/kpi";

const PATH = "/settings/kpi-norms";

async function run(fn: () => Promise<string>, keep: Record<string, string | undefined> = {}): Promise<never> {
  let msg: string | undefined;
  let err: string | undefined;
  try {
    msg = await fn();
    revalidatePath(PATH);
  } catch (e) {
    const a = coerceAppError(e);
    err = a ? [a.message, ...Object.values(a.fields ?? {})].filter((x, i, arr) => x && arr.indexOf(x) === i).join(" — ") : "Saqlab bo'lmadi";
  }
  const q = new URLSearchParams(Object.entries({ ...keep, msg, err }).filter((e): e is [string, string] => !!e[1]));
  redirect(`${PATH}${q.size ? `?${q}` : ""}`);
}

export async function saveNormsAction(form: FormData): Promise<void> {
  const ctx = await requirePageUser(undefined, PATH);
  const part = form.get("part") === "B" ? "B" : "A";
  const year = String(form.get("year") ?? "") || undefined;
  await run(
    async () => {
      let changes: unknown = null;
      try {
        changes = JSON.parse(String(form.get("changes") ?? "[]"));
      } catch {
        changes = null;
      }
      const r = await saveNorms(ctx, { part, changes }, await getRequestInfo());
      return r.changed ? `Normalar saqlandi (${r.changed} ta katak). Natijalar keyingi qayta hisoblashda shu normalar bilan hisoblanadi.` : "O'zgarish yo'q";
    },
    { year, part },
  );
}

export async function saveSettingsAction(form: FormData): Promise<void> {
  const ctx = await requirePageUser(undefined, PATH);
  const part = form.get("part") === "B" ? "B" : "A";
  const year = String(form.get("year") ?? "") || undefined;
  await run(
    async () => {
      const meta = await getRequestInfo();
      await saveNormSettings(ctx, { suggestScore: form.get("suggestScore") === "on" }, meta);
      await saveAppealSettings(ctx, { fileDays: form.get("fileDays"), decideDays: form.get("decideDays") }, meta);
      return "Sozlamalar saqlandi";
    },
    { year, part },
  );
}
