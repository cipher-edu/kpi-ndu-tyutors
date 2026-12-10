import { redirect } from "next/navigation";
import { homePathFor } from "@/components/shell/nav";
import { requirePageUser } from "@/server/auth";

/**
 * `/` → bosh sahifa (D-33, UX §1.1): faqat tyutor → /me, qolganlar → /dashboard/overview (`homePathFor`, F1 nav).
 */
export default async function HomePage() {
  const session = await requirePageUser(undefined, "/");
  redirect(homePathFor(session.grants));
}
