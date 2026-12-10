import { redirect } from "next/navigation";

/** `/monitoring` → birinchi tab (dashboard-monitoring §4.R.1). */
export default function MonitoringIndex() {
  redirect("/monitoring/students");
}
