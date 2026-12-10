import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui";
import { loadHemisRequests, loadIntegrations } from "@/components/settings/api.server";
import { hemisApiBaseUrl, hemisCallbacks, portalHost } from "@/components/settings/callbacks.server";
import { IntegrationsView } from "@/components/settings/IntegrationsView";
import { hasPermission, requirePageUser } from "@/server/auth";

export const metadata: Metadata = { title: "Integratsiyalar" };

/** Integratsiyalar (UX §4.11.2). admin — o'qish + tekshirish; superadmin — kalit yozish (`integrations.manage`). */
export default async function IntegrationsPage() {
  const session = await requirePageUser("integrations.read", "/settings/integrations");
  const [items, hemis] = await Promise.all([loadIntegrations(), loadHemisRequests(session, 60)]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Integratsiyalar"
        description="HEMIS bilan ikki mustaqil ulanish: kirish (OAuth) va ma'lumot yuklash (Backend API). Kalit qiymatlari hech qachon ko'rsatilmaydi."
      />
      {!items.ok ? (
        <EmptyState variant="error" description={items.message} requestId={items.requestId} retryHref="/settings/integrations" />
      ) : (
        <IntegrationsView
          items={items.data}
          hemis={hemis.ok ? hemis.data : null}
          callbacks={hemisCallbacks()}
          portals={{ employee: portalHost("employee"), student: portalHost("student") }}
          apiBaseUrl={hemisApiBaseUrl()}
          canWrite={hasPermission(session, "integrations.manage")}
        />
      )}
    </div>
  );
}
