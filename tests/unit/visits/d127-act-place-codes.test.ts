/**
 * D-127: tashrif akti — manzil zanjiri, GMS formati, fakultet qisqa kodi (generatsiya/unikallik), geokoder (kesh, timeout, kalitsiz).
 * Geokoder testlari FAQAT mock fetch bilan — real Yandex'ga so'rov yuborilmaydi.
 */
import { describe, expect, it, vi } from "vitest";
import { assignShortCodes, autoShortCode, shortCodeCandidates, SHORT_CODE_RE } from "@/server/visits/act-code";
import { distanceKm1, formatDecimal, formatDms, resolveAddress, toDms } from "@/server/visits/acts-place";
import { geocodeUrl, GEOCODER_RETRY_MS, parseGeocodeResponse, resolvePlaceAddress, reverseGeocode, type FetchLike } from "@/server/visits/acts-geocoder";

describe("D-127 manzil zanjiri", () => {
  const region = { province: "Navoiy viloyati", district: "Zarafshon shahri" };
  it("ERP yashash → HEMIS → ERP viloyat/tuman → HEMIS viloyat/tuman", () => {
    expect(resolveAddress({ living: "Navoiy viloyati, Navoiy shahri, Ko'cha 5", hemis: "X, Y, Z", hemisRegion: region }, true)).toEqual({ text: "Navoiy viloyati, Navoiy shahri, Ko'cha 5", source: "living", shortened: false });
    expect(resolveAddress({ living: "  ", hemis: "Buxoro viloyati, Buxoro shahri, 1-uy", hemisRegion: region }, true)).toMatchObject({ source: "hemis", text: "Buxoro viloyati, Buxoro shahri, 1-uy" });
    expect(resolveAddress({ livingRegion: { province: "Samarqand viloyati", district: null }, hemisRegion: region }, true)).toMatchObject({ source: "living_region", text: "Samarqand viloyati" });
    expect(resolveAddress({ hemisRegion: region }, true)).toMatchObject({ source: "hemis_region", text: "Navoiy viloyati, Zarafshon shahri" });
    expect(resolveAddress({}, true)).toEqual({ text: null, source: null, shortened: false });
  });
  it("read_sensitive yo'q → to'liq manzil qisqartiriladi, viloyat/tuman o'zgarmaydi", () => {
    expect(resolveAddress({ living: "Navoiy viloyati, Navoiy shahri, Mustaqillik 5, 12-xonadon" }, false)).toEqual({ text: "Navoiy viloyati, Navoiy shahri, …", source: "living", shortened: true });
    expect(resolveAddress({ hemisRegion: region }, false)).toMatchObject({ text: "Navoiy viloyati, Zarafshon shahri", shortened: false });
  });
  it("viloyat va tuman nomi bir xil bo'lsa bir marta", () => {
    expect(resolveAddress({ hemisRegion: { province: "Toshkent shahri", district: "Toshkent shahri" } }, true).text).toBe("Toshkent shahri");
  });
});

describe("D-127 koordinata formati", () => {
  it("o'nlik 6 xona va GMS", () => {
    expect(formatDecimal(40.0854853, 65.3841561)).toBe("40.085485, 65.384156");
    expect(toDms(40.085485, "lat")).toBe("40°05′07.7″ N");
    expect(toDms(65.384156, "lng")).toBe("65°23′03.0″ E");
    expect(formatDms(-33.8688, -151.2093)).toBe("33°52′07.7″ S, 151°12′33.5″ W");
  });
  it("soniya 60 ga yaxlitlanmaydi (o'tkazish)", () => {
    expect(toDms(40.9999999, "lat")).toBe("41°00′00.0″ N");
    expect(toDms(0, "lng")).toBe("0°00′00.0″ E");
  });
  it("masofa km (1 xona)", () => {
    expect(distanceKm1({ lat: 40.1, lng: 65.38 }, { lat: 40.1, lng: 65.38 })).toBe(0);
    expect(distanceKm1({ lat: 40.0, lng: 65.0 }, { lat: 40.1, lng: 65.0 })).toBe(11.1);
  });
});

