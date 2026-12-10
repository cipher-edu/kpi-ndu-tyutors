"use client";

import { useId, useRef, useState } from "react";
import { Button, cn } from "@/components/ui";

/**
 * Faqat o'qish + Nusxalash (UX §0, §4.11.2). Qiymat tahrirlanmaydi; `<input readOnly>` — klaviatura bilan tanlash/ko'rish mumkin.
 * Clipboard API yo'q (http, eski brauzer) → matn belgilanadi va "Ctrl+C bosing" deyiladi.
 */
export function CopyField({ label, value, className }: { label: string; value: string; className?: string }) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      ref.current?.select();
      setState("manual");
    }
    window.setTimeout(() => setState("idle"), 2500);
  }

  return (
    <div className={cn("flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3", className)}>
      <label htmlFor={id} className="w-28 shrink-0 text-xs font-medium text-muted">
        {label}
      </label>
      <div className="flex min-w-0 flex-1 items-stretch gap-2">
        <input
          ref={ref}
          id={id}
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          spellCheck={false}
          className="te-num min-w-0 flex-1 rounded-md border border-line bg-sunken px-3 py-1.5 font-mono text-xs text-fg focus-visible:outline-2 focus-visible:outline-ring"
        />
        <Button size="sm" iconLeft={state === "copied" ? "check" : "copy"} onClick={copy} aria-describedby={`${id}-st`}>
          {state === "copied" ? "Nusxalandi" : "Nusxalash"}
        </Button>
      </div>
      <span id={`${id}-st`} role="status" aria-live="polite" className="sr-only">
        {state === "copied" ? "Nusxalandi" : state === "manual" ? "Matn belgilandi — Ctrl+C bosing" : ""}
      </span>
    </div>
  );
}
