"use client";

import { useRouter } from "next/navigation";
import { Drawer } from "@/components/ui";

/** URL'dagi kalit (`?submission=` / `?criterion=` / `?tutor=`) bilan ochiladigan drawer; yopilganda `closeHref` ga qaytadi. */
export function UrlDrawer({ title, description, closeHref, size = "md", children }: { title: React.ReactNode; description?: React.ReactNode; closeHref: string; size?: "md" | "lg" | "full"; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <Drawer open title={title} description={description} size={size} onClose={() => router.replace(closeHref, { scroll: false })}>
      {children}
    </Drawer>
  );
}
