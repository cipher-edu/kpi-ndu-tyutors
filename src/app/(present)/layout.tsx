import { notFound } from "next/navigation";
import { requirePageUser } from "@/server/auth";
import { presentationAccess } from "@/server/presentation/access";
import "@/components/presentation/presentation.css";

/**
 * D-132: taqdimot — sidebar'siz, to'liq kenglik (alohida route group). Sessiya majburiy (`requirePageUser` → /login?next=),
 * kirish tekshiruvi layout'da — `loading.tsx` oqimidan OLDIN, ruxsatsiz rol aniq HTTP 404 oladi (D-122 bilan bir xil).
 */
export default async function PresentLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePageUser(undefined, "/presentation");
  if (presentationAccess(ctx.grants).kind === "none") notFound();
  return children;
}
