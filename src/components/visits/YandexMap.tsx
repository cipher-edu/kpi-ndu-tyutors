"use client";

import { useEffect, useRef, useState } from "react";
import { formatNumber } from "@/components/ui";

/*
 * D-118: Yandex Maps JS API 2.1 (CSP rejimi, `csp=true`, qat'iy versiya). Faqat KO'RSATISH: belgilar qotirilgan
 * (`draggable:false`), xaritani bosish koordinatani o'zgartirmaydi — koordinata faqat GPS'dan (forma) yoki DB'dan (tafsilot).
 * JS API (kalit bilan) FAQAT tashrif kiritish formasida (bepul tarif: 100 so'rov/sutka); tafsilot va boshqa joylarda doim vidjet.
 * Kalit sozlanmagan yoki JS API xato/8 s timeout → bepul kalitsiz Yandex xarita vidjeti (iframe `yandex.uz/map-widget`, sandbox) + "Yandex Xaritada ochish"
 * havolasi + koordinata matni; boshqa provayderga o'tilmaydi. Vidjet ichida marker surilmaydi — koordinata faqat GPS/DB'dan.
 * CSP: Yandex domenlari faqat `/visits/*` hujjatlariga qo'shiladi (`buildCsp({maps})`). Ilova ichida boshqa sahifadan
 * kelinganda (client navigatsiya) hujjat CSP'si eski — bir marta to'liq qayta yuklanadi.
 */

import { openInYandexHref, widgetSrc, type MapPoint } from "./mapWidget";

export type { MapPoint };

/* Yandex API'ning ishlatiladigan minimal qismi. */
type YGeoObject = { geometry?: unknown };
type YCollection = { add: (o: YGeoObject) => void; removeAll: () => void; getBounds: () => number[][] | null };
type YMap = {
  geoObjects: YCollection;
  setCenter: (c: number[], z?: number) => void;
  setBounds: (b: number[][], o?: Record<string, unknown>) => void;
  behaviors: { disable: (b: string[] | string) => void };
  destroy: () => void;
};
type YMaps = {
  ready: (ok: () => void, err?: (e: unknown) => void) => void;
  Map: new (el: HTMLElement, state: Record<string, unknown>, opts?: Record<string, unknown>) => YMap;
  Placemark: new (c: number[], props: Record<string, unknown>, opts: Record<string, unknown>) => YGeoObject;
  Circle: new (g: [number[], number], props: Record<string, unknown>, opts: Record<string, unknown>) => YGeoObject;
  Polyline: new (c: number[][], props: Record<string, unknown>, opts: Record<string, unknown>) => YGeoObject;
};

const VERSION = "2.1.79";
/** JS API yuklanishi uchun chegara: oshsa (limit/tarmoq) — bepul vidjetga o'tiladi. */
const LOAD_TIMEOUT_MS = 8_000;
let loading: Promise<YMaps> | null = null;

function loadYmaps(apiKey: string, nonce: string | undefined): Promise<YMaps> {
  const w = window as unknown as { ymaps?: YMaps };
  if (w.ymaps) return Promise.resolve(w.ymaps);
  if (loading) return loading;
  loading = new Promise<YMaps>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = `https://api-maps.yandex.ru/${VERSION}/?apikey=${encodeURIComponent(apiKey)}&lang=uz_UZ&csp=true`;
    s.async = true;
    if (nonce) s.nonce = nonce;
    s.onload = () => {
      const y = (window as unknown as { ymaps?: YMaps }).ymaps;
      if (!y) return reject(new Error("ymaps yo'q"));
      y.ready(() => resolve(y), (e) => reject(e instanceof Error ? e : new Error("ymaps.ready")));
    };
    s.onerror = () => reject(new Error("script"));
    setTimeout(() => reject(new Error("timeout")), LOAD_TIMEOUT_MS);
    document.head.appendChild(s);
  }).catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

/** Hujjat (to'liq yuklangan sahifa) `/visits/*` dan ochilganmi — aks holda CSP'da Yandex domenlari yo'q. */
function documentHasMapsCsp(): boolean {
  const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (!nav) return true;
  try {
    const p = new URL(nav.name).pathname;
    return p === "/visits" || p.startsWith("/visits/");
  } catch {
    return true;
  }
}

/**
 * Hujjat CSP'sida Yandex domenlari yo'q bo'lsa (ilova ichidan client navigatsiya) — bir marta to'liq qayta yuklash.
 * `false` — qayta yuklanmoqda. Forma buni sahifa ochilishida chaqiradi (kiritilgan ma'lumot yo'qolmasin).
 */
export function ensureMapsDocument(): boolean {
  if (documentHasMapsCsp()) return true;
  const flag = `te-maps-reload:${location.pathname}`;
  if (sessionStorage.getItem(flag)) return true;
  sessionStorage.setItem(flag, "1");
  location.reload();
  return false;
}