describe("D-127 fakultet qisqa kodi", () => {
  it("nomdan avtomatik (2–4 lotin harf)", () => {
    expect(autoShortCode("Tarix fakulteti")).toBe("TAR");
    expect(autoShortCode("Iqtisod fakulteti")).toBe("IQT");
    expect(autoShortCode("Tillar  fakulteti")).toBe("TIL");
    expect(autoShortCode("Aniq fanlar fakulteti")).toBe("AF");
    expect(autoShortCode("Maktabgacha va boshlang'ich ta'lim")).toBe("MBT");
    expect(autoShortCode("San'at va sport fakulteti")).toBe("SS");
    expect(autoShortCode("Tabiiy fanlar va tibbiyot fakulteti")).toBe("TFT");
    expect(autoShortCode("Тарих факультети")).toBe("TAR");
    expect(autoShortCode("")).toBe("");
    for (const n of ["Tarix fakulteti", "O'zbek filologiyasi", "Х", "a b c d e f"]) for (const c of shortCodeCandidates(n)) expect(c).toMatch(SHORT_CODE_RE);
  });
  it("unikal: to'qnashuvda keyingi nomzod; admin kodi ustun; band bo'lak boshqa fakultetga berilmaydi", () => {
    const fs = [
      { id: "a", name: "Tarix fakulteti" },
      { id: "b", name: "Tarjimonlik fakulteti" },
      { id: "c", name: "Tabiiy fanlar va tibbiyot fakulteti" },
    ];
    const m = assignShortCodes(fs, {});
    const codes = [...m.values()].map((x) => x.code);
    expect(new Set(codes).size).toBe(3);
    expect(m.get("a")!.code).toBe("TAR");
    expect(m.get("b")!.code).toBe("TARJ");
    const m2 = assignShortCodes(fs, { b: "TAR" });
    expect(m2.get("b")).toEqual({ code: "TAR", auto: false });
    expect(m2.get("a")!.code).not.toBe("TAR");
    // "TAR" boshqa fakultet ("z") aktlarida ishlatilgan → "a" ga berilmaydi
    const m3 = assignShortCodes([fs[0]], {}, new Map([["TAR", "z"]]));
    expect(m3.get("a")!.code).not.toBe("TAR");
    // fakultet o'zi ishlatgan kod saqlanadi (yangi fakultet qo'shilsa ham)
    const m4 = assignShortCodes([{ id: "n", name: "Tarix va arxeologiya" }, { ...fs[0], used: ["TAR"] }], {}, new Map([["TAR", "a"]]));
    expect(m4.get("a")!.code).toBe("TAR");
    // eski HEMIS bo'lagi ("353-102") qisqa kod sifatida qayta ishlatilmaydi
    expect(assignShortCodes([{ ...fs[0], used: ["353-102"] }], {}).get("a")!.code).toBe("TAR");
  });
});

const okJson = (text: string | null) => ({
  response: { GeoObjectCollection: { featureMember: text ? [{ GeoObject: { metaDataProperty: { GeocoderMetaData: { text, Address: { formatted: text } } } } }] : [] } },
});
const mockFetch = (impl: () => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>) => vi.fn(impl) as unknown as FetchLike & ReturnType<typeof vi.fn>;

