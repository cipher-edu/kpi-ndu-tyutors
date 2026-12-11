"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, formatNumber } from "@/components/ui";
import { YandexMap } from "./YandexMap";

/*
 * D-118: tashrif joylashuvi — FAQAT qurilmaning joriy GPS fix'i. `watchPosition({enableHighAccuracy, maximumAge:0})`,
 * eng aniq fix tanlanadi; koordinata qo'lda kiritilmaydi va xaritada surilmaydi (yashirin maydonlar faqat shu hook'dan).
 * Saqlash: aniqlik ≤ 100 m va fix ≤ 170 s eski (server chegarasi 180 s). Soxta GPS'ni brauzer to'liq aniqlay olmaydi —
 * server statistik "shubhali" belgilarini qo'yadi.
 */

export const GEO_MAX_ACCURACY_M = 100;
/** Klient chegarasi server (3 daq) dan biroz qisqa — tarmoq kechikishi uchun. */
export const GEO_CLIENT_MAX_AGE_MS = 170_000;
const WATCH_MS = 60_000;
const GOOD_ENOUGH_M = 10;

export type GpsFix = { lat: number; lng: number; accuracy: number; timestamp: number };
export type GpsState = { status: "idle" | "watching" | "done" | "error"; fix: GpsFix | null; message?: string };

export function useGpsFix() {
  const [st, setSt] = useState<GpsState>({ status: "idle", fix: null });
  const watchId = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = useCallback((status: GpsState["status"] = "done") => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    if (timer.current) clearTimeout(timer.current);
    watchId.current = null;
    timer.current = null;
    setSt((s) => ({ ...s, status: s.status === "watching" ? status : s.status }));
  }, []);

  const start = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setSt({ status: "error", fix: null, message: "Brauzer joylashuvni aniqlay olmaydi. Telefon brauzerida (Chrome/Safari) oching." });
      return;
    }
    stop();
    setSt((s) => ({ status: "watching", fix: s.fix && Date.now() - s.fix.timestamp < 30_000 ? s.fix : null }));
    watchId.current = navigator.geolocation.watchPosition(
      (p) => {
        const c: GpsFix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, timestamp: p.timestamp };
        setSt((s) => {
          const best = s.fix;
          // Aniqroq yoki eskirib qolgan (> 60 s) fix almashtiriladi.
          const take = !best || c.accuracy <= best.accuracy || c.timestamp - best.timestamp > 60_000;
          return { ...s, fix: take ? c : best, message: undefined };
        });
        if (c.accuracy <= GOOD_ENOUGH_M) stop();
      },
      (e) => {
        if (e.code === e.PERMISSION_DENIED) {
          stop("error");
          setSt((s) => ({ ...s, status: "error", message: "Joylashuvga ruxsat berilmadi. Brauzer/telefon sozlamasida ushbu sayt uchun joylashuvga ruxsat bering va GPS ni yoqing." }));
        } else {
          setSt((s) => (s.fix ? s : { ...s, message: "GPS signali hali yo'q. Ochiq joyga chiqing / GPS ni yoqing." }));
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 },
    );
    timer.current = setTimeout(() => stop(), WATCH_MS);
  }, [stop]);

  useEffect(() => () => stop(), [stop]);
  return { state: st, start, stop };
}

/** Saqlashdan oldingi tekshiruv: null — yaroqli; aks holda xato matni. */
export function gpsProblem(fix: GpsFix | null, now = Date.now()): string | null {
  if (!fix) return "Joylashuv aniqlanmagan. \"Joylashuvni aniqlash\" tugmasini bosing.";
  if (!Number.isFinite(fix.accuracy) || fix.accuracy > GEO_MAX_ACCURACY_M) return `Aniqlik ±${formatNumber(Math.round(fix.accuracy))} m (> ${GEO_MAX_ACCURACY_M} m). Ochiq joyga chiqing / GPS ni yoqing.`;
  if (now - fix.timestamp > GEO_CLIENT_MAX_AGE_MS) return "Joylashuv eskirgan (3 daqiqadan ko'p). Qayta aniqlang.";
  return null;
}

