"use client";

import { useState } from "react";

/*
 * Chiqish: B2 `POST /api/auth/logout` JSON qaytaradi (`{data:{ok:true}}`), shuning uchun fetch → `/login` ga to'liq o'tish.
 * JS'siz zaxira — oddiy `<form method="post">` (javob JSON bo'lsa ham sessiya o'chadi).
 * Xato/tarmoq uzilsa ham `/login` ga o'tamiz: server cookie'ni tozalagan bo'lishi mumkin, aks holda middleware qaytaradi.
 */
export function LogoutButton({
  action = "/api/auth/logout",
  className,
  children,
  "aria-label": ariaLabel,
  title,
}: {
  action?: string;
  className?: string;
  children: React.ReactNode;
  "aria-label"?: string;
  title?: string;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <form
      action={action}
      method="post"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
          await fetch(action, { method: "POST", credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
        } finally {
          window.location.assign("/login");
        }
      }}
    >
      <button type="submit" disabled={busy} aria-busy={busy || undefined} aria-label={ariaLabel} title={title} className={className}>
        {children}
      </button>
    </form>
  );
}
