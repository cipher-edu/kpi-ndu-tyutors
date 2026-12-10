"use server";
/** Tyutor kartochkasi: admin guruhni qo'lda biriktiradi / olib tashlaydi (`tutors.manage`, scope tekshiruvi servisda). */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { assignTutorGroup, getTutor } from "@/server/org/tutors";
import { closeTutorGroup, respreadTutor } from "@/server/org/tutor-link";
import { hasPermission, requirePermission } from "@/server/rbac";
import { refreshTutorFromHemis, type RefreshResult } from "@/server/sync/refresh-one";
import { educationYear } from "@/server/sync/util";
import { audit } from "@/server/http/service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function assignGroupAction(form: FormData): Promise<void> {
  const tutorId = String(form.get("tutorId") ?? "");
  const groupId = String(form.get("groupId") ?? "");
  const ctx = await requirePageUser("tutors.manage", `/tutors/${tutorId}`);
  if (!UUID.test(tutorId) || !UUID.test(groupId)) redirect(`/tutors/${tutorId}?err=group`);
  let err: string | null = null;
  try {
    await assignTutorGroup(ctx, tutorId, { groupId, educationYear: educationYear() });
    await respreadTutor(tutorId);
  } catch (e) {
    err = e instanceof Error && /allaqachon/.test(e.message) ? "dup" : "assign";
  }
  revalidatePath(`/tutors/${tutorId}`);
  redirect(`/tutors/${tutorId}${err ? `?err=${err}` : "?ok=assigned"}`);
}

export async function unassignGroupAction(form: FormData): Promise<void> {
  const tutorId = String(form.get("tutorId") ?? "");
  const groupId = String(form.get("groupId") ?? "");
  const ctx = await requirePageUser("tutors.manage", `/tutors/${tutorId}`);
  requirePermission(ctx, "tutors.manage");
  if (!UUID.test(tutorId) || !UUID.test(groupId)) redirect(`/tutors/${tutorId}`);
  const t = await getTutor(ctx, tutorId, "tutors.manage");
  await closeTutorGroup(t.id, groupId);
  await audit(ctx, { action: "tutor.group.unassign", entity: "tutor", entityId: t.id, facultyId: t.facultyId, after: { groupId } });
  revalidatePath(`/tutors/${tutorId}`);
  redirect(`/tutors/${tutorId}?ok=removed`);
}

/** H1 — "HEMIS'dan yangilash": shu tyutorning guruhlari/talabalari (`sync.run` yoki `tutors.manage`; scope — `getTutor`). */
export async function refreshTutorAction(_prev: RefreshResult | null, form: FormData): Promise<RefreshResult> {
  const tutorId = String(form.get("id") ?? "");
  const ctx = await requirePageUser("tutors.read", `/tutors/${tutorId}`);
  if (!hasPermission(ctx, "sync.run") && !hasPermission(ctx, "tutors.manage")) return { ok: false, tone: "danger", message: "Ruxsat yo'q: HEMIS'dan yangilash faqat administratorlarga.", at: null };
  if (!UUID.test(tutorId)) return { ok: false, tone: "danger", message: "Tyutor topilmadi.", at: null };
  const t = await getTutor(ctx, tutorId).catch(() => null);
  if (!t) return { ok: false, tone: "danger", message: "Tyutor topilmadi.", at: null };
  const r = await refreshTutorFromHemis(ctx, t.id);
  revalidatePath(`/tutors/${tutorId}`);
  return r;
}