export function VisitGeoField({
  gps,
  online,
  mapsKey,
  nonce,
  error,
  disabled,
}: {
  gps: ReturnType<typeof useGpsFix>;
  online: boolean;
  mapsKey: string | null;
  nonce?: string;
  error?: string;
  disabled: boolean;
}) {
  const { state, start } = gps;
  const fix = state.fix;
  const [, tick] = useState(0);
  // Eskirish holatini yangilab turish (har 10 s).
  useEffect(() => {
    if (!fix) return;
    const t = setInterval(() => tick((x) => x + 1), 10_000);
    return () => clearInterval(t);
  }, [fix]);
  const problem = online ? null : gpsProblem(fix);
  const ageS = fix ? Math.max(0, Math.round((Date.now() - fix.timestamp) / 1000)) : null;

  return (
    <fieldset className="m-0 flex flex-col gap-3 rounded-lg border border-line p-3" aria-describedby={error ? "visit-geo-err" : undefined} data-testid="visit-geo">
      <legend className="px-1 text-sm font-medium text-fg">
        Joylashuv {online ? <span className="text-xs font-normal text-subtle">(onlayn tashrifda talab qilinmaydi)</span> : <span className="text-xs font-normal text-danger-fg">(majburiy)</span>}
      </legend>
      {online ? (
        <p className="m-0 text-sm text-muted">Onlayn tashrif uchun joylashuv yuborilmaydi.</p>
      ) : (
        <>
          {fix ? (
            <>
              <input type="hidden" name="geoLat" value={String(fix.lat)} />
              <input type="hidden" name="geoLng" value={String(fix.lng)} />
              <input type="hidden" name="geoAccuracyM" value={String(fix.accuracy)} />
              <input type="hidden" name="geoTakenAt" value={new Date(fix.timestamp).toISOString()} />
            </>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" size="sm" variant={fix ? "secondary" : "primary"} iconLeft="mapPin" onClick={start} loading={state.status === "watching" && !fix} disabled={disabled}>
              {fix ? "Qayta aniqlash" : "Joylashuvni aniqlash"}
            </Button>
            {fix ? (
              <span className="te-num text-sm text-fg" aria-live="polite" data-testid="geo-accuracy">
                {`Aniqlik ±${formatNumber(Math.round(fix.accuracy))} m`}
                <span className="text-muted">{` · ${ageS} s oldin${state.status === "watching" ? " · aniqlanmoqda…" : ""}`}</span>
              </span>
            ) : state.status === "watching" ? (
              <span className="text-sm text-muted" aria-live="polite">GPS signali kutilmoqda…</span>
            ) : (
              <span className="text-xs text-subtle">Tashrif joyida turib aniqlang — joylashuv faqat qurilma GPS&apos;idan olinadi, qo&apos;lda kiritilmaydi.</span>
            )}
          </div>
          {fix ? (
            <YandexMap apiKey={mapsKey} nonce={nonce} keyNote label="Joriy joylashuv xaritada" points={[{ lat: fix.lat, lng: fix.lng, accuracyM: fix.accuracy, label: "Siz shu yerdasiz", tone: "visit" }]} />
          ) : null}
          {state.message ? (
            <p className="m-0 text-xs text-warning-fg" role="status">
              {state.message}
            </p>
          ) : null}
          {fix && problem ? (
            <p className="m-0 text-xs text-danger-fg" role="alert" data-testid="geo-problem">
              {problem}
            </p>
          ) : null}
          <p className="m-0 text-xs text-subtle">Belgi qotirilgan: xaritani surish yoki bosish joylashuvni o&apos;zgartirmaydi. Soxta GPS ilovalarini brauzer to&apos;liq aniqlay olmaydi — shubhali holatlar tekshiruvda belgilanadi.</p>
        </>
      )}
      {error ? (
        <p id="visit-geo-err" className="m-0 text-xs text-danger-fg" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
