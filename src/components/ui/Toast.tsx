"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "./cn";
import { useUiStrings } from "./i18n";
import { Icon, type IconName } from "./icons";

/*
 * Toast (DESIGN §7.7): o'ng past, max 3, 5 s; xato (`danger`) — qo'lda yopiladi (`role="alert"`).
 * Hudud `popover="manual"` — ochiq `<dialog>` ustida ham ko'rinadi (top layer). `AppShell` provider'ni o'rnatadi.
 */

export type ToastTone = "neutral" | "success" | "warning" | "danger" | "info";
export type ToastInput = {
  title: React.ReactNode;
  description?: React.ReactNode;
  tone?: ToastTone;
  /** ms; 0 = qo'lda yopiladi. Standart 5000, danger — 0 */
  duration?: number;
  action?: { label: string; onClick: () => void };
};
type ToastItem = ToastInput & { id: number };

export type ToastApi = {
  toast: (t: ToastInput) => number;
  success: (title: React.ReactNode, description?: React.ReactNode) => number;
  error: (title: React.ReactNode, description?: React.ReactNode) => number;
  dismiss: (id: number) => void;
};

const MAX = 3;
const Ctx = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const c = useContext(Ctx);
  if (!c) throw new Error("useToast() <ToastProvider> ichida ishlatilishi kerak");
  return c;
}

const toneIcon: Record<ToastTone, IconName> = { neutral: "info", success: "checkCircle", warning: "alert", danger: "xCircle", info: "info" };
const toneCls: Record<ToastTone, string> = { neutral: "text-muted", success: "text-success", warning: "text-warning", danger: "text-danger", info: "text-info" };

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const t = useUiStrings();
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    setItems((xs) => xs.filter((x) => x.id !== id));
    const tm = timers.current.get(id);
    if (tm) clearTimeout(tm);
    timers.current.delete(id);
  }, []);

  const toast = useCallback(
    (input: ToastInput) => {
      const id = ++seq.current;
      setItems((xs) => [...xs.slice(-(MAX - 1)), { ...input, id }]);
      const dur = input.duration ?? (input.tone === "danger" ? 0 : 5000);
      if (dur > 0) timers.current.set(id, setTimeout(() => dismiss(id), dur));
      return id;
    },
    [dismiss],
  );

  useEffect(() => {
    const map = timers.current;
    return () => map.forEach(clearTimeout);
  }, []);

  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = region.current;
    if (!el || typeof el.showPopover !== "function") return;
    try {
      if (el.matches(":popover-open")) el.hidePopover();
      el.showPopover(); // har doim ochiq (live region), eng so'nggi dialog ustiga ko'chadi
    } catch {
      /* popover qo'llab-quvvatlanmaydi — oddiy fixed qatlam */
    }
  }, [items]);

  const api = useMemo<ToastApi>(
    () => ({
      toast,
      dismiss,
      success: (title, description) => toast({ title, description, tone: "success" }),
      error: (title, description) => toast({ title, description, tone: "danger" }),
    }),
    [toast, dismiss],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      <div
        ref={region}
        popover="manual"
        aria-live="polite"
        aria-relevant="additions"
        className="pointer-events-none fixed inset-auto bottom-4 right-4 z-[var(--te-z-toast)] m-0 flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2 overflow-visible border-0 bg-transparent p-0"
      >
        {items.map((it) => {
          const tone = it.tone ?? "neutral";
          return (
            <div key={it.id} role={tone === "danger" ? "alert" : "status"} className="pointer-events-auto flex items-start gap-3 rounded-lg border border-line bg-raised p-3 text-fg shadow-lg">
              <Icon name={toneIcon[tone]} size={18} className={cn("mt-0.5", toneCls[tone])} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{it.title}</p>
                {it.description ? <p className="mt-0.5 text-sm text-muted">{it.description}</p> : null}
                {it.action ? (
                  <button
                    type="button"
                    className="mt-1.5 text-sm font-medium text-link hover:underline"
                    onClick={() => {
                      it.action!.onClick();
                      dismiss(it.id);
                    }}
                  >
                    {it.action.label}
                  </button>
                ) : null}
              </div>
              <button type="button" aria-label={t.dismiss} onClick={() => dismiss(it.id)} className="grid size-6 place-items-center rounded-md text-subtle hover:bg-hover hover:text-fg">
                <Icon name="x" size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </Ctx.Provider>
  );
}
