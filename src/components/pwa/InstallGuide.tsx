"use client";

import { useEffect, useState } from "react";
import { Alert, Button } from "@/components/ui";

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

/**
 * D-126 · "Telefonga o'rnatish": Android/Chrome — `beforeinstallprompt` bo'lsa "O'rnatish" tugmasi; iOS Safari — qo'lda
 * (Ulashish → "Uy ekraniga"); allaqachon o'rnatilgan (standalone) bo'lsa — xabar.
 */
export function InstallGuide() {
  const [evt, setEvt] = useState<BIPEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [sw, setSw] = useState<"unknown" | "on" | "off">("unknown");

  useEffect(() => {
    setInstalled(window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvt(e as BIPEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    if ("serviceWorker" in navigator) navigator.serviceWorker.getRegistration("/").then((r) => setSw(r ? "on" : "off"), () => setSw("off"));
    else setSw("off");
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      {installed ? <Alert tone="success" title="Ilova o'rnatilgan">Siz ilovani uy ekranidan ochgansiz.</Alert> : null}
      {evt && !installed ? (
        <div>
          <Button
            variant="primary"
            iconLeft="download"
            onClick={async () => {
              await evt.prompt();
              const r = await evt.userChoice;
              if (r.outcome === "accepted") setInstalled(true);
              setEvt(null);
            }}
          >
            Telefonga o&apos;rnatish
          </Button>
        </div>
      ) : null}
      <section className="rounded-lg border border-line p-4" aria-labelledby="inst-android">
        <h2 id="inst-android" className="m-0 text-base font-semibold text-fg">Android (Chrome)</h2>
        <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5 text-sm text-fg">
          <li>Ilovani Chrome&apos;da oching va tizimga kiring.</li>
          <li>Yuqoridagi &quot;Telefonga o&apos;rnatish&quot; tugmasini bosing yoki menyu (⋮) → &quot;Ilovani o&apos;rnatish&quot; / &quot;Bosh ekranga qo&apos;shish&quot;.</li>
          <li>Ilova uy ekranida alohida oynada ochiladi.</li>
        </ol>
      </section>
      <section className="rounded-lg border border-line p-4" aria-labelledby="inst-ios">
        <h2 id="inst-ios" className="m-0 text-base font-semibold text-fg">iPhone / iPad (Safari)</h2>
        <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5 text-sm text-fg">
          <li>Ilovani Safari&apos;da oching.</li>
          <li>&quot;Ulashish&quot; (kvadrat va yuqoriga strelka) → &quot;Uy ekraniga&quot; (Add to Home Screen) → &quot;Qo&apos;shish&quot;.</li>
        </ol>
      </section>
      <section className="rounded-lg border border-line p-4" aria-labelledby="inst-offline">
        <h2 id="inst-offline" className="m-0 text-base font-semibold text-fg">Internetsiz ishlash</h2>
        <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-sm text-fg">
          <li>&quot;Tashrif qo&apos;shish&quot; formasini internet bor joyda oching — keyin internet bo&apos;lmasa ham GPS va jonli kamera bilan to&apos;ldirib, qurilmaga saqlaysiz.</li>
          <li>Navbatdagi tashriflar internet qaytganda avtomatik yuboriladi (72 soat ichida). Holat — &quot;Tashriflarim&quot; sahifasida.</li>
          <li>Internetsiz yozilgan tashrif avtomatik qabul qilinmaydi — tekshiruvchi ko&apos;rib chiqadi.</li>
          <li>Shaxsiy ma&apos;lumotlar (sahifalar, API javoblari) qurilma keshida saqlanmaydi — faqat ilova fayllari.</li>
        </ul>
        <p className="mt-2 text-xs text-subtle" data-testid="sw-state">Service worker: {sw === "on" ? "faol" : sw === "off" ? "faol emas (HTTPS yoki localhost kerak)" : "tekshirilmoqda…"}</p>
      </section>
    </div>
  );
}
