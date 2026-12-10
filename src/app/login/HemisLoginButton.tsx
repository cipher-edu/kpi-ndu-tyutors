"use client";

import { useEffect, useState } from "react";
import { buttonClasses, cn, Icon, Spinner } from "@/components/ui";

/**
 * "HEMIS orqali kirish (xodim)" — to'liq sahifa o'tishi (`<a href>`, fetch emas — OAuth redirect, UX §4.1.1).
 * Bosilgach: spinner + "HEMIS'ga ulanmoqda…", ikki marta bosish bloklanadi; bfcache'dan qaytilsa holat tiklanadi.
 */
export function HemisLoginButton({
  href,
  label = "HEMIS orqali kirish (xodim)",
  className,
  ref,
}: {
  href: string;
  label?: string;
  className?: string;
  ref?: React.Ref<HTMLAnchorElement>;
}) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(false);
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  return (
    <a
      ref={ref}
      href={href}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onClick={(e) => {
        if (busy) {
          e.preventDefault();
          return;
        }
        setBusy(true);
      }}
      className={cn(buttonClasses({ variant: "primary", size: "lg", fullWidth: true }), busy && "pointer-events-none opacity-80", className)}
    >
      {busy ? <Spinner size={18} /> : <Icon name="logIn" size={18} />}
      {busy ? "HEMIS'ga ulanmoqda…" : label}
    </a>
  );
}
