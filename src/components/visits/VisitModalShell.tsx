"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Badge, Modal } from "@/components/ui";
import { YandexMap } from "./YandexMap";
import type { MapPoint } from "./mapWidget";

/*
 * D-124: tashrif modali — URL holati `?visit=<id>` (UX §1.4). Ro'yxatdan ochilganda `push` (brauzer "orqaga" — yopadi),
 * yopish tugmasi/Esc — `back()` (agar shu yerdan ochilgan bo'lsa) aks holda `replace(closeHref)`. "Keyingi" — `replace`
 * (tarix chuqurligi o'zgarmaydi). 390 px da to'liq ekran sheet.
 */

let openedHere = false;

/** Ro'yxat qatorlari uchun: `?visit=<id>` havolasi va ochish (push). */
export function useVisitModal() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  // D-127: modal tab parametri — `/visits` ro'yxatida `mview` (`view` u yerda ro'yxat ko'rinishi), boshqa sahifalarda `view`.
  const tabParam = pathname.startsWith("/visits") ? "mview" : "view";
  const hrefFor = useCallback(
    (id: string, tab?: "act") => {
      const u = new URLSearchParams(sp.toString());
      u.set("visit", id);
      if (tab) u.set(tabParam, tab);
      else if (u.get(tabParam) === "act") u.delete(tabParam);
      return `${pathname}?${u.toString()}`;
    },
    [pathname, sp, tabParam],
  );
  const open = useCallback(
    (id: string) => {
      openedHere = true;
      router.push(hrefFor(id), { scroll: false });
    },
    [router, hrefFor],
  );
  const mark = useCallback(() => {
    openedHere = true;
  }, []);
  return { open, hrefFor, mark };
}

export function VisitModalShell({ title, description, closeHref, footer, children }: { title: string; description?: string; closeHref: string; footer?: React.ReactNode; children: React.ReactNode }) {
  const router = useRouter();
  const close = useCallback(() => {
    if (openedHere && window.history.length > 1) {
      openedHere = false;
      router.back();
    } else router.replace(closeHref, { scroll: false });
  }, [router, closeHref]);
  return (
    <Modal
      open
      onClose={close}
      size="xl"
      title={title}
      description={description}
      footer={footer}
      className="max-sm:m-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:w-full max-sm:max-w-none max-sm:rounded-none max-sm:border-0 [&>div]:max-sm:h-full"
    >
      <div data-testid="visit-modal">{children}</div>
    </Modal>
  );
}

/** "Keyingi ko'rib chiqilmagan →" — `replace` (modal yopilganda ro'yxatga qaytadi). */
export function NextVisitLink({ href, left }: { href: string; left: number }) {
  return (
    <Link href={href} replace scroll={false} className="inline-flex h-8 items-center rounded-control border border-line px-3 text-sm font-medium text-fg hover:bg-surface-2" data-testid="visit-next">
      {`Keyingi ko'rib chiqilmagan (${left}) →`}
    </Link>
  );
}

/** Kalitsiz Yandex vidjeti (frame-src barcha sahifalarda ruxsat — headers.ts). */
export function VisitMapBox({ points, height = 260 }: { points: MapPoint[]; height?: number }) {
  return <YandexMap apiKey={null} points={points} height={height} label="Tashrif nuqtasi xaritada" />;
}

export type GalleryPhoto = { id: string; name: string; caption: string | null; warn: string[] };

/** Jonli kamera suratlari: eskiz → bosilganda kattalashadi. Har yuklash API'da audit (`visit.photo.view`). */
export function PhotoGallery({ visitId, photos }: { visitId: string; photos: GalleryPhoto[] }) {
  const [sel, setSel] = useState<GalleryPhoto | null>(null);
  const src = (p: GalleryPhoto) => `/api/v1/visits/${visitId}/files/${p.id}?inline=1`;
  return (
    <>
      <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0 sm:grid-cols-5" data-testid="visit-photos">
        {photos.map((p) => (
          <li key={p.id} className="flex flex-col gap-1">
            <button type="button" onClick={() => setSel(p)} className="aspect-square overflow-hidden rounded-lg border border-line bg-sunken focus-visible:outline-2 focus-visible:outline-primary" aria-label={`Kattalashtirish: ${p.name}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- himoyalangan API (audit), next/image optimizatori emas */}
              <img src={src(p)} alt={p.name} loading="lazy" className="h-full w-full object-cover" />
            </button>
            {p.caption ? <span className="truncate text-2xs text-muted">{p.caption}</span> : null}
            {p.warn.map((w) => (
              <Badge key={w} tone="warning" size="sm" icon="alert">
                {w}
              </Badge>
            ))}
          </li>
        ))}
      </ul>
      <Modal open={!!sel} onClose={() => setSel(null)} size="xl" title={sel?.name ?? ""} description={sel?.caption ?? undefined}>
        {sel ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src(sel)} alt={sel.name} className="mx-auto max-h-[70dvh] w-auto max-w-full rounded-lg" data-testid="visit-photo-large" />
        ) : null}
      </Modal>
    </>
  );
}
