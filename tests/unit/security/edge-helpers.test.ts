import { afterEach, describe, expect, it, vi } from "vitest";
import { ipFromHeaders, originAllowed } from "@/server/security/ip";
import { isScannerPath } from "@/server/security/scanner";
import { redact, sanitizeEndpoint } from "@/server/security/redact";
import { safeNextPath } from "@/server/auth/redirect";

const H = (o: Record<string, string>) => new Headers(o);
afterEach(() => vi.unstubAllEnvs());

describe("origin check (CSRF)", () => {
  it("accepts APP_ORIGIN, rejects others and missing", () => {
    vi.stubEnv("APP_ORIGIN", "http://127.0.0.1:3200");
    expect(originAllowed(H({ origin: "http://127.0.0.1:3200" }))).toBe(true);
    expect(originAllowed(H({ origin: "http://localhost:3200" }))).toBe(false);
    expect(originAllowed(H({ origin: "null" }))).toBe(false);
    expect(originAllowed(H({ referer: "http://127.0.0.1:3200/login" }))).toBe(true);
    expect(originAllowed(H({}))).toBe(false);
  });
});

describe("ip", () => {
  it("uses right-most XFF", () => {
    expect(ipFromHeaders(H({ "x-forwarded-for": "6.6.6.6, 10.0.0.1" }))).toBe("10.0.0.1");
  });
});

describe("scanner", () => {
  it("flags typical probes", () => {
    for (const p of ["/.env", "/wp-admin/x", "/phpmyadmin/", "/x.php", "/.git/config"]) expect(isScannerPath(p)).toBe(true);
    for (const p of ["/dashboard", "/api/auth/hemis/employee/callback", "/.well-known/security.txt"]) expect(isScannerPath(p)).toBe(false);
  });
});

describe("redact", () => {
  it("redacts sensitive keys deeply", () => {
    const r = redact({ name: "a", access_token: "t", nested: { passport_pin: "p", pinfl: "x", ok: 1 } });
    expect(r).toEqual({ name: "a", access_token: "[redacted]", nested: { passport_pin: "[redacted]", pinfl: "[redacted]", ok: 1 } });
  });
  it("sanitizes endpoint query", () => {
    expect(sanitizeEndpoint("/v1/data/student-list?tutor_pin=12345678901234&page=2")).toBe("/v1/data/student-list?tutor_pin=x&page=2");
    expect(sanitizeEndpoint("/oauth/authorize?code=abc&state=s")).toBe("/oauth/authorize?code=x&state=x");
  });
});

describe("safeNextPath", () => {
  it("allows internal paths only", () => {
    expect(safeNextPath("/kpi/my?x=1")).toBe("/kpi/my?x=1");
    for (const bad of ["//evil.com", "https://evil.com", "/\\evil", "/%2F%2Fevil", "/login", "/api/auth/me", "javascript:alert(1)"]) {
      expect(safeNextPath(bad)).toBe("/dashboard");
    }
  });
});
