"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Badge, Button, ButtonLink, formatNumber } from "@/components/ui";
import { nearestNeighborOrder, type RoutePoint } from "@/server/visits/route-calc";
import type { RoutePlanStop } from "@/server/visits/route";

/*
 * D-126 · "Bugungi marshrut" (klient): joriy GPS (bir martalik `getCurrentPosition`, faqat tartiblash uchun — hech qayerga
 * yuborilmaydi) → eng yaqin qo'shni tartibi; xarita — kalitsiz bepul Yandex vidjeti (raqamli belgilar, JS API limiti sarflanmaydi);
 * "Yandex'da marshrut" havolasi; har to'xtashdan "Tashrif boshlash" → `/visits/new?student=…&household=…`.
 */

const SRC_LABEL: Record<string, string> = {
  living: "yashash nuqtasi (GPS)",
  visit: "oldingi tashrif GPS'i",
  hemis: "HEMIS (taxminiy, ~1 km)",
};
const f6 = (x: number) => x.toFixed(6);

function zoomFor(points: RoutePoint[]): number {
  if (points.length < 2) return 16;
  const lat = points.map((p) => p.lat);
  const lng = points.map((p) => p.lng);
  const span = Math.max(Math.max(...lat) - Math.min(...lat), (Math.max(...lng) - Math.min(...lng)) * 0.75, 0.002);
  return Math.max(9, Math.min(16, Math.floor(Math.log2(360 / span)) - 1));
}

export function routeWidgetSrc(points: RoutePoint[], start: RoutePoint | null): string {
  const all = start ? [start, ...points] : points;
  const lat = all.reduce((a, p) => a + p.lat, 0) / all.length;
  const lng = all.reduce((a, p) => a + p.lng, 0) / all.length;
  const pts = points.slice(0, 99).map((p, i) => `${f6(p.lng)},${f6(p.lat)},pm2rdl${i + 1}`);
  if (start) pts.unshift(`${f6(start.lng)},${f6(start.lat)},pm2gnm`);
  return `https://yandex.uz/map-widget/v1/?ll=${f6(lng)},${f6(lat)}&z=${zoomFor(all)}&pt=${pts.join("~")}`;
}

/** Yandex Xaritalar marshrut havolasi (`rtext` — lat,lng; ko'pi bilan 10 nuqta). */
export function routeHref(points: RoutePoint[], start: RoutePoint | null): string {
  const seq = [...(start ? [start] : []), ...points].slice(0, 10).map((p) => `${f6(p.lat)},${f6(p.lng)}`);
  return `https://yandex.uz/maps/?rtext=${seq.join("~")}&rtt=auto`;
}

type Gps = {
  state: "idle" | "asking" | "ok" | "denied" | "error";
  point: RoutePoint | null;
  accuracy?: number;
};

