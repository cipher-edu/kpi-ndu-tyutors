"use server";
/**
 * D-120: Sozlamalar → Tashrif normalari (Server Actions). Ruxsat — servis (`settings.manage` yoki `kpi.models.manage`); har amal audit.
 * Natija — `?msg=` / `?err=` bilan qayta yo'naltirish (forma JS'siz ham ishlaydi).
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getRequestInfo, requirePageUser } from "@/server/auth";
import { coerceAppError } from "@/server/http/errors";
import {
  createNormCategory,
  deleteNormCategory,
  moveNormCategory,
  reevaluateAutoReview,
  saveNormMatrix,
  saveVisitSettings,
  updateNormCategory,
} from "@/server/visits";

const PATH = "/settings/visit-norms";

function back(params: Record<string, string | undefined>): never {
  const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1]));
  redirect(`${PATH}${q.size ? `?${q}` : ""}`);
}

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
  back({ ...keep, msg, err });
}

const bool = (f: FormData, k: string) => f.get(k) === "on" || f.get(k) === "true";
const num = (f: FormData, k: string) => Number(String(f.get(k) ?? "").replace(",", "."));

export async function saveSettingsAction(form: FormData): Promise<void> {
  const ctx = await requirePageUser(undefined, PATH);
  await run(async () => {
    await saveVisitSettings(
      ctx,
      {
        norms: { resolve: form.get("resolve") === "priority" ? "priority" : "max", fullThresholdPct: num(form, "fullThresholdPct"), zeroNorm: form.get("zeroNorm") === "full" ? "full" : "na" },
        review: {
          enabled: bool(form, "autoEnabled"),
          maxAccuracyM: num(form, "maxAccuracyM"),
          farKm: num(form, "farKm"),
          noStudentGeo: form.get("noStudentGeo") === "approve" ? "approve" : "pending",
          requirePhoto: bool(form, "requirePhoto"),
          requireNoFlags: bool(form, "requireNoFlags"),
        },
      },
      await getRequestInfo(),
    );
    return "Sozlamalar saqlandi";
  });
}

export async function reevaluateAction(): Promise<void> {
  const ctx = await requirePageUser(undefined, PATH);
  await run(async () => {
    const r = await reevaluateAutoReview(ctx, await getRequestInfo());
    revalidatePath("/visits");
    return `Qayta baholandi: ${r.approved} ta avto-qabul, ${r.pending} ta ko'rib chiqish kerak`;
  });
}

function categoryInput(form: FormData) {
  return {
    name: String(form.get("name") ?? ""),
    accommodation: form.getAll("accommodation").map(String),
    livingStatus: form.getAll("livingStatus").map(String),
    fallback: bool(form, "fallback"),
    active: bool(form, "active"),
  };
}

export async function createCategoryAction(form: FormData): Promise<void> {
  const ctx = await requirePageUser(undefined, PATH);
  await run(async () => {
    await createNormCategory(ctx, categoryInput(form), await getRequestInfo());
    return "Kategoriya qo'shildi";
  });
}

export async function updateCategoryAction(form: FormData): Promise<void> {
  const ctx = await requirePageUser(undefined, PATH);
  await run(async () => {
    await updateNormCategory(ctx, String(form.get("id") ?? ""), categoryInput(form), await getRequestInfo());
    return "Kategoriya saqlandi";
  });
}

export async function deleteCategoryAction(form: FormData): Promise<void> {
  const ctx = await requirePageUser(undefined, PATH);
  await run(async () => {
    await deleteNormCategory(ctx, String(form.get("id") ?? ""), await getRequestInfo());
    return "Kategoriya o'chirildi";
  });
}

export async function moveCategoryAction(form: FormData): Promise<void> {
  const ctx = await requirePageUser(undefined, PATH);
  await run(async () => {
    await moveNormCategory(ctx, String(form.get("id") ?? ""), form.get("dir") === "down" ? "down" : "up", await getRequestInfo());
    return "Ustuvorlik o'zgartirildi";
  });
}

export async function saveMatrixAction(form: FormData): Promise<void> {
  const ctx = await requirePageUser(undefined, PATH);
  const year = String(form.get("year") ?? "") || undefined;
  await run(
    async () => {
      let cells: unknown = [];
      try {
        cells = JSON.parse(String(form.get("cells") ?? "[]"));
      } catch {
        cells = null;
      }
      const r = await saveNormMatrix(ctx, cells, await getRequestInfo());
      return r.changed ? `Normalar saqlandi (${r.changed} ta katak o'zgardi). KPI natijalarini qayta hisoblang.` : "O'zgarish yo'q";
    },
    { year },
  );
}
