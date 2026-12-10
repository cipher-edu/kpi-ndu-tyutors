import "server-only";
import { redirect } from "next/navigation";
import { AppError } from "@/server/http/errors";

/** Faqat `/kpi/*` ichiga qaytish (ochiq redirect yo'q). */
export function safeBack(v: FormDataEntryValue | null, fallback: string): string {
  const s = typeof v === "string" ? v : "";
  return /^\/kpi\/[A-Za-z0-9/_\-?=&%.]*$/.test(s) && !s.startsWith("//") ? s : fallback;
}

function withMsg(back: string, key: "ok" | "err", msg: string): string {
  const u = new URL(back, "http://x");
  u.searchParams.delete("ok");
  u.searchParams.delete("err");
  u.searchParams.set(key, msg.slice(0, 300));
  return `${u.pathname}${u.search}`;
}

/**
 * Server Action o'rami: servis xatosi (`AppError`) → `?err=`, muvaffaqiyat → `?ok=` (yoki `next` yo'li).
 * Mantiq servisda (D-91); bu faqat yo'naltirish.
 */
export async function runAction(back: string, fn: () => Promise<string | { ok: string; next?: string } | void>): Promise<never> {
  let target: string;
  try {
    const r = await fn();
    if (r && typeof r === "object") target = withMsg(r.next ?? back, "ok", r.ok);
    else target = withMsg(back, "ok", r ?? "Saqlandi");
  } catch (e) {
    if (e instanceof AppError) target = withMsg(back, "err", e.message);
    else {
      console.error(JSON.stringify({ level: "error", module: "kpi-admin", event: "action_failed", error: e instanceof Error ? e.name : "unknown" }));
      target = withMsg(back, "err", "Kutilmagan xato. Qayta urinib ko'ring.");
    }
  }
  redirect(target);
}

export const str = (f: FormData, k: string): string => {
  const v = f.get(k);
  return typeof v === "string" ? v : "";
};