export function coordText(p: { lat: number; lng: number; accuracyM?: number | null }): string {
  return `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}${p.accuracyM != null ? ` · aniqlik ±${formatNumber(Math.round(p.accuracyM))} m` : ""}`;
}

/**
 * `apiKey` berilsa — JS API (faqat tashrif kiritish formasida: bepul tarif 100 so'rov/sutka); `null` — doim bepul vidjet
 * (tafsilot/ro'yxatlar). JS API xato/8 s timeout → avtomatik vidjet. `keyNote` — "kalit sozlanmagan" izohi (forma uchun).
 */
export function YandexMap({ apiKey, nonce, points, height = 260, label, keyNote = false }: { apiKey: string | null; nonce?: string; points: MapPoint[]; height?: number; label: string; keyNote?: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<YMap | null>(null);
  const ym = useRef<YMaps | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const key = JSON.stringify(points.map((p) => [p.lat, p.lng, p.accuracyM ?? null, p.tone]));

  useEffect(() => {
    if (!apiKey) return;
    if (!ensureMapsDocument()) return;
    let alive = true;
    loadYmaps(apiKey, nonce)
      .then((y) => {
        if (!alive || !el.current) return;
        ym.current = y;
        const first = points[0];
        map.current = new y.Map(el.current, { center: first ? [first.lat, first.lng] : [41.31, 69.28], zoom: 17, controls: ["zoomControl"] }, { suppressMapOpenBlock: true });
        map.current.behaviors.disable(["scrollZoom", "dblClickZoom"]);
        setStatus("ready");
      })
      .catch(() => alive && setStatus("error"));
    return () => {
      alive = false;
      map.current?.destroy();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey, nonce]);

  useEffect(() => {
    const m = map.current;
    const y = ym.current;
    if (status !== "ready" || !m || !y) return;
    m.geoObjects.removeAll();
    for (const p of points) {
      const c = [p.lat, p.lng];
      if (p.accuracyM != null && p.accuracyM > 0) {
        m.geoObjects.add(new y.Circle([c, p.accuracyM], {}, { fillColor: "#2563eb22", strokeColor: "#2563eb", strokeOpacity: 0.6, strokeWidth: 1, interactivityModel: "default#transparent" }));
      }
      m.geoObjects.add(new y.Placemark(c, { hintContent: p.label, iconCaption: p.label }, { preset: p.tone === "visit" ? "islands#redDotIconWithCaption" : "islands#blueDotIconWithCaption", draggable: false }));
    }
    if (points.length >= 2) {
      m.geoObjects.add(new y.Polyline(points.map((p) => [p.lat, p.lng]), {}, { strokeColor: "#64748b", strokeWidth: 2, strokeStyle: "dash", interactivityModel: "default#transparent" }));
      const b = m.geoObjects.getBounds();
      if (b) m.setBounds(b, { checkZoomRange: true, zoomMargin: 40 });
    } else if (points[0]) {
      m.setCenter([points[0].lat, points[0].lng], 17);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, key]);

  const text = (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-xs text-muted" data-testid="map-coords">
      {points.map((p) => (
        <li key={`${p.tone}-${p.lat}-${p.lng}`} className="te-num">
          {`${p.label}: ${coordText(p)}`}
        </li>
      ))}
    </ul>
  );

  if (!apiKey || status === "error") {
    const v = points[0];
    return (
      <div className="flex flex-col gap-2" data-testid={apiKey ? "map-fallback" : "map-widget"}>
        {v ? (
          <>
            <iframe
              key={widgetSrc(points)}
              src={widgetSrc(points)}
              title={label}
              className="w-full rounded-lg border border-line bg-sunken"
              style={{ height }}
              sandbox="allow-scripts allow-same-origin"
              loading="lazy"
              referrerPolicy="no-referrer"
              data-testid="yandex-widget"
            />
            <a className="self-start text-sm font-medium text-link hover:underline" href={openInYandexHref(v)} target="_blank" rel="noopener noreferrer">
              Yandex Xaritada ochish
            </a>
          </>
        ) : null}
        {apiKey ? (
          <p className="m-0 text-xs text-subtle">Yandex JS API yuklanmadi (sutkalik limit yoki tarmoq) — bepul xarita vidjeti ko&apos;rsatilmoqda.</p>
        ) : keyNote ? (
          <p className="m-0 text-xs text-subtle" data-testid="map-no-key">Yandex xarita kaliti sozlanmagan (Sozlamalar → Integratsiyalar) — bepul xarita vidjeti ko&apos;rsatilmoqda.</p>
        ) : null}
        {text}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div ref={el} role="img" aria-label={label} className="w-full overflow-hidden rounded-lg border border-line bg-sunken" style={{ height }} data-testid="yandex-map" />
      {status === "loading" ? <p className="m-0 text-xs text-subtle">Xarita yuklanmoqda…</p> : null}
      {text}
    </div>
  );
}
