/**
 * I-QW08 — raqam formati server (Node full-ICU) va brauzer (uz-UZ ICU'siz) da bir xil bo'lishi shart (hydration).
 * `Intl.NumberFormat` "uz-UZ" ni fallback'ga tushirgan muhitni simulyatsiya qilib, natija o'zgarmasligini tekshiramiz.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const NBSP = " ";

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

async function load() {
  return import("@/components/ui/format");
}

describe("format — ICU'dan mustaqil (I-QW08)", () => {
  it("uz-UZ ajratuvchilari: guruh NBSP, kasr vergul", async () => {
    const { formatNumber, formatScore, formatPercent } = await load();
    expect(formatNumber(17070)).toBe(`17${NBSP}070`);
    expect(formatNumber(1234567.891)).toBe(`1${NBSP}234${NBSP}567,89`);
    expect(formatNumber(3.456)).toBe("3,46");
    expect(formatScore(79.7)).toBe("79,70");
    expect(formatPercent(84.25)).toBe("84,3%");
    expect(formatNumber(null)).toBe("—");
  });

  it("brauzerda uz-UZ yo'q (en fallback) bo'lsa ham natija bir xil", async () => {
    const before = (await load()).formatNumber(17070.5);
    vi.resetModules();
    const Real = Intl.NumberFormat;
    const spy = vi.spyOn(Intl, "NumberFormat").mockImplementation(function (locale?: string | string[], opts?: Intl.NumberFormatOptions) {
      return new Real(locale === "uz-UZ" ? "en-US" : locale, opts);
    } as unknown as typeof Intl.NumberFormat);
    const after = (await load()).formatNumber(17070.5);
    expect(spy).toHaveBeenCalled();
    expect(after).toBe(before);
    expect(after).toBe(`17${NBSP}070,5`);
  });
});
