import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { NAV } from "@/components/shell/nav";
import { requirePageUser } from "@/server/auth";
import { Alert, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Qurilmoqda" };

/**
 * D-75: menyudagi hali qurilmagan sahifa (`pendingPage`) → "Qurilmoqda" holati (404 emas). Aniq `page.tsx` paydo bo'lishi
 * bilan Next o'sha yo'lni ustun qo'yadi va bu sahifa avtomatik ishlamay qoladi. Menyuda yo'q yo'l → odatiy 404.
 */
export default async function PendingPage({ params }: { params: Promise<{ pending: string[] }> }) {
  const { pending } = await params;
  const path = `/${pending.join("/")}`;
  const item = NAV.flatMap((g) => g.items).find((i) => i.pendingPage && (i.href === path || path.startsWith(`${i.match ?? i.href}/`)));
  if (!item) notFound();
  await requirePageUser(undefined, path);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Sahifa qurilmoqda" description={path} />
      <Alert tone="info" title="Bu bo'lim hozir ishlab chiqilmoqda">
        Sahifa real HEMIS va ERP ma&apos;lumotlari asosida qurilmoqda va tayyor bo&apos;lishi bilan shu manzilda avtomatik ochiladi. Hozircha{" "}
        <Link className="font-medium underline" href="/dashboard/overview">
          Universitet dashboard
        </Link>{" "}
        va{" "}
        <Link className="font-medium underline" href="/students">
          Talabalar
        </Link>{" "}
        bo&apos;limlaridan foydalaning.
      </Alert>
    </div>
  );
}
