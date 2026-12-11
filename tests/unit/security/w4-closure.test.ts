/**
 * W4 audit yopilishi: S-W4-01 (nonce CSP), S-W4-02 (scope 404 oqimdan oldin), S-W4-04 (multipart hajm chegarasi formData'dan
 * oldin), S-W4-05 (prod'da APP_ORIGIN fail-fast). Hammasi sof/xotirada — dev server va `.data/pglite` ga tegmaydi.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import nextConfig from "../../../next.config";
import { buildCsp, CSP_HEADER, generateNonce, isValidNonce, NONCE_HEADER, staticHeaderRules, staticSecurityHeaders } from "@/server/security/headers";
import { MULTIPART_OVERHEAD, readFormDataLimited } from "@/server/http/validation";
import { checkStartupConfig, enforceStartupConfig } from "@/server/security/startup";

const ORIGIN = "http://127.0.0.1:3200";
afterEach(() => vi.unstubAllEnvs());

/* ───────── S-W4-01 ───────── */

const directive = (csp: string, name: string) =>
  csp
    .split(";")
    .map((d) => d.trim())
    .find((d) => d.startsWith(`${name} `)) ?? "";

describe("S-W4-01 CSP (nonce)", () => {
  it("nonce: 16 bayt base64, har chaqiruvda yangi", () => {
    const a = generateNonce();
    const b = generateNonce();
    expect(isValidNonce(a)).toBe(true);
    expect(a).not.toBe(b);
    expect(isValidNonce("abc")).toBe(false);
    expect(isValidNonce("x'; script-src *")).toBe(false);
    expect(() => buildCsp("bad nonce'", { dev: false })).toThrow();
  });

  it("production siyosati: strict-dynamic + nonce, unsafe-eval/ws yo'q, qolgan direktivalar", () => {
    const n = generateNonce();
    const csp = buildCsp(n, { dev: false });
    expect(directive(csp, "script-src")).toBe(`script-src 'self' 'nonce-${n}' 'strict-dynamic'`);
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toMatch(/\bws:/);
    expect(directive(csp, "style-src")).toBe("style-src 'self' 'unsafe-inline'");
    expect(directive(csp, "img-src")).toBe("img-src 'self' data: blob:");
    expect(directive(csp, "connect-src")).toBe("connect-src 'self'");
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'self'");
    expect(directive(csp, "form-action")).toBe("form-action 'self'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "default-src")).toBe("default-src 'self'");
    expect(directive(csp, "script-src")).not.toContain("unsafe-inline");
  });

  it("development: HMR uchun faqat 'unsafe-eval' va ws:", () => {
    const csp = buildCsp(generateNonce(), { dev: true });
    expect(directive(csp, "script-src")).toContain("'unsafe-eval'");
    expect(directive(csp, "connect-src")).toBe("connect-src 'self' ws:");
  });

  it("middleware: javob CSP'si va server render'ga uzatilgan x-nonce/CSP bir xil nonce; mijoz x-nonce'i o'tmaydi", () => {
    vi.stubEnv("NODE_ENV", "production");
    const r = middleware(new NextRequest(new URL("/login", ORIGIN), { headers: { [NONCE_HEADER]: "AAAAAAAAAAAAAAAAAAAAAA==" } }));
    const csp = r.headers.get(CSP_HEADER) ?? "";
    const fwdNonce = r.headers.get(`x-middleware-request-${NONCE_HEADER}`) ?? "";
    expect(isValidNonce(fwdNonce)).toBe(true);
    expect(fwdNonce).not.toBe("AAAAAAAAAAAAAAAAAAAAAA==");
    expect(csp).toBe(buildCsp(fwdNonce, { dev: false }));
    expect(r.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
    // har so'rov — yangi nonce
    const r2 = middleware(new NextRequest(new URL("/login", ORIGIN)));
    expect(r2.headers.get(`x-middleware-request-${NONCE_HEADER}`)).not.toBe(fwdNonce);
  });

  it("middleware: 401/404 javoblarida ham CSP bor", () => {
    expect(middleware(new NextRequest(new URL("/api/v1/students", ORIGIN))).headers.get(CSP_HEADER)).toContain("frame-ancestors 'none'");
    expect(middleware(new NextRequest(new URL("/.env", ORIGIN))).headers.get(CSP_HEADER)).toContain("object-src 'none'");
  });

  it("next.config.ts sarlavhalari yagona manbadan (headers.ts), CSP u yerda yo'q", async () => {
    const rules = await nextConfig.headers!();
    expect(rules).toEqual(staticHeaderRules(false));
    expect(rules[0].headers).toEqual(staticSecurityHeaders(false));
    expect(rules.flatMap((r) => r.headers).some((h) => h.key.toLowerCase() === "content-security-policy")).toBe(false);
    expect(staticSecurityHeaders(true).at(-1)?.key).toBe("Strict-Transport-Security");
  });
});

/* ───────── S-W4-02 ───────── */

describe("S-W4-02 scope 404 oqimdan oldin", () => {
  const app = path.resolve(__dirname, "../../../src/app/(app)");
  it.each(["students", "tutors"])("/%s/[id]: scope layout.tsx bor, ustidagi segmentlarda loading.tsx yo'q", (seg) => {
    expect(existsSync(path.join(app, seg, "[id]", "layout.tsx"))).toBe(true);
    // loading.tsx Suspense'i [id] layout'ini o'rasa, notFound() oqim boshlangach chaqiriladi → HTTP 200 (I-W401).
    expect(existsSync(path.join(app, "loading.tsx"))).toBe(false);
    expect(existsSync(path.join(app, seg, "loading.tsx"))).toBe(false);
  });

  it("layout: scope tashqarisi → notFound() (NEXT_HTTP_ERROR_FALLBACK;404), ichida → children", async () => {
    vi.resetModules();
    const visible = vi.fn(async (_ctx: unknown, id: string) => id === "ok");
    vi.doMock("@/server/auth", () => ({ requirePageUser: vi.fn(async () => ({ userId: "u", grants: [] })) }));
    vi.doMock("@/server/students/registry", () => ({ studentVisible: visible }));
    vi.doMock("@/server/org/tutors", () => ({ tutorVisible: visible }));
    const { default: StudentLayout } = await import("@/app/(app)/students/[id]/layout");
    const { default: TutorLayout } = await import("@/app/(app)/tutors/[id]/layout");
    for (const L of [StudentLayout, TutorLayout]) {
      await expect(L({ children: "x", params: Promise.resolve({ id: "other" }) })).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
      await expect(L({ children: "x", params: Promise.resolve({ id: "ok" }) })).resolves.toBe("x");
    }
    vi.doUnmock("@/server/auth");
    vi.doUnmock("@/server/students/registry");
    vi.doUnmock("@/server/org/tutors");
  });
});

/* ───────── S-W4-04 ───────── */

function multipart(fileBytes: number): { body: Uint8Array; type: string } {
  const boundary = "----w4boundary";
  const head = new TextEncoder().encode(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\nContent-Type: application/pdf\r\n\r\n`);
  const tail = new TextEncoder().encode(`\r\n--${boundary}--\r\n`);
  const body = new Uint8Array(head.length + fileBytes + tail.length);
  body.set(head, 0);
  body.fill(0x41, head.length, head.length + fileBytes);
  body.set(tail, head.length + fileBytes);
  return { body, type: `multipart/form-data; boundary=${boundary}` };
}

/** Sarlavhasiz (chunked) tana: bo'laklab beradi, nechta bo'lak o'qilganini sanaydi. */
function chunkedRequest(body: Uint8Array, type: string, chunk = 64 * 1024) {
  let pulled = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(ctl) {
      const off = pulled * chunk;
      if (off >= body.length) return ctl.close();
      pulled++;
      ctl.enqueue(body.subarray(off, off + chunk));
    },
  });
  const req = new Request(`${ORIGIN}/api/v1/kpi/submissions/x/files`, { method: "POST", body: stream, headers: { "content-type": type }, duplex: "half" } as RequestInit);
  return { req, pulled: () => pulled };
}

describe("S-W4-04 dalil yuklash hajmi formData()'dan oldin", () => {
  const MAX = 10 * 1024 * 1024 + MULTIPART_OVERHEAD;

  it("next.config: middleware tana buferi chegaradan katta (aks holda Next tanani jim kesadi → 400 o'rniga 413 bo'lmaydi)", () => {
    const buf = (nextConfig.experimental as { middlewareClientMaxBodySize?: number } | undefined)?.middlewareClientMaxBodySize ?? 10 * 1024 * 1024;
    expect(buf).toBeGreaterThan(MAX);
  });

  it("Content-Length > chegara → 413, tana o'qilmaydi", async () => {
    const { req, pulled } = chunkedRequest(new Uint8Array(0), "multipart/form-data; boundary=x");
    const big = new Request(req, { headers: { "content-type": "multipart/form-data; boundary=x", "content-length": String(MAX + 1) } });
    await expect(readFormDataLimited(big, MAX)).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE", status: 413 });
    expect(pulled()).toBe(0);
  });

  it("Content-Length'siz (chunked) 11 MB → oqim chegarada uziladi → 413", async () => {
    const { body, type } = multipart(11 * 1024 * 1024);
    const { req, pulled } = chunkedRequest(body, type);
    await expect(readFormDataLimited(req, MAX)).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
    // chegaradan keyin o'qish to'xtaydi (butun 11 MB emas)
    expect(pulled() * 64 * 1024).toBeLessThanOrEqual(MAX + 2 * 64 * 1024);
  });

  it("chegaradagi fayl (10 MB) qabul qilinadi; multipart emas → 415; buzuq tana → 400", async () => {
    const { body, type } = multipart(10 * 1024 * 1024);
    const form = await readFormDataLimited(chunkedRequest(body, type).req, MAX);
    expect((form.get("file") as File).size).toBe(10 * 1024 * 1024);
    const json = new Request(`${ORIGIN}/x`, { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
    await expect(readFormDataLimited(json, MAX)).rejects.toMatchObject({ status: 415 });
    const broken = new Request(`${ORIGIN}/x`, { method: "POST", body: "garbage", headers: { "content-type": "multipart/form-data; boundary=zz" } });
    await expect(readFormDataLimited(broken, MAX)).rejects.toMatchObject({ status: 400 });
  });
});

/* ───────── S-W4-05 ───────── */

describe("S-W4-05 APP_ORIGIN fail-fast", () => {
  it("production: yo'q/bo'sh/noto'g'ri/yo'lli → xato; to'g'ri → ok", () => {
    for (const v of [undefined, "", "  ", "not a url", "ftp://x.uz", "https://x.uz/app", "https://x.uz/?a=1"]) {
      expect(checkStartupConfig({ NODE_ENV: "production", APP_ORIGIN: v }).errors, String(v)).toHaveLength(1);
    }
    expect(checkStartupConfig({ NODE_ENV: "production", APP_ORIGIN: "https://tyutor.nspi.uz" })).toEqual({ errors: [], warnings: [] });
    expect(checkStartupConfig({ NODE_ENV: "production", APP_ORIGIN: "https://tyutor.nspi.uz/" }).errors).toEqual([]);
    expect(checkStartupConfig({ NODE_ENV: "production", APP_ORIGIN: "http://10.0.0.5" }).warnings).toHaveLength(1);
  });

  it("development/test: faqat ogohlantirish", () => {
    expect(checkStartupConfig({ NODE_ENV: "development" })).toMatchObject({ errors: [], warnings: [expect.stringContaining("APP_ORIGIN")] });
    expect(checkStartupConfig({ NODE_ENV: "development", APP_ORIGIN: "http://127.0.0.1:3200" })).toEqual({ errors: [], warnings: [] });
  });

  it("enforce: production'da log + exit(1); dev'da exit yo'q", () => {
    const io = { warn: vi.fn(), error: vi.fn(), exit: vi.fn() as unknown as (c: number) => never };
    enforceStartupConfig({ NODE_ENV: "production" }, io);
    expect(io.exit).toHaveBeenCalledWith(1);
    expect(io.error).toHaveBeenCalledWith(expect.stringContaining("APP_ORIGIN o'rnatilmagan"));
    const io2 = { warn: vi.fn(), error: vi.fn(), exit: vi.fn() as unknown as (c: number) => never };
    enforceStartupConfig({ NODE_ENV: "development" }, io2);
    expect(io2.exit).not.toHaveBeenCalled();
    expect(io2.warn).toHaveBeenCalledOnce();
  });
});
