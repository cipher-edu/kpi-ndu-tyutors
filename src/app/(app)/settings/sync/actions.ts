"use server";
/** I-QX08: sinxron konfliktini yechish (`sync.run`) — tyutorni tanlash yoki e'tiborsiz qoldirish; audit `sync.conflict.resolve`. */
import { redirect } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { resolveConflict } from "@/server/sync/conflicts";

export async function resolveConflictAction(form: FormData): Promise<void> {
  const ctx = await requirePageUser("sync.run", "/settings/sync?tab=conflicts");
  const id = String(form.get("id") ?? "");
  const action = form.get("action") === "ignore" ? "ignore" : "choose";
  const tutorId = String(form.get("tutorId") ?? "") || undefined;
  let msg = "resolved";
  try {
    await resolveConflict(ctx, id, action === "ignore" ? { action } : { action, tutorId });
  } catch {
    msg = "resolve_failed";
  }
  redirect(`/settings/sync?tab=conflicts&msg=${msg}`);
}
