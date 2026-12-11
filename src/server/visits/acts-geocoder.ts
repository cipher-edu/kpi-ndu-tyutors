/**
 * D-127 · Tashrif nuqtasining manzili (teskari geokodlash) — FAQAT Yandex Geocoder HTTP API va FAQAT admin integratsiya kalitini
 * saqlagan bo'lsa (`integration_secrets['yandex.geocoder']`, shifrlangan). Kalit yo'q → tashqariga hech narsa yuborilmaydi.
 * Boshqa geokoder (Nominatim va h.k.) ishlatilmaydi.
 *
 *  - Natija tashrifga BIR MARTA keshlanadi (`visits.geo_address_enc` + `geo_address_at`; manzil topilmasa ham `at` yoziladi —
 *    qayta so'ralmaydi). Tarmoq/HTTP/timeout xatosi — jim (null), jarayon ichida 15 daq qayta urinilmaydi.
 *  - Server-side `fetch`, timeout 5 s, redirect yo'q, kalit loglarga/xatoga chiqmaydi.
 *  - Bu modul sof (fetch va saqlash in'ektsiya qilinadi) — unit testlar mock fetch bilan; real Yandex'ga so'rov yuborilmaydi.
 */

export const GEOCODER_TIMEOUT_MS = 5_000;
export const GEOCODER_RETRY_MS = 15 * 60_000;
export const GEOCODER_ENDPOINT = "https://geocode-maps.yandex.ru/1.x/";

export type PointAddressStatus = "ok" | "not_found" | "no_key" | "failed";
export type PointAddress = { status: PointAddressStatus; text: string | null };

export const POINT_ADDRESS_NOTE: Record<Exclude<PointAddressStatus, "ok">, string> = {
  no_key: "Manzil avtomatik aniqlanmadi — Geocoder kaliti sozlanmagan",
  not_found: "Manzil avtomatik aniqlanmadi — geokoder bu nuqta uchun manzil topmadi",
  failed: "Manzil avtomatik aniqlanmadi — geokoder javob bermadi (keyinroq qayta uriniladi)",
};

export function geocodeUrl(key: string, lat: number, lng: number): string {
  const u = new URL(GEOCODER_ENDPOINT);
  u.searchParams.set("apikey", key);
  u.searchParams.set("geocode", `${lng.toFixed(6)},${lat.toFixed(6)}`);
  u.searchParams.set("sco", "longlat");
  u.searchParams.set("format", "json");
  u.searchParams.set("results", "1");
  u.searchParams.set("lang", "uz_UZ");
  return u.toString();
}

/** Yandex Geocoder JSON → birinchi topilgan obyektning to'liq manzil matni (yo'q → null). */
export function parseGeocodeResponse(json: unknown): string | null {
  const members = (
    json as {
      response?: { GeoObjectCollection?: { featureMember?: unknown[] } };
    }
  )?.response?.GeoObjectCollection?.featureMember;
  if (!Array.isArray(members) || !members.length) return null;
  const meta = (
    members[0] as {
      GeoObject?: {
        metaDataProperty?: {
          GeocoderMetaData?: {
            text?: unknown;
            Address?: { formatted?: unknown };
          };
        };
      };
    }
  )?.GeoObject?.metaDataProperty?.GeocoderMetaData;
  const t = typeof meta?.Address?.formatted === "string" ? meta.Address.formatted : typeof meta?.text === "string" ? meta.text : null;
  const s = t?.replace(/\s+/g, " ").trim().slice(0, 500);
  return s || null;
}

export type FetchLike = (
  url: string,
  init: {
    signal: AbortSignal;
    redirect: "error";
    cache: "no-store";
    headers: Record<string, string>;
  },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** Bitta so'rov: `{ ok: true, text }` (text null — topilmadi) yoki `{ ok: false }` (tarmoq/HTTP/timeout/JSON xatosi). Hech qachon throw qilmaydi. */
export async function reverseGeocode(key: string, lat: number, lng: number, fetchImpl: FetchLike, timeoutMs = GEOCODER_TIMEOUT_MS): Promise<{ ok: true; text: string | null } | { ok: false }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(geocodeUrl(key, lat, lng), {
      signal: ctl.signal,
      redirect: "error",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return { ok: false };
    return { ok: true, text: parseGeocodeResponse(await res.json()) };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

export type PlaceAddressDeps = {
  /** Keshlangan natija: `at` bor → avval so'ralgan (text null — topilmagan). */
  cached: { text: string | null; at: Date | null };
  /** Integratsiya kaliti (yo'q → null; tashqi so'rov yo'q). */
  loadKey: () => Promise<string | null>;
  fetchImpl: FetchLike;
  /** Natijani tashrifga yozish (bir marta). */
  save: (text: string | null) => Promise<void>;
  /** Jarayon ichidagi oxirgi muvaffaqiyatsiz urinish vaqti (kalit — tashrif subyekti). */
  failures: Map<string, number>;
  failKey: string;
  now?: () => number;
  timeoutMs?: number;
};

/** Kesh → kalit → so'rov → saqlash. Xatoda jim. */
export async function resolvePlaceAddress(lat: number, lng: number, d: PlaceAddressDeps): Promise<PointAddress> {
  if (d.cached.at) return d.cached.text ? { status: "ok", text: d.cached.text } : { status: "not_found", text: null };
  const key = await d.loadKey().catch(() => null);
  if (!key) return { status: "no_key", text: null };
  const now = (d.now ?? Date.now)();
  const last = d.failures.get(d.failKey);
  if (last != null && now - last < GEOCODER_RETRY_MS) return { status: "failed", text: null };
  const r = await reverseGeocode(key, lat, lng, d.fetchImpl, d.timeoutMs);
  if (!r.ok) {
    d.failures.set(d.failKey, now);
    return { status: "failed", text: null };
  }
  d.failures.delete(d.failKey);
  await d.save(r.text).catch(() => undefined);
  return r.text ? { status: "ok", text: r.text } : { status: "not_found", text: null };
}
