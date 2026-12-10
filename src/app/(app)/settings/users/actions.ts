"use server";
/** HEMIS xodimini ERP foydalanuvchisi qilish (`users.manage`) → so'ng drawer'da rol beriladi. */
import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { requirePageUser } from "@/server/auth";
import { createUser } from "@/server/org/users";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function addStaffUserAction(form: FormData): Promise<void> {
  const ctx = await requirePageUser("users.manage", "/settings/users");
  const employeeId = String(form.get("employeeId") ?? "");
  const back = String(form.get("staff") ?? "");
  if (!UUID.test(employeeId)) redirect("/settings/users");
  const r = (await db.execute(sql`select e.full_name, e.hemis_id, (select u.id from users u where u.employee_id = e.id or lower(u.name) = lower(e.full_name) order by (u.employee_id = e.id) desc limit 1) as uid from employees e where e.id = ${employeeId}`)) as unknown as {
    rows: { full_name: string; hemis_id: number; uid: string | null }[];
  };
  const e = r.rows[0];
  if (!e) redirect("/settings/users");
  if (e.uid) redirect(`/settings/users?open=${e.uid}`);
  const u = await createUser(ctx, { login: `hemis-${e.hemis_id}`, name: e.full_name, employeeId, status: "active" });
  redirect(`/settings/users?open=${u.id}${back ? `&staff=${encodeURIComponent(back)}` : ""}`);
}
