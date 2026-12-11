"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, useToast } from "@/components/ui";
import type { TrashActionState } from "@/app/(app)/trash/actions";

type RowAct = (kind: string, id: string) => Promise<TrashActionState>;

/*
 * D-128 · Savat qatori amallari: "Tiklash" (egasi yoki superadmin) va "Butunlay o'chirish" (faqat superadmin, ikki bosqichli tasdiq).
 * Server rad etsa (masalan davr yakunlangan) — xabar toast'da va qator yonida ko'rinadi.
 */
export function TrashRowActions({
  kind,
  id,
  title,
  canRestore,
  canPurge,
  restore,
  purge,
}: {
  kind: string;
  id: string;
  title: string;
  canRestore: boolean;
  canPurge: boolean;
  restore: RowAct;
  purge: RowAct;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const run = (fn: RowAct) =>
    start(async () => {
      setErr(null);
      const r = await fn(kind, id);
      if (r?.ok) {
        toast.success(r.message);
        router.refresh();
      } else if (r) {
        setErr(r.message);
        toast.error(r.message);
      }
      setConfirm(false);
    });

  if (!canRestore && !canPurge) return <span className="text-xs text-subtle">Faqat egasi yoki superadmin</span>;
  return (
    <span className="flex flex-col items-start gap-1">
      <span className="flex flex-wrap items-center gap-1.5">
        {canRestore ? (
          <Button type="button" size="xs" variant="secondary" iconLeft="refresh" loading={pending && !confirm} disabled={pending} onClick={() => run(restore)} aria-label={`Tiklash: ${title}`}>
            Tiklash
          </Button>
        ) : null}
        {canPurge ? (
          confirm ? (
            <>
              <Button type="button" size="xs" variant="danger" iconLeft="trash" loading={pending} disabled={pending} onClick={() => run(purge)} aria-label={`Butunlay o'chirishni tasdiqlash: ${title}`}>
                Ha, butunlay
              </Button>
              <Button type="button" size="xs" variant="ghost" disabled={pending} onClick={() => setConfirm(false)}>
                Bekor
              </Button>
            </>
          ) : (
            <Button type="button" size="xs" variant="danger-ghost" iconLeft="trash" disabled={pending} onClick={() => setConfirm(true)} aria-label={`Butunlay o'chirish: ${title}`}>
              Butunlay o&apos;chirish
            </Button>
          )
        ) : null}
      </span>
      {err ? (
        <span role="alert" className="max-w-64 text-xs text-danger-fg">
          {err}
        </span>
      ) : null}
    </span>
  );
}

/** Avtomatik tozalash sozlamasi (faqat superadmin). Standart: o'chiq — fayllar diskda qoladi. */
export function TrashSettingsForm({
  autoPurge,
  days,
  action,
}: {
  autoPurge: boolean;
  days: number;
  action: (prev: TrashActionState, form: FormData) => Promise<TrashActionState>;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3" aria-label="Savatni avtomatik tozalash">
      <label className="flex items-center gap-2 text-sm text-fg">
        <input type="checkbox" name="autoPurge" defaultChecked={autoPurge} />
        Avtomatik tozalash
      </label>
      <label className="flex items-center gap-2 text-sm text-fg">
        kundan keyin:
        <input type="number" name="days" min={7} max={365} defaultValue={days} className="h-9 w-20 rounded-control border border-line bg-surface px-2 text-sm" />
      </label>
      <Button type="submit" size="sm" variant="secondary" loading={pending}>
        Saqlash
      </Button>
      {state ? (
        <span role="status" className={state.ok ? "text-sm text-success-fg" : "text-sm text-danger-fg"}>
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
