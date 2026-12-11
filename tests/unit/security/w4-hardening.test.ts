/** W4 audit: xavfsizlik sarlavhalari yagona manbadan; dev route'lar prod'da 404 (token bo'lsa ham). */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import { BASE_SECURITY_HEADERS, PERMISSIONS_POLICY, VISITS_PERMISSIONS_POLICY } from "@/server/security/headers";
import { devLoginAllowed } from "@/server/auth/dev-login";

const ORIGIN = "http://127.0.0.1:3200";
const TOKEN = "x".repeat(32);

afterEach(() => vi.unstubAllEnvs());

describe("S-W4-03 security headers", () => {
  it("middleware javobi next.config bilan bir xil Permissions-Policy va COOP beradi", () => {
    const r = middleware(new NextRequest(new URL("/login", ORIGIN)));
    for (const h of BASE_SECURITY_HEADERS) expect(r.headers.get(h.key)).toBe(h.value);
    expect(r.headers.get("permissions-policy")).toBe(PERMISSIONS_POLICY);
    expect(PERMISSIONS_POLICY).toContain("payment=()");
    expect(PERMISSIONS_POLICY).toContain("usb=()");
  });

  it("D-119: camera/geolocation faqat /visits* sahifalarida (self), boshqa joyda yopiq", () => {
    expect(PERMISSIONS_POLICY).toContain("camera=()");
    expect(PERMISSIONS_POLICY).toContain("geolocation=()");
    for (const p of ["/visits/new", "/visits", "/visits/00000000-0000-4000-8000-000000000000"]) {
      const pp = middleware(new NextRequest(new URL(p, ORIGIN))).headers.get("permissions-policy");
      expect(pp).toBe(VISITS_PERMISSIONS_POLICY);
      expect(pp).toContain("camera=(self)");
      expect(pp).toContain("geolocation=(self)");
      expect(pp).toContain("microphone=()");
    }
    for (const p of ["/dashboard", "/visitsx", "/students"]) expect(middleware(new NextRequest(new URL(p, ORIGIN))).headers.get("permissions-policy")).toBe(PERMISSIONS_POLICY);
  });

  it("401 API javobida ham sarlavhalar bor", () => {
    const r = middleware(new NextRequest(new URL("/api/v1/students", ORIGIN)));
    expect(r.status).toBe(401);
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(r.headers.get("cross-origin-opener-policy")).toBe("same-origin");
  });
});

describe("dev route'lar prod'da yopiq", () => {
  it("production: /api/dev/* ochiq yo'l emas → sessiyasiz 401 (route'ga yetmaydi)", () => {
    vi.stubEnv("NODE_ENV", "production");
    for (const p of ["/api/dev/login-as?role=superadmin", "/api/dev/sync"]) {
      const r = middleware(new NextRequest(new URL(p, ORIGIN), { headers: { "x-dev-token": TOKEN } }));
      expect(r.status).toBe(401);
    }
  });

  it("production: to'g'ri token va DEV_LOGIN=true bo'lsa ham devLoginAllowed=false", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_LOGIN", "true");
    vi.stubEnv("DEV_SYNC_TOKEN", TOKEN);
    expect(devLoginAllowed(new Request(`${ORIGIN}/api/dev/login-as`, { headers: { "x-dev-token": TOKEN } }))).toBe(false);
  });

  it("production: /api/dev/sync route o'zi ham 404", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_INPROC_SYNC", "true");
    vi.stubEnv("DEV_SYNC_TOKEN", TOKEN);
    const { GET } = await import("@/app/api/dev/sync/route");
    const r = await GET(new Request(`${ORIGIN}/api/dev/sync`, { headers: { "x-dev-token": TOKEN } }));
    expect(r.status).toBe(404);
  });
});
