import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { leadershipAccess } from "@/server/leadership/access";

/**
 * D-122: kirish tekshiruvi layout'da — `loading.tsx` (Suspense) oqimi boshlanishidan OLDIN, shunda ruxsatsiz rol aniq HTTP 404 oladi
 * (S-W4-02 / I-W401 bilan bir xil yondashuv).
 */
export default async function LeadershipLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePageUser(undefined, "/dashboard/leadership");
  if (leadershipAccess(ctx.grants).kind === "none") notFound();
  return children;
}
