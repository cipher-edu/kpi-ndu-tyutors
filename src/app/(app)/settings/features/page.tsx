import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui";
import { loadFeatureFlags } from "@/components/settings/api.server";
import { FeaturesView } from "@/components/settings/FeaturesView";
import { hasPermission, requirePageUser } from "@/server/auth";

export const metadata: Metadata = { title: "Funksiya kalitlari" };

export default async function FeaturesPage() {
  const session = await requirePageUser("settings.manage", "/settings/features");
  const flags = await loadFeatureFlags();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Funksiya kalitlari" description="O'zgarish darhol kuchga kiradi va audit jurnaliga yoziladi." />
      {!flags.ok ? (
        <EmptyState variant="error" description={flags.message} requestId={flags.requestId} retryHref="/settings/features" />
      ) : !flags.data.length ? (
        <EmptyState title="Funksiya kalitlari topilmadi" description="Seed bajarilmagan bo'lishi mumkin (B1)." />
      ) : (
        <FeaturesView flags={flags.data} canManage={hasPermission(session, "settings.manage")} />
      )}
    </div>
  );
}