describe("D-127 geokoder (mock fetch)", () => {
  it("URL: Yandex Geocoder, lng,lat tartibi, kalit parametrda", () => {
    const u = new URL(geocodeUrl("k-1", 40.1, 65.2));
    expect(u.origin + u.pathname).toBe("https://geocode-maps.yandex.ru/1.x/");
    expect(u.searchParams.get("geocode")).toBe("65.200000,40.100000");
    expect(u.searchParams.get("apikey")).toBe("k-1");
  });
  it("javobni tahlil qilish", () => {
    expect(parseGeocodeResponse(okJson("O'zbekiston, Navoiy, Zarafshon"))).toBe("O'zbekiston, Navoiy, Zarafshon");
    expect(parseGeocodeResponse(okJson(null))).toBeNull();
    expect(parseGeocodeResponse({ junk: 1 })).toBeNull();
  });
  it("kalitsiz — fetch chaqirilmaydi, status no_key", async () => {
    const f = mockFetch(async () => ({ ok: true, status: 200, json: async () => okJson("x") }));
    const save = vi.fn(async () => undefined);
    const r = await resolvePlaceAddress(40, 65, { cached: { text: null, at: null }, loadKey: async () => null, fetchImpl: f, save, failures: new Map(), failKey: "s" });
    expect(r).toEqual({ status: "no_key", text: null });
    expect(f).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
  it("kesh — qayta so'ralmaydi (topilmagan natija ham)", async () => {
    const f = mockFetch(async () => ({ ok: true, status: 200, json: async () => okJson("x") }));
    const base = { loadKey: async () => "key", fetchImpl: f, save: vi.fn(async () => undefined), failures: new Map<string, number>(), failKey: "s" };
    expect(await resolvePlaceAddress(40, 65, { ...base, cached: { text: "Keshdagi manzil", at: new Date() } })).toEqual({ status: "ok", text: "Keshdagi manzil" });
    expect(await resolvePlaceAddress(40, 65, { ...base, cached: { text: null, at: new Date() } })).toEqual({ status: "not_found", text: null });
    expect(f).not.toHaveBeenCalled();
  });
  it("birinchi ochilish — bir marta so'rov va saqlash", async () => {
    const f = mockFetch(async () => ({ ok: true, status: 200, json: async () => okJson("Navoiy viloyati, Zarafshon, 5-uy") }));
    const save = vi.fn(async () => undefined);
    const r = await resolvePlaceAddress(40, 65, { cached: { text: null, at: null }, loadKey: async () => "key", fetchImpl: f, save, failures: new Map(), failKey: "s" });
    expect(r).toEqual({ status: "ok", text: "Navoiy viloyati, Zarafshon, 5-uy" });
    expect(f).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("Navoiy viloyati, Zarafshon, 5-uy");
  });
  it("timeout 5 s → jim (failed), saqlanmaydi, 15 daq qayta urinilmaydi", async () => {
    vi.useFakeTimers();
    try {
      const f = mockFetch(
        () =>
          new Promise((_, rej) => {
            const sig = (f.mock.calls.at(-1)?.[1] as { signal: AbortSignal }).signal;
            sig.addEventListener("abort", () => rej(new Error("aborted")));
          }),
      );
      const failures = new Map<string, number>();
      const save = vi.fn(async () => undefined);
      let now = 1_000_000;
      const deps = { cached: { text: null, at: null }, loadKey: async () => "key", fetchImpl: f, save, failures, failKey: "s", now: () => now };
      const p = resolvePlaceAddress(40, 65, deps);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await p).toEqual({ status: "failed", text: null });
      expect(save).not.toHaveBeenCalled();
      now += 60_000;
      expect(await resolvePlaceAddress(40, 65, deps)).toEqual({ status: "failed", text: null });
      expect(f).toHaveBeenCalledTimes(1);
      now += GEOCODER_RETRY_MS;
      const p2 = resolvePlaceAddress(40, 65, deps);
      await vi.advanceTimersByTimeAsync(5_000);
      await p2;
      expect(f).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it("HTTP xato / tarmoq xatosi → throw qilmaydi", async () => {
    expect(await reverseGeocode("k", 40, 65, mockFetch(async () => ({ ok: false, status: 403, json: async () => ({}) })))).toEqual({ ok: false });
    expect(
      await reverseGeocode(
        "k",
        40,
        65,
        mockFetch(async () => {
          throw new TypeError("network");
        }),
      ),
    ).toEqual({ ok: false });
  });
});
