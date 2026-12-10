"use client";

import { useEffect, useId, useRef } from "react";
import { IconButton } from "./Button";
import { cn } from "./cn";
import { useUiStrings } from "./i18n";
import { Skeleton } from "./Skeleton";

/*
 * Drawer / Modal (DESIGN §7.7) — native `<dialog>`: top layer, fon `inert`, Esc, fokus tuzog'i brauzerda.
 * Ochilganda fokus: `initialFocus` → `[data-autofocus]` → body'dagi birinchi boshqaruv → yopish tugmasi.
 * Yopilganda fokus ochgan elementga qaytadi. Harakat — `.te-drawer` / `.te-dialog` (D1, reduced-motion hurmat qilinadi).
 */

type BaseProps = {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  /** false → Esc/fon bosilishi yopmaydi (saqlanayotganda) */
  dismissible?: boolean;
  initialFocus?: React.RefObject<HTMLElement | null>;
  className?: string;
};

function useNativeDialog(open: boolean, onClose: () => void, dismissible: boolean, initialFocus?: React.RefObject<HTMLElement | null>) {
  const ref = useRef<HTMLDialogElement>(null);
  const restore = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      restore.current = document.activeElement as HTMLElement | null;
      d.showModal();
      requestAnimationFrame(() => {
        if (initialFocus?.current) return initialFocus.current.focus();
        const target =
          d.querySelector<HTMLElement>("[data-autofocus]") ??
          d.querySelector<HTMLElement>("[data-dialog-body] :is(input,select,textarea,button,[href]):not([disabled])") ??
          d.querySelector<HTMLElement>("[data-dialog-close]");
        target?.focus();
      });
    } else if (!open && d.open) {
      d.close();
      restore.current?.focus?.();
    }
  }, [open, initialFocus]);

  // Komponent ochiq holda unmount bo'lsa ham fokus qaytsin
  useEffect(() => () => restore.current?.focus?.(), []);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const onCancel = (e: Event) => {
      e.preventDefault();
      if (dismissible) onCloseRef.current();
    };
    d.addEventListener("cancel", onCancel);
    return () => d.removeEventListener("cancel", onCancel);
  }, [dismissible]);

  const onBackdrop = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (dismissible && e.target === e.currentTarget) onCloseRef.current();
  };
  return { ref, onBackdrop };
}

function DialogHeader({ id, title, description, extra, dismissible, onClose, bordered }: { id: string; title: React.ReactNode; description?: React.ReactNode; extra?: React.ReactNode; dismissible: boolean; onClose: () => void; bordered?: boolean }) {
  const t = useUiStrings();
  return (
    <header className={cn("flex items-start justify-between gap-3 px-5 py-3.5", bordered && "border-b border-line")}>
      <div className="min-w-0">
        <h2 id={`${id}-t`} className="truncate text-lg font-semibold">
          {title}
        </h2>
        {description ? (
          <p id={`${id}-d`} className="mt-0.5 text-sm text-muted">
            {description}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {extra}
        {dismissible ? <IconButton data-dialog-close icon="x" label={t.close} size="sm" onClick={onClose} /> : null}
      </div>
    </header>
  );
}

export type DrawerProps = BaseProps & {
  /** md 560 · lg 720 ("Tyutor KPI tahlili") · full */
  size?: "md" | "lg" | "full";
  side?: "right" | "left";
  headerExtra?: React.ReactNode;
  /** Body o'rniga skelet bloklar */
  loading?: boolean;
};

const drawerW = { md: "sm:max-w-[var(--te-drawer-w)]", lg: "sm:max-w-[var(--te-drawer-w-lg)]", full: "" } as const;

export function Drawer({ open, onClose, title, description, children, footer, dismissible = true, initialFocus, size = "md", side = "right", headerExtra, loading, className }: DrawerProps) {
  const t = useUiStrings();
  const id = useId();
  const { ref, onBackdrop } = useNativeDialog(open, onClose, dismissible, initialFocus);
  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-t`}
      aria-describedby={description ? `${id}-d` : undefined}
      onClick={onBackdrop}
      className={cn(
        "te-drawer fixed inset-y-0 m-0 h-dvh max-h-dvh w-full max-w-full overflow-hidden border-line bg-surface p-0 text-fg shadow-lg",
        side === "right" ? "left-auto right-0 border-l sm:rounded-l-card" : "te-drawer-left left-0 right-auto border-r sm:rounded-r-card",
        drawerW[size],
        className,
      )}
    >
      {open ? (
        <div className="flex h-full flex-col">
          <DialogHeader id={id} title={title} description={description} extra={headerExtra} dismissible={dismissible} onClose={onClose} bordered />
          <div data-dialog-body aria-busy={loading || undefined} className="te-scroll min-h-0 flex-1 overflow-auto px-5 py-4">
            {loading ? (
              <div className="flex flex-col gap-4">
                <span className="te-sr-only">{t.loading}</span>
                <Skeleton height={96} radius={14} />
                <Skeleton lines={4} />
                <Skeleton height={160} radius={14} />
              </div>
            ) : (
              children
            )}
          </div>
          {footer ? <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface-2 px-5 py-3">{footer}</footer> : null}
        </div>
      ) : null}
    </dialog>
  );
}

export type ModalProps = BaseProps & { size?: "sm" | "md" | "lg" | "xl" };

export function Modal({ open, onClose, title, description, children, footer, dismissible = true, initialFocus, size = "md", className }: ModalProps) {
  const id = useId();
  const { ref, onBackdrop } = useNativeDialog(open, onClose, dismissible, initialFocus);
  const w = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" }[size];
  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-t`}
      aria-describedby={description ? `${id}-d` : undefined}
      onClick={onBackdrop}
      className={cn("te-dialog m-auto max-h-[min(88dvh,900px)] w-[calc(100%-2rem)] overflow-hidden rounded-card border border-line bg-surface p-0 text-fg shadow-lg", w, className)}
    >
      {open ? (
        <div className="flex max-h-[inherit] flex-col">
          <DialogHeader id={id} title={title} description={description} dismissible={dismissible} onClose={onClose} />
          <div data-dialog-body className="te-scroll min-h-0 flex-1 overflow-auto px-5 pb-4">
            {children}
          </div>
          {footer ? <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line-subtle bg-surface-2 px-5 py-3">{footer}</footer> : null}
        </div>
      ) : null}
    </dialog>
  );
}
