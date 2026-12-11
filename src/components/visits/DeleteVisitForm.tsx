"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, FieldRow, Textarea, useToast } from "@/components/ui";
import type { VisitFormState } from "@/app/(app)/visits/new/actions";

/*
 * Tashrifni o'chirish (D-94, people-visits P4 matni): sabab majburiy (5–500 belgi), yumshoq o'chirish, audit.
 * Ikki bosqich: "O'chirish…" → sabab maydoni + tasdiq tugmasi (tasodifiy bosishdan himoya).
 */
export function DeleteVisitForm({ id, version, action }: { id: string; version: number; action: (prev: VisitFormState, form: FormData) => Promise<VisitFormState> }) {
  const [state, formAction, pending] = useActionState(action, null);
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const toast = useToast();

  useEffect(() => {
    if (state?.ok) {
      toast.success(state.message);
      router.push("/visits");
      router.refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  if (!open) {
    return (
      <div>
        <Button type="button" variant="danger" iconLeft="trash" onClick={() => setOpen(true)}>
          Tashrifni o&apos;chirish…
        </Button>
      </div>
    );
  }
  const err = state && !state.ok ? (state.fields?.reason ?? null) : null;
  return (
    <form
      className="flex max-w-2xl flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="version" value={version} />
      {state && !state.ok && !state.fields?.reason ? (
        <Alert tone="danger" title="Tashrif o'chirilmadi">
          {state.message}
        </Alert>
      ) : null}
      <FieldRow id="visit-delete-reason" label="Tashrif savatga o'tkaziladi (tiklash mumkin). Bu amal KPI qamroviga ta'sir qiladi va jurnalga yoziladi. Sabab:" required error={err ?? undefined} hint="Kamida 5 belgi, ko'pi bilan 500.">
        {(p) => <Textarea {...p} name="reason" rows={2} minLength={5} maxLength={500} invalid={!!err} autoFocus />}
      </FieldRow>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="danger" iconLeft="trash" loading={pending} disabled={pending}>
          O&apos;chirish
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
          Bekor qilish
        </Button>
      </div>
    </form>
  );
}
