"use server";
/**
 * D-117: tyutorsiz guruhni tyutorga qo'lda biriktirish (`tutors.manage`). Mavjud oqim: `assignTutorGroup` (source=manual,
 * audit `tutor.group.assign`, tyutor scope'i) + `respreadTutor` (guruh talabalarini `tutor_students` ga yoyish).
 * HEMIS'ga so'rov yo'q.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { assignTutorGroup } from "@/server/org/tutors";
import { respreadTutor } from "@/server/org/tutor-link";
import { getAssignContext } from "@/server/students/unassigned";
import { educationYear } from "@/server/sync/util";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Faqat ichki `/students/unassigned` yo'li (open-redirect yo'q). */
const safeBack = (v: string) => (/^\/students\/unassigned(\?[^\s\\]*)?$/.test(v) && !v.startsWith("//") ? v : "/students/unassigned?view=groups");

export async function assignUnassignedGroupAction(form: FormData): Promise<void> {
  const groupId = String(form.get("groupId") ?? "");
  const tutorId = String(form.get("tutorId") ?? "");
  const back = safeBack(String(form.get("back") ?? ""));
  const ctx = await requirePageUser("tutors.manage", "/students/unassigned");
  const self = `/students/unassigned/assign?group=${encodeURIComponent(groupId)}&back=${encodeURIComponent(back)}`;
  if (!UUID.test(groupId) || !UUID.test(tutorId)) redirect(`${self}&err=input`);
  // Guruh scope ichida va mavjudmi; tyutor ro'yxatdan (faol, scope ichida) tanlanganmi
  const ac = await getAssignContext(ctx, groupId);
  if (!ac) redirect(`${self}&err=group`);
  if (!ac.tutors.some((t) => t.id === tutorId)) redirect(`${self}&err=tutor`);
  let err: string | null = null;
  try {
    await assignTutorGroup(ctx, tutorId, { groupId, educationYear: educationYear() });
    await respreadTutor(tutorId);
  } catch (e) {
    err = e instanceof Error && /allaqachon/.test(e.message) ? "dup" : "assign";
  }
  revalidatePath("/students/unassigned");
  revalidatePath(`/tutors/${tutorId}`);
  if (err) redirect(`${self}&err=${err}`);
  const sep = back.includes("?") ? "&" : "?";
  redirect(`${back}${sep}ok=assigned`);
}
