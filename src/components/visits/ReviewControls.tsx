"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, cn, controlClasses } from "@/components/ui";
import type { ReviewFormState } from "@/app/(app)/visits/actions";

/*
 * D-120: tashrifni qabul qilish / rad etish. Rad etish — sabab majburiy (≥ 5 belgi); qarorni o'zgartirish ham sabab bilan.
 * Xonadon tashrifi — standart bo'yicha qaror xonadondagi barcha qatorlarga ("faqat shu talaba" — istisno).
 * Ommaviy qabul — jadvaldagi belgilangan qatorlar (`form="visits-bulk"` checkbox'lari).
 */

type Action = (prev: ReviewFormState, form: FormData) => Promise<ReviewFormState>;

export function ReviewPanel({
  action,
  visitId,
  status,
  human,
  householdSize,
}: {
  action: Action;
  visitId: string;
  status: "pending" | "approved" | "rejected";
  human: boolean;
  householdSize: number;
}) {
  const [state, run, pending] = useActionState(action, null);
  const [mode, setMode] = useState<"approved" | "rejected" | null>(null);
  const router = useRouter();
  useEffect(() => {
    if (state?.ok) {
      setMode(null);
      router.refresh();
    }
  }, [state, router]);
  const changing = human || status !== "pending";
  const needNote = mode === "rejected" || (changing && mode !== null && mode !== status);
  return (
    <div className="flex flex-col gap-3" data-testid="review-panel">
      {state ? <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant={mode === "approved" ? "primary" : "secondary"} size="sm" iconLeft="check" disabled={pending || (status === "approved" && human)} onClick={() => setMode("approved")}>
          Qabul qilish
        </Button>
        <Button type="button" variant={mode === "rejected" ? "danger" : "danger-ghost"} size="sm" iconLeft="x" disabled={pending || (status === "rejected" && human)} onClick={() => setMode("rejected")}>
          Rad etish
        </Button>
      </div>
      {mode ? (
        <form action={run} className="flex flex-col gap-2">
          <input type="hidden" name="ids" value={visitId} />
          <input type="hidden" name="decision" value={mode} />
          <label className="flex flex-col gap-1 text-xs text-muted">
            {needNote ? (mode === "rejected" ? "Rad etish sababi (majburiy)" : "Qarorni o'zgartirish sababi (majburiy)") : "Izoh (ixtiyoriy)"}
            <textarea name="note" rows={2} maxLength={500} minLength={needNote ? 5 : undefined} required={needNote} className={cn(controlClasses, "px-2.5 py-2 text-sm text-fg")} />
          </label>
          {householdSize > 1 ? (
            <label className="inline-flex items-center gap-2 text-sm text-fg">
              <input type="checkbox" name="household" value="off" />
              {`Faqat shu talabaga (standart: xonadondagi barcha ${householdSize} ta tashrifga)`}
            </label>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" variant={mode === "rejected" ? "danger" : "primary"} loading={pending} disabled={pending}>
              {mode === "rejected" ? "Rad etishni tasdiqlash" : "Qabul qilishni tasdiqlash"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setMode(null)} disabled={pending}>
              Bekor qilish
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

export const BULK_FORM_ID = "visits-bulk";

/** Ommaviy qabul: jadvaldagi `form="visits-bulk"` checkbox'lari shu formaga tegishli. */
export function BulkReviewBar({ action }: { action: Action }) {
  const [state, run, pending] = useActionState(action, null);
  const router = useRouter();
  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state, router]);
  return (
    <form id={BULK_FORM_ID} action={run} className="flex flex-wrap items-center gap-2" data-testid="bulk-review">
      <input type="hidden" name="decision" value="approved" />
      <Button type="submit" size="sm" variant="primary" iconLeft="check" loading={pending} disabled={pending}>
        Belgilanganlarni qabul qilish
      </Button>
      <span className="text-xs text-muted">Xonadon tashriflari — butun xonadon bilan.</span>
      {state ? <span className={cn("text-sm", state.ok ? "text-success-fg" : "text-danger-fg")}>{state.message}</span> : null}
    </form>
  );
}

/** Jadval sarlavhasidagi "hammasini belgilash". */
export function SelectAllBox({ label }: { label: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      onChange={(e) => {
        const on = e.currentTarget.checked;
        document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][form="${BULK_FORM_ID}"]`).forEach((x) => (x.checked = on));
      }}
    />
  );
}
