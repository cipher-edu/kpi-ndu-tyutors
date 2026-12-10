"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui";

/*
 * UX §4.1.2: 60 s da bir marta `GET /api/auth/me`; rol berilsa (`status=active` va rol bor) → `/` (server tyutorni `/me`,
 * boshqalarni `/dashboard/overview` ga yo'naltiradi). 401 → `/login`. Tab yashirin bo'lsa so'rov yuborilmaydi.
 */
type Me = { data?: { user?: { status?: string }; roles?: unknown[] } };

export function PendingPoller({ intervalMs = 60_000 }: { intervalMs?: number }) {
  const [checking, setChecking] = useState(false);

  async function check() {
    setChecking(true);
    try {
      const res = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
      if (res.status === 401) return window.location.assign("/login");
      if (!res.ok) return;
      const me = (await res.json().catch(() => null)) as Me | null;
      if (me?.data?.user?.status === "active" && (me.data.roles?.length ?? 0) > 0) window.location.assign("/");
    } catch {
      /* tarmoq — keyingi urinishda */
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    const h = setInterval(() => {
      if (document.visibilityState === "visible") void check();
    }, intervalMs);
    return () => clearInterval(h);
  }, [intervalMs]);

  return (
    <Button variant="primary" iconLeft="refresh" loading={checking} onClick={() => void check()}>
      Sahifani yangilash
    </Button>
  );
}
