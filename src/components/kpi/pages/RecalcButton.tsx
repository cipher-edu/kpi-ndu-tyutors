"use client";

import { useActionState, useState } from "react";
import { Button, Modal, cn } from "@/components/ui";
import type { ActionState } from "@/app/(app)/kpi/my/actions";

/** "Qayta hisoblash" (admin, `kpi.results.recalculate`) — modal tasdig'i bilan. */
export function RecalcButton({ periodId, participants, action }: { periodId: string; participants: number; action: (p: ActionState, f: FormData) => Promise<ActionState> }) {
  const [open, setOpen] = useState(false);
  const [state, run, pending] = useActionState(action, null);
  return (
    <span className="flex flex-col items-end gap-1">
      <Button variant="secondary" iconLeft="refresh" onClick={() => setOpen(true)}>
        Qayta hisoblash
      </Button>
      {state ? <span role="status" className={cn("max-w-sm text-right text-xs", state.ok ? "text-success-fg" : "text-danger-fg")}>{state.message}</span> : null}
      <Modal open={open} onClose={() => setOpen(false)} title="Qayta hisoblash" description={`Tanlangan davr bo'yicha ${participants} ta tyutor qayta hisoblanadi. Faqat kirish ma'lumoti o'zgarganlar yangilanadi; yakuniy natijalar o'zgarmaydi.`}>
        <form
          action={async (fd) => {
            await run(fd);
            setOpen(false);
          }}
          className="flex justify-end gap-2"
        >
          <input type="hidden" name="periodId" value={periodId} />
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            Bekor qilish
          </Button>
          <Button type="submit" variant="primary" loading={pending}>
            Hisoblash
          </Button>
        </form>
      </Modal>
    </span>
  );
}
