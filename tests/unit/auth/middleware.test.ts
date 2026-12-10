import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { isPublicPath, middleware } from "@/middleware";
import { GET as bounce } from "@/app/api/auth/redirect/route";
import { loginRedirectPath } from "@/server/auth/redirect";

const ORIGIN = "http://127.0.0.1:3200";
const TOKEN = "a".repeat(43);
const req = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(new URL(path, ORIGIN), { method: init.method ?? "GET", headers: init.headers });

/**
 * Redirect manzili: APP_ORIGIN loopback (dev) bo'lsa middleware `/api/auth/redirect` ga rewrite qiladi (I-D01 —
 * Next adapteri 127.0.0.1 Location'ni localhost'ga qayta yozadi), aks holda oddiy 307. Ikkala holatda yakuniy Location.
 */
function finalLocation(r: Response): URL {
  const rw = r.headers.get("x-middleware-rewrite");
  if (rw) {
    expect(new URL(rw).pathname).toBe("/api/auth/redirect");
    const b = bounce(new Request(rw));
    expect(b.status).toBe(307);
    return new URL(b.headers.get("location")!);
  }
  expect(r.status).toBe(307);
  return new URL(r.headers.get("location")!);
}

beforeEach(() => {
  vi.stubEnv("APP_ORIGIN", ORIGIN);
  vi.stubEnv("COOKIE_SECURE", "0");
});
afterEach(() => vi.unstubAllEnvs());

