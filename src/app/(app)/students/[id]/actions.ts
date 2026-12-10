"use server";
/** H1 — talaba kartochkasi: "HEMIS'dan yangilash" (faqat shu talaba; `sync.run` + `students.read` scope). */
import { revalidatePath } from "next/cache";
import { requirePageUser } from "@/server/auth";
import { hasPermission } from "@/server/rbac";
import { getStudentDetail } from "@/server/students/registry";
import { refreshStudentFromHemis, type RefreshResult } from "@/server/sync/refresh-one";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function refreshStudentAction(_prev: RefreshResult | null, form: FormData): Promise<RefreshResult> {
  const id = String(form.get("id") ?? "");
  const ctx = await requirePageUser("students.read", `/students/${id}`);
  if (!hasPermission(ctx, "sync.run")) return { ok: false, tone: "danger", message: "Ruxsat yo'q: HEMIS'dan yangilash faqat administratorlarga.", at: null };
  if (!UUID.test(id) || !(await getStudentDetail(ctx, id))) return { ok: false, tone: "danger", message: "Talaba topilmadi.", at: null };
  const r = await refreshStudentFromHemis(ctx, id);
  revalidatePath(`/students/${id}`);
  return r;
}
