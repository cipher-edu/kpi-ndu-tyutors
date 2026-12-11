import { describe, expect, it } from "vitest";
import { formatDateTime, formatFileSize } from "@/components/ui/format";

describe("formatFileSize (I-QZ07)", () => {
  it("kichik fayl '0 KB' emas — baytda", () => {
    expect(formatFileSize(45)).toBe("45 B");
    expect(formatFileSize(0)).toBe("0 B");
  });
  it("KB / MB, uz ajratuvchilari", () => {
    expect(formatFileSize(1536)).toBe("1,5 KB");
    expect(formatFileSize(1024 * 1024 * 2)).toBe("2 MB");
    expect(formatFileSize(null)).toBe("—");
  });
});

describe("formatDateTime (I-QZ06 — topshirish xabari)", () => {
  it("'15.12.2026 18:00' (Toshkent), xom Intl '15/12/2026, 18:00' emas", () => {
    expect(formatDateTime("2026-12-15T13:00:00.000Z")).toBe("15.12.2026 18:00");
  });
});