export function RoutePlanner({ stops, noGeo, householdMax }: { stops: RoutePlanStop[]; noGeo: RoutePlanStop[]; householdMax: number }) {
  const [gps, setGps] = useState<Gps>({ state: "idle", point: null });

  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setGps({ state: "error", point: null });
      return;
    }
    setGps((g) => ({ ...g, state: "asking" }));
    navigator.geolocation.getCurrentPosition(
      (p) =>
        setGps({
          state: "ok",
          point: { lat: p.coords.latitude, lng: p.coords.longitude },
          accuracy: p.coords.accuracy,
        }),
      (e) => setGps({ state: e.code === 1 ? "denied" : "error", point: null }),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  }, []);

  useEffect(() => {
    if (stops.length) locate();
  }, [locate, stops.length]);

  const ordered = useMemo(() => nearestNeighborOrder(stops, gps.point), [stops, gps.point]);
  const pts = ordered.map((o) => o.stop.point!);

  const startHref = (s: RoutePlanStop) => {
    const [first, ...rest] = s.students;
    const q = new URLSearchParams({ student: first.id });
    if (rest.length)
      q.set(
        "household",
        rest
          .slice(0, householdMax)
          .map((x) => x.id)
          .join(","),
      );
    return `/visits/new?${q}`;
  };

  const card = (s: RoutePlanStop, n: number | null, legM: number | null) => (
    <li key={s.key} className="rounded-lg border border-line bg-surface p-3" data-testid="route-stop">
      <div className="flex flex-wrap items-center gap-2">
        {n !== null ? (
          <span className="te-num inline-flex size-6 items-center justify-center rounded-full bg-danger text-xs font-bold text-white" aria-label={`${n}-to'xtash`}>
            {n}
          </span>
        ) : null}
        <span className="text-sm font-semibold text-fg">{s.students.length > 1 ? `Xonadon: ${s.students.length} talaba` : s.students[0].fullName}</span>
        {s.students.length > 1 ? (
          <Badge tone="info" size="sm">
            Bitta xonadon tashrifi taklifi
          </Badge>
        ) : null}
        {legM !== null ? <span className="te-num text-xs text-muted">{legM >= 1000 ? `${formatNumber(legM / 1000, { maximumFractionDigits: 1 })} km` : `${legM} m`}</span> : null}
        {s.approx ? (
          <Badge tone="warning" size="sm">
            taxminiy joy
          </Badge>
        ) : null}
        <span className="ml-auto">
          <ButtonLink href={startHref(s)} size="sm" variant="primary" iconLeft="plus">
            Tashrif boshlash
          </ButtonLink>
        </span>
      </div>
      <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0 text-sm">
        {s.students.map((st) => (
          <li key={st.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="min-w-0 truncate text-fg" title={st.fullName}>{st.fullName}</span>
            {st.groupName ? <span className="text-xs text-muted">{st.groupName}</span> : null}
            <span className="te-num text-xs text-muted" title="Chorakda qabul qilingan / norma">
              {st.norm > 0 ? `bajarildi ${st.counted}/${st.norm}` : "chorakda tashrif yo'q"}
              {st.pending ? ` · kutilmoqda ${st.pending}` : ""}
            </span>
            {st.categoryName ? <span className="text-xs text-subtle">{st.categoryName}</span> : null}
            {st.geoSource ? <span className="text-xs text-subtle">· {SRC_LABEL[st.geoSource]}</span> : null}
          </li>
        ))}
      </ul>
    </li>
  );

  return (
    <div className="flex flex-col gap-5">
      {stops.length ? (
        <section className="flex flex-col gap-3" aria-labelledby="route-map-h">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="route-map-h" className="m-0 text-base font-semibold text-fg">
              Xaritada ({stops.length} ta joy)
            </h2>
            <span className="text-xs text-muted" data-testid="route-gps">
              {gps.state === "ok"
                ? `Tartib joriy joylashuvdan (±${Math.round(gps.accuracy ?? 0)} m), eng yaqinidan`
                : gps.state === "asking"
                  ? "Joylashuv aniqlanmoqda…"
                  : gps.state === "denied"
                    ? "Joylashuvga ruxsat berilmagan — tartib birinchi nuqtadan"
                    : "Joylashuv yo'q — tartib birinchi nuqtadan"}
            </span>
            <span className="ml-auto flex flex-wrap gap-2">
              <Button size="sm" variant="soft" iconLeft="refresh" onClick={locate} loading={gps.state === "asking"}>
                Joylashuvni yangilash
              </Button>
              <a className="inline-flex items-center text-sm font-medium text-link hover:underline" href={routeHref(pts, gps.point)} target="_blank" rel="noopener noreferrer">
                Yandex&apos;da marshrut
              </a>
            </span>
          </div>
          <iframe
            title="Bugungi marshrut xaritasi"
            src={routeWidgetSrc(pts, gps.point)}
            className="h-80 w-full rounded-lg border border-line sm:h-96"
            sandbox="allow-scripts allow-same-origin"
            loading="lazy"
            referrerPolicy="no-referrer"
            data-testid="route-widget"
          />
          <ol className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Marshrut tartibi">
            {ordered.map((o, i) => card(o.stop, i + 1, o.legM))}
          </ol>
        </section>
      ) : null}
      <section className="flex flex-col gap-3" aria-labelledby="route-nogeo-h">
        <h2 id="route-nogeo-h" className="m-0 text-base font-semibold text-fg">
          Koordinatasiz ({noGeo.reduce((a, s) => a + s.students.length, 0)} talaba)
        </h2>
        {noGeo.length ? (
          <>
            <p className="m-0 text-xs text-muted">
              Manzil nuqtasi yo&apos;q — xaritada ko&apos;rsatilmaydi. Bir xil manzildagilar bitta xonadon sifatida guruhlangan. Birinchi tashrifda GPS nuqtasi yashash joyi sifatida saqlanadi.
            </p>
            <ul className="m-0 flex list-none flex-col gap-2 p-0" data-testid="route-nogeo">
              {noGeo.map((s) => card(s, null, null))}
            </ul>
          </>
        ) : (
          <Alert tone="info">Barcha talabalarning joyi ma&apos;lum.</Alert>
        )}
      </section>
    </div>
  );
}
