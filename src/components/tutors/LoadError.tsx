import { EmptyState } from "@/components/ui";
import type { LoadError as LoadErrorT } from "@/components/dashboard/load.server";

/** Xato holati (UX §3.2): panel ichida, requestId bilan, "Qayta urinish" — joriy URL'ni qayta yuklaydi. */
export function LoadError({ error, retryHref, compact }: { error: LoadErrorT; retryHref: string; compact?: boolean }) {
  return (
    <div className="rounded-card border border-danger-line bg-surface">
      <EmptyState variant="error" description={error.message} requestId={error.requestId} retryHref={retryHref} compact={compact} />
    </div>
  );
}
