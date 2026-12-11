"use server";
/** D-125: Sozlamalar → Xavf modeli (Server Actions). Ruxsat — `settings.manage` (servis); har amal audit. Natija `?msg=` / `?err=`. */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getRequestInfo, requirePageUser } from "@/server/auth";
import { coerceAppError } from "@/server/http/errors";
import { RISK_FACTORS, recomputeRiskNow, saveRiskModel } from "@/server/risk";

const PATH = "/settings/risk-model";

async function run(fn: () => Promise<string>): Promise<never> {
  let msg: string | undefined;
  let err: string | undefined;
  try {
    msg = await fn();
    revalidatePath(PATH);
  } catch (e) {
    const a = coerceAppError(e);
    err = a ? [a.message, ...Object.values(a.fields ?? {})].filter((x, i, arr) => x && arr.indexOf(x) === i).join(" — ") : "Saqlab bo'lmadi";
  }
  const q = new URLSearchParams(Object.entries({ msg, err }).filter((e): e is [string, string] => !!e[1]));
  redirect(`${PATH}${q.size ? `?${q}` : ""}`);
}

const num = (f: FormData, k: string) => Number(String(f.get(k) ?? "").replace(",", "."));
const range = (f: FormData, k: string) => ({ low: num(f, `${k}.low`), high: num(f, `${k}.high`) });

export async function saveRiskModelAction(form: FormData): Promise<void> {
  const ctx = await requirePageUser(undefined, PATH);
  await run(async () => {
    await saveRiskModel(
      ctx,
      {
        weights: Object.fromEntries(RISK_FACTORS.map((k) => [k, num(form, `w.${k}`)])),
        thresholds: {
          attendanceHours: range(form, "attendanceHours"),
          debtSubjects: range(form, "debtSubjects"),
          gpaDrop: range(form, "gpaDrop"),
          contractUnpaidPct: range(form, "contractUnpaidPct"),
        },
        rentCodes: form.getAll("rentCodes").map(String),
        zones: { yellow: num(form, "zones.yellow"), red: num(form, "zones.red"), critical: num(form, "zones.critical") },
        autoZone: form.get("autoZone") === "on",
        notifyRed: form.get("notifyRed") === "on",
      },
      await getRequestInfo(),
    );
    return "Xavf modeli saqlandi. Yangi qiymatlar keyingi hisobda (tungi yoki \"Hozir qayta hisoblash\") qo'llanadi.";
  });
}

export async function recomputeRiskAction(): Promise<void> {
  const ctx = await requirePageUser(undefined, PATH);
  await run(async () => {
    const r = await recomputeRiskNow(ctx, await getRequestInfo());
    return `Qayta hisoblandi: ${r.students} talaba · qizil ${r.high} · sariq ${r.medium} · yashil ${r.stable} (${Math.round(r.durationMs / 100) / 10} s)`;
  });
}
