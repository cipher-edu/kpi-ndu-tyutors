import "server-only";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";

/*
 * F2 yagona yuklash qatlami: barcha sahifa loader'lari `load()` orqali o'tadi → ma'lumot | xato + requestId.
 * Manba — FAQAT real lokal baza (HEMIS sinxroni natijasi va ERP yozuvlari, D-62d). Mock/fixture/demo yo'q.
 */

export type LoadError = { code: string; message: string; requestId: string };
/** `asOf` — sahifa asosiy manbasining oxirgi muvaffaqiyatli HEMIS sinxroni (ISO) yoki null (hali sinxronlanmagan). */
export type Loaded<T> = { ok: true; data: T; asOf: string | null } | { ok: false; error: LoadError };

export async function load<T>(fn: () => T | Promise<T>, asOf: string | null | Promise<string | null>): Promise<Loaded<T>> {
  try {
    const [data, at] = await Promise.all([fn(), asOf]);
    return { ok: true, data, asOf: at };
  } catch (e) {
    // notFound()/redirect() — Next o'zi ishlaydi (scope tashqarisi → 404).
    unstable_rethrow(e);
    const requestId = (await headers()).get("x-request-id") ?? crypto.randomUUID().slice(0, 8);
    // PII'siz strukturali log (ENGINEERING-STANDARDS §5).
    console.error(JSON.stringify({ level: "error", module: "f2.data", event: "load_failed", requestId, error: e instanceof Error ? e.name : "unknown" }));
    return { ok: false, error: { code: "INTERNAL", message: "Ma'lumotni yuklab bo'lmadi.", requestId } };
  }
}
