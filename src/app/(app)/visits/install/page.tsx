import type { Metadata } from "next";
import Link from "next/link";
import { requirePageUser } from "@/server/auth";
import { PageHeader } from "@/components/ui";
import { InstallGuide } from "@/components/pwa/InstallGuide";

export const metadata: Metadata = { title: "Telefonga o'rnatish" };

/** D-126 · PWA o'rnatish ko'rsatmasi (har qanday kirgan foydalanuvchi). */
export default async function InstallPage() {
  await requirePageUser(undefined, "/visits/install");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Telefonga o'rnatish"
        description="Ilovani telefon uy ekraniga qo'shing — tez ochiladi va tashrifni internetsiz ham kiritish mumkin."
        meta={
          <Link href="/visits" className="text-sm font-medium text-link hover:underline">
            ← Tashriflar
          </Link>
        }
      />
      <InstallGuide />
    </div>
  );
}
