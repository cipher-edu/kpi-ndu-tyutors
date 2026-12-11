"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui";
import { createVisitAction } from "@/app/(app)/visits/new/actions";
import { listQueue, QUEUE_EVENT, syncQueue } from "@/components/visits/offline/queue.client";

/**
 * D-126 · Ilova qobig'ida (har sahifada) ishlaydi:
 *  - service worker'ni ro'yxatdan o'tkazadi (`/sw.js`, faqat statik/app-shell keshi; xavfsiz kontekstda);
 *  - internetsiz tashrif navbatini avtomatik yuboradi: sahifa ochilganda, `online` hodisasida, navbatga yangi yozuv
 *    qo'shilganda va har 60 s (navbat bo'sh bo'lmasa). Faqat joriy foydalanuvchining yozuvlari.
 */
export function PwaClient({ userId }: { userId: string }) {
  const toast = useToast();
  const router = useRouter();
  const ui = useRef({ toast, router });
  useEffect(() => {
    ui.current = { toast, router };
  });

  useEffect(() => {
    if ("serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      if (!alive || !navigator.onLine) return;
      const q = await listQueue(userId);
      if (!q.some((x) => x.status !== "error")) return;
      const r = await syncQueue(userId, createVisitAction);
      if (!alive) return;
      if (r.sent) {
        ui.current.toast.success(`Internetsiz yozilgan ${r.sent} ta tashrif yuborildi (tasdiqlash kutilmoqda)`);
        ui.current.router.refresh();
      }
      if (r.failed) ui.current.toast.error(`${r.failed} ta tashrif yuborilmadi — sababini "Tashriflarim" sahifasida ko'ring`);
    };
    const t0 = window.setTimeout(run, 1500);
    const iv = window.setInterval(run, 60_000);
    const onOnline = () => void run();
    window.addEventListener("online", onOnline);
    window.addEventListener(QUEUE_EVENT, onOnline);
    return () => {
      alive = false;
      window.clearTimeout(t0);
      window.clearInterval(iv);
      window.removeEventListener("online", onOnline);
      window.removeEventListener(QUEUE_EVENT, onOnline);
    };
  }, [userId]);

  return null;
}
