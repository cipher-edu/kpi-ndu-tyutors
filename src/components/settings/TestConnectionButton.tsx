"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, useToast } from "@/components/ui";
import { settingsApi } from "./api.client";
import type { IntegrationKey } from "./types";

/** "Ulanishni tekshirish" — `POST /settings/integrations/:key/test` (server 15 daqiqada ko'pi bilan 1 marta HEMIS'ga boradi, §10.1 kesh). */
export function TestConnectionButton({ integrationKey }: { integrationKey: IntegrationKey }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const router = useRouter();
  async function run() {
    setBusy(true);
    const res = await settingsApi.testIntegration(integrationKey);
    setBusy(false);
    if (!res.ok) {
      toast.toast({ tone: res.status === 429 ? "warning" : "danger", title: "Tekshiruv bajarilmadi", description: res.requestId ? `${res.message} (ID: ${res.requestId})` : res.message });
      return;
    }
    toast.success(res.data.status === "ok" ? "Ulanish OK" : "Tekshiruv yakunlandi", res.data.lastCheck?.message ?? undefined);
    router.refresh();
  }
  return (
    <Button size="sm" iconLeft="activity" loading={busy} onClick={run}>
      Ulanishni tekshirish
    </Button>
  );
}
