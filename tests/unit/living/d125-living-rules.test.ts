/** D-125 · Yashash joyi — sof qoidalar: telefon, manzil, SOATO, tarix farqi (PII qiymatsiz), "to'ldirilgan". */
import { describe, expect, it } from "vitest";
import { cleanAddress, districtMatchesProvince, livingComplete, livingDiff, maskPhone, normalizeUzPhone, type LivingSnapshot } from "@/server/living/rules";

describe("telefon", () => {
  it("normallashtirish", () => {
    expect(normalizeUzPhone("+998 90 123-45-67")).toBe("+998901234567");
    expect(normalizeUzPhone("998901234567")).toBe("+998901234567");
    expect(normalizeUzPhone("90 123 45 67")).toBe("+998901234567");
    expect(normalizeUzPhone("12345")).toBeNull();
    expect(normalizeUzPhone("+7 912 345 67 89")).toBeNull();
    expect(normalizeUzPhone("90+1234567")).toBeNull();
  });
  it("yashirish", () => {
    expect(maskPhone("+998901234567")).toBe("+998 90 *** ** 67");
    expect(maskPhone(null)).toBeNull();
  });
});

describe("manzil va SOATO", () => {
  it("manzil tozalanadi", () => {
    expect(cleanAddress("  Navoiy  ko'chasi\n12 ")).toBe("Navoiy ko'chasi 12");
    expect(cleanAddress("   ")).toBeNull();
  });
  it("tuman viloyatga tegishli", () => {
    expect(districtMatchesProvince("1712", "1712244")).toBe(true);
    expect(districtMatchesProvince("1712", "1703202")).toBe(false);
    expect(districtMatchesProvince(null, "1703202")).toBe(false);
    expect(districtMatchesProvince(null, null)).toBe(true);
  });
});

describe("tarix farqi", () => {
  const base: LivingSnapshot = { accommodationCode: "11", provinceCode: null, districtCode: null, address: "eski", landlordPhone: null, geo: null };
  it("PII qiymati tarixga yozilmaydi", () => {
    const d = livingDiff(base, { ...base, accommodationCode: "14", address: "yangi manzil", landlordPhone: "+998901234567" });
    expect(d.accommodationCode).toEqual({ from: "11", to: "14" });
    expect(d.address).toEqual({ changed: true, set: true });
    expect(d.landlordPhone).toEqual({ changed: true, set: true });
    expect(JSON.stringify(d)).not.toMatch(/yangi manzil|901234567/);
  });
  it("nuqta: manba va aniqlik, koordinata yo'q", () => {
    const d = livingDiff(null, { ...base, geo: { lat: 40.1, lng: 65.3, accuracyM: 12, source: "device_gps" } });
    expect(d.geo).toEqual({ changed: true, set: true, source: "device_gps", accuracyM: 12 });
    expect(JSON.stringify(d)).not.toMatch(/40\.1|65\.3/);
  });
  it("o'zgarishsiz → bo'sh", () => {
    expect(livingDiff(base, { ...base })).toEqual({});
  });
});

describe("to'ldirilgan", () => {
  it("yashash turi + nuqta", () => {
    expect(livingComplete({ accommodationCode: "14", hasGeo: true })).toBe(true);
    expect(livingComplete({ accommodationCode: "14", hasGeo: false })).toBe(false);
    expect(livingComplete({ accommodationCode: null, hasGeo: true })).toBe(false);
    expect(livingComplete(null)).toBe(false);
  });
});
