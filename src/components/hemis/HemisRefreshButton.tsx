"use client";
/** H1 — "HEMIS'dan yangilash" tugmasi: server action natijasi (flash) va oxirgi yangilangan vaqt. */
import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";
import { formatDateTime } from "@/components/ui/format";
import type { RefreshResult } from "@/server/sync/refresh-one";

type Action = (prev: RefreshResult | null, form: FormData) => Promise<RefreshResult>;

const TONE: Record<RefreshResult["tone"], string> = {
  success: "border-success-line bg-success-soft text-success-fg",
  warning: "border-warning-line bg-warning-soft text-warning-fg",
  danger: "border-danger-line bg-danger-soft text-danger-fg",
};

export function HemisRefreshButton({ action, id, lastAt }: { action: Action; id: string; lastAt: string | null }) {
  const [state, run, pending] = useActionState(action, null);
  const at = (state?.ok ? state.at : null) ?? lastAt;
  return (
    <div className="flex flex-col items-end gap-1">
      <form action={run} className="flex items-center gap-2">
        <input type="hidden" name="id" value={id} />
        <span className="text-2xs text-subtle" title="Shu sahifadan oxirgi marta HEMIS'dan yangilangan vaqt">
          {at ? `Oxirgi yangilash: ${formatDateTime(at)}` : "Qo'lda yangilanmagan"}
        </span>
        <Button type="submit" size="sm" iconLeft="refresh" loading={pending}>
          {pending ? "Yangilanmoqda…" : "HEMIS'dan yangilash"}
        </Button>
      </form>
      {state && !pending ? (
        <p role={state.tone === "danger" ? "alert" : "status"} className={cn("max-w-md rounded-md border px-2.5 py-1.5 text-xs", TONE[state.tone])}>
          {state.message}
        </p>
      ) : null}
    </div>
  );
}
