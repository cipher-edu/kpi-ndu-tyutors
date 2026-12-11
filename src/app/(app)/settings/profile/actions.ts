"use server";
/**
 * D-121 · Profil: Telegram ulash/uzish va xabar turlari (o'zi uchun). Mantiq — `@/server/notify/*`; bu yerda faqat sessiya + chaqiruv.
 */
import { revalidatePath } from "next/cache";
import { getRequestInfo, requirePageUser } from "@/server/auth";
import { issueLinkToken, unlinkUser } from "@/server/notify/link";
import { setUserPref } from "@/server/notify/notify";
import { isNotifyType, NOTIFY_TYPE_META } from "@/server/notify/types";

const PATH = "/settings/profile";

export type LinkState = { status: "idle" | "ok" | "error"; url?: string; expiresAt?: string; message?: string };

export async function linkTelegramAction(): Promise<LinkState> {
  const s = await requirePageUser(undefined, PATH);
  const r = await issueLinkToken(s.userId);
  if (r.status === "ok") return { status: "ok", url: r.url, expiresAt: r.expiresAt };
  return { status: "error", message: r.message };
}

export async function unlinkTelegramAction(): Promise<void> {
  const s = await requirePageUser(undefined, PATH);
  const info = await getRequestInfo();
  await unlinkUser(s.userId, info);
  revalidatePath(PATH);
}

export async function setPrefAction(form: FormData): Promise<void> {
  const s = await requirePageUser(undefined, PATH);
  const type = String(form.get("type") ?? "");
  if (!isNotifyType(type)) return;
  const roles = new Set(s.grants.map((g) => g.role));
  if (!NOTIFY_TYPE_META[type].roles.some((r) => roles.has(r))) return;
  await setUserPref(s.userId, type, form.get("on") === "1");
  revalidatePath(PATH);
}
