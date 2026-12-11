"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * K1 · `/kpi/review` navbatini har `intervalMs` (standart 30 s) yangilaydi (`router.refresh()` — faqat lokal DB, HEMIS emas).
 * Sahifa yashirin bo'lsa yoki `paused` (baholash drawer'i ochiq — yozilayotgan izoh yo'qolmasin) — so'rov yo'q.
 */
export function AutoRefresh({ intervalMs = 30_000, paused = false }: { intervalMs?: number; paused?: boolean }) {
  const router = useRouter();
  const [at, setAt] = useState<string | null>(null);

  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      router.refresh();
      setAt(new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date()));
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs, paused, router]);

  return (
    <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5 text-xs text-muted" data-testid="kpi-autorefresh">
      <span aria-hidden className={paused ? "size-2 rounded-full bg-line-strong" : "size-2 animate-pulse rounded-full bg-info"} />
      {paused ? "Avto-yangilash to'xtatilgan (drawer ochiq)" : `Har ${Math.round(intervalMs / 1000)} s yangilanadi${at ? ` · ${at}` : ""}`}
    </span>
  );
}
