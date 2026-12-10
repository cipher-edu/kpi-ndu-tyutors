"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** `RunSyncButton` muvaffaqiyatli POST'dan keyin yuboradi — server hali `running` ni ko'rsatmagan bo'lsa ham polling boshlansin. */
export const SYNC_STARTED_EVENT = "te:sync-started";
/** Polling oralig'i (3–5 s, F3 vazifasi; sahifa faqat lokal DB o'qiydi — HEMIS'ga so'rov yo'q). */
export const SYNC_POLL_MS = 4_000;
/** "Boshlandi" signalidan keyin server `running` ni ko'rsatmasa ham shuncha vaqt kuzatiladi. */
const KICK_WINDOW_MS = 20_000;

/**
 * Sinxron ketayotganda Server Component'ni har 4 s yangilaydi (`router.refresh()` → `GET` servis, HEMIS emas).
 * Run tugagach (server `active=false`) to'xtaydi. Sahifa yashirin bo'lsa so'rov yubormaydi.
 */
export function SyncAutoRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  const [kickUntil, setKickUntil] = useState(0);
  const [tick, setTick] = useState(() => Date.now());

  useEffect(() => {
    const on = () => setKickUntil(Date.now() + KICK_WINDOW_MS);
    window.addEventListener(SYNC_STARTED_EVENT, on);
    return () => window.removeEventListener(SYNC_STARTED_EVENT, on);
  }, []);

  const polling = active || kickUntil > tick;

  useEffect(() => {
    if (!polling) return;
    const id = window.setInterval(() => {
      setTick(Date.now());
      if (document.visibilityState === "visible") router.refresh();
    }, SYNC_POLL_MS);
    return () => window.clearInterval(id);
  }, [polling, router]);

  if (!polling) return null;
  return (
    <p role="status" aria-live="polite" className="m-0 inline-flex items-center gap-2 text-xs text-muted">
      <span aria-hidden className="size-2 animate-pulse rounded-full bg-info" />
      Jonli kuzatuv: har {SYNC_POLL_MS / 1000} soniyada yangilanadi
    </p>
  );
}
