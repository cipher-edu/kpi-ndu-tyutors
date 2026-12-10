"use client";

import { EmptyState } from "@/components/ui";

/** Xato holati (UX §3.2): "Ma'lumotni yuklab bo'lmadi · [Qayta urinish] · ID". */
export default function NotificationsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="rounded-card border border-line bg-surface">
      <EmptyState variant="error" requestId={error.digest} onRetry={reset} />
    </div>
  );
}
