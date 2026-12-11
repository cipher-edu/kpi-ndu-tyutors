"use server";
/** D-121 · Monitoring va bildirishnomalar sozlamalari (superadmin). Mantiq — `@/server/notify/admin`, `runner`. */
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getRequestInfo, requirePageUser } from "@/server/auth";
import { installWebhook, saveBotMeta, setGlobalType } from "@/server/notify/admin";
import { runMonitor } from "@/server/notify/runner";
import { isNotifyType } from "@/server/notify/types";

const PATH = "/settings/monitoring";

export async function setGlobalTypeAction(form: FormData): Promise<void> {
  const s = await requirePageUser("security.manage", PATH);
  const type = String(form.get("type") ?? "");
  if (!isNotifyType(type)) return;
  await setGlobalType(s, type, form.get("on") === "1", await getRequestInfo());
  revalidatePath(PATH);
}

export async function saveBotMetaAction(form: FormData): Promise<void> {
  const s = await requirePageUser("integrations.manage", PATH);
  const r = await saveBotMeta(s, { botUsername: String(form.get("botUsername") ?? ""), adminChatId: String(form.get("adminChatId") ?? "") }, await getRequestInfo());
  redirect(`${PATH}?msg=${r.ok ? "meta_saved" : encodeURIComponent(r.message)}`);
}

export async function installWebhookAction(): Promise<void> {
  const s = await requirePageUser("security.manage", PATH);
  const r = await installWebhook(s, await getRequestInfo());
  redirect(`${PATH}?msg=${encodeURIComponent(r.message)}`);
}

export async function runChecksAction(): Promise<void> {
  await requirePageUser("security.manage", PATH);
  await runMonitor();
  redirect(`${PATH}?msg=checked`);
}
