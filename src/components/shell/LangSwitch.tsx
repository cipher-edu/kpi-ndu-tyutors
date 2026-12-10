"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { cn } from "@/components/ui/cn";
import { LANG_COOKIE, type Locale } from "@/components/ui/strings";
import { setPrefCookie } from "./preferences";

const OPTIONS: { value: Locale; label: string; lang: string }[] = [
  { value: "uz", label: "O'zb", lang: "uz-Latn" },
  { value: "uz-Cyrl", label: "Ўзб", lang: "uz-Cyrl" },
];

/** "O'zb | Ўзб" segmenti (`aria-pressed`). Cookie `te_lang` → server qayta chizadi (router.refresh). */
export function LangSwitch({ value, label }: { value: Locale; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div role="group" aria-label={label} aria-busy={pending || undefined} className="inline-flex h-[var(--te-h-sm)] items-center rounded-full bg-sunken p-0.5">
      {OPTIONS.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            lang={o.lang}
            aria-pressed={on}
            disabled={pending}
            onClick={() => {
              if (on) return;
              setPrefCookie(LANG_COOKIE, o.value);
              start(() => router.refresh());
            }}
            className={cn("h-full rounded-full px-2.5 text-xs font-medium transition-colors", on ? "bg-surface text-fg shadow-xs" : "text-muted hover:text-fg")}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
