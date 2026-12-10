import { redirect } from "next/navigation";

/** `/dashboard` → birinchi tab (UX §1.4). */
export default function DashboardIndex() {
  redirect("/dashboard/overview");
}