describe("middleware skeleton", () => {
  it("scanner path → 404", () => {
    expect(middleware(req("/.env")).status).toBe(404);
  });

  it("page without cookie → /login?next=", () => {
    const loc = finalLocation(middleware(req("/kpi/my?x=1")));
    expect(loc.origin).toBe(ORIGIN);
    expect(loc.pathname).toBe("/login");
    expect(loc.searchParams.get("next")).toBe("/kpi/my?x=1");
  });

  it("api without cookie → 401 JSON with X-Request-Id", async () => {
    const r = middleware(req("/api/v1/students"));
    expect(r.status).toBe(401);
    expect(r.headers.get("x-request-id")).toBeTruthy();
    expect((await r.json()).error.code).toBe("UNAUTHORIZED");
  });

  it("public OAuth callback passes without cookie", () => {
    expect(middleware(req("/api/auth/hemis/employee/callback?code=x&state=y")).status).toBe(200);
  });

  it("mutating API with foreign Origin → 403 (even public tutor login)", () => {
    const r = middleware(req("/api/auth/tutor/login", { method: "POST", headers: { origin: "https://evil.example" } }));
    expect(r.status).toBe(403);
    const ok = middleware(req("/api/auth/tutor/login", { method: "POST", headers: { origin: ORIGIN } }));
    expect(ok.status).toBe(200);
  });

  it("session cookie present → passes; security headers set", () => {
    const r = middleware(req("/dashboard", { headers: { cookie: `te_session=${TOKEN}` } }));
    expect(r.status).toBe(200);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("x-frame-options")).toBe("DENY");
  });

  it("secure mode uses __Host- cookie name", () => {
    vi.stubEnv("COOKIE_SECURE", "1");
    expect(finalLocation(middleware(req("/dashboard", { headers: { cookie: `te_session=${TOKEN}` } }))).pathname).toBe("/login");
    expect(middleware(req("/dashboard", { headers: { cookie: `__Host-te_session=${TOKEN}` } })).status).toBe(200);
  });

  it("maintenance mode", () => {
    vi.stubEnv("MAINTENANCE_MODE", "1");
    expect(middleware(req("/api/v1/x")).status).toBe(503);
    expect(finalLocation(middleware(req("/dashboard"))).pathname).toBe("/maintenance");
    expect(middleware(req("/api/health")).status).toBe(200);
  });

  it("I-D01: login/maintenance redirect uses APP_ORIGIN host (not localhost from nextUrl)", () => {
    // Next dev nextUrl'ni localhost'ga normallashtiradi — shuni taqlid qilamiz
    const local = new NextRequest(new URL("/kpi/my", "http://localhost:3200"));
    const loc = finalLocation(middleware(local));
    expect(loc.origin).toBe(ORIGIN);
    expect(loc.pathname).toBe("/login");
    expect(loc.searchParams.get("next")).toBe("/kpi/my");
    expect(finalLocation(middleware(new NextRequest(new URL("/", "http://localhost:3200")))).href).toBe(`${ORIGIN}/login`);

    vi.stubEnv("MAINTENANCE_MODE", "1");
    const m = finalLocation(middleware(new NextRequest(new URL("/dashboard", "http://localhost:3200"))));
    expect(m.href).toBe(`${ORIGIN}/maintenance`);
  });

  it("I-D01: loopback APP_ORIGIN → rewrite to Node bounce (Next adapter would rewrite Location to localhost)", () => {
    const r = middleware(new NextRequest(new URL("/visits?a=1", "http://localhost:3200")));
    expect(r.headers.get("location")).toBeNull();
    const rw = new URL(r.headers.get("x-middleware-rewrite")!);
    expect(rw.pathname).toBe("/api/auth/redirect");
    expect(rw.searchParams.get("to")).toBe("login");
    expect(rw.searchParams.get("next")).toBe("/visits?a=1");
    expect(r.headers.get("x-request-id")).toBeTruthy();
    // bounce ochiq yo'l (middleware qayta ishlaganda ham 401 bermaydi) va maintenance'da ham ishlaydi
    expect(isPublicPath("/api/auth/redirect")).toBe(true);
    vi.stubEnv("MAINTENANCE_MODE", "1");
    expect(middleware(req("/api/auth/redirect?to=maintenance")).status).toBe(200);
  });

  it("I-D01: non-loopback APP_ORIGIN (prod) → plain 307 to APP_ORIGIN", () => {
    vi.stubEnv("APP_ORIGIN", "https://erp.example.uz");
    const r = middleware(new NextRequest(new URL("/kpi/my", "http://10.0.0.5:3000")));
    expect(r.status).toBe(307);
    expect(r.headers.get("x-middleware-rewrite")).toBeNull();
    expect(r.headers.get("location")).toBe("https://erp.example.uz/login?next=%2Fkpi%2Fmy");
  });

  it("I-D01: bounce route sanitizes next and only targets APP_ORIGIN", () => {
    const loc = (q: string) => bounce(new Request(`http://localhost:3200/api/auth/redirect?${q}`)).headers.get("location");
    expect(loc("to=login&next=%2Fa%3Fb%3D1")).toBe(`${ORIGIN}/login?next=%2Fa%3Fb%3D1`);
    expect(loc("to=login&next=%2F%2Fevil.example")).toBe(`${ORIGIN}/login`);
    expect(loc("to=login&next=https%3A%2F%2Fevil.example")).toBe(`${ORIGIN}/login`);
    expect(loc("to=login&next=%2Fapi%2Fx")).toBe(`${ORIGIN}/login`);
    expect(loc("to=maintenance&next=%2Fa")).toBe(`${ORIGIN}/maintenance`);
    expect(loc("to=elsewhere")).toBe(`${ORIGIN}/login`);
    expect(bounce(new Request(`${ORIGIN}/api/auth/redirect`)).headers.get("cache-control")).toBe("no-store");
  });

  it("I-D01: without APP_ORIGIN falls back to request URL", () => {
    vi.stubEnv("APP_ORIGIN", "");
    const r = new NextRequest(new URL("/x", "http://127.0.0.1:3200"));
    const loc = finalLocation(middleware(r));
    expect(loc.origin).toBe(new URL(r.url).origin);
    expect(loc.pathname).toBe("/login");
  });

  it("I-47: page requests forward current path in x-te-next; client value is never trusted", () => {
    const r = middleware(req("/visits?tab=2", { headers: { cookie: `te_session=${TOKEN}`, "x-te-next": "//evil" } }));
    expect(r.status).toBe(200);
    expect(r.headers.get("x-middleware-request-x-te-next")).toBe("/visits?tab=2");
    const api = middleware(req("/api/v1/x", { headers: { cookie: `te_session=${TOKEN}`, "x-te-next": "/spoof" } }));
    expect(api.headers.get("x-middleware-request-x-te-next")).toBeNull();
    expect(api.headers.get("x-middleware-override-headers") ?? "").not.toContain("x-te-next");
  });

  it("I-47: requirePageUser login path keeps a safe next only", () => {
    expect(loginRedirectPath("/visits?tab=2")).toBe("/login?next=%2Fvisits%3Ftab%3D2");
    expect(loginRedirectPath("/")).toBe("/login");
    expect(loginRedirectPath(null)).toBe("/login");
    expect(loginRedirectPath("//evil.example")).toBe("/login");
    expect(loginRedirectPath("/login?next=/x")).toBe("/login");
    expect(loginRedirectPath("/api/v1/x")).toBe("/login");
  });

  it("dev routes are public only in development", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(isPublicPath("/api/dev/login-as")).toBe(false);
    expect(isPublicPath("/api/dev/sync")).toBe(false);
    vi.stubEnv("NODE_ENV", "development");
    expect(isPublicPath("/api/dev/login-as")).toBe(true);
    expect(isPublicPath("/api/dev/sync")).toBe(true);
    expect(isPublicPath("/api/dev/other")).toBe(false);
  });
});
