import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  accepted,
  apiRoute,
  assertVersion,
  configureActorResolver,
  ConflictError,
  ERROR_CODES,
  FeatureDisabledError,
  InvalidTransitionError,
  list,
  ok,
  parseBody,
  parseListQuery,
  redactSecrets,
  route,
  safePath,
  STATUS_BY_CODE,
  toErrorResponse,
  ValidationError,
  zDate,
  type HttpActor,
  versionFromIfMatch,
} from "@/server/http";

const ORIGIN = "http://127.0.0.1:3200";

function req(path: string, init: RequestInit & { headers?: Record<string, string> } = {}): Request {
  return new Request(`${ORIGIN}${path}`, init);
}
const ctx = { params: Promise.resolve({}) };

afterEach(() => {
  vi.unstubAllEnvs();
  configureActorResolver(null);
});

describe("errors (§9.1)", () => {
  it("har kod jadvaldagi HTTP status bilan", () => {
    expect(STATUS_BY_CODE).toMatchObject({
      VALIDATION: 400, INVALID_TRANSITION: 400, UNAUTHORIZED: 401, INVALID_CREDENTIALS: 401, FORBIDDEN: 403, NOT_FOUND: 404,
      CONFLICT: 409, PAYLOAD_TOO_LARGE: 413, UNSUPPORTED_MEDIA_TYPE: 415, RATE_LIMIT: 429, HEMIS_CAPTCHA: 429,
      HEMIS_UNAVAILABLE: 502, MAINTENANCE: 503, INTERNAL: 500,
    });
    expect(ERROR_CODES).toHaveLength(14);
  });

  it("INVALID_TRANSITION allowed[] va FORBIDDEN reason qaytaradi", async () => {
    const r1 = toErrorResponse(new InvalidTransitionError("draft", "approve", ["submit"]), "rid-12345678");
    expect(r1.status).toBe(400);
    const b1 = await r1.json();
    expect(b1.error).toMatchObject({ code: "INVALID_TRANSITION", allowed: ["submit"], requestId: "rid-12345678" });
    expect(r1.headers.get("Cache-Control")).toBe("no-store, private");
    expect(r1.headers.get("X-Request-Id")).toBe("rid-12345678");

    const b2 = await toErrorResponse(new FeatureDisabledError()).json();
    expect(b2.error).toMatchObject({ code: "FORBIDDEN", reason: "feature_disabled" });
  });

  it("noma'lum xato → 500, ichki matn chiqmaydi", async () => {
    const r = toErrorResponse(new Error("password=hunter2 at db"));
    expect(r.status).toBe(500);
    const text = await r.text();
    expect(text).not.toContain("hunter2");
    expect(JSON.parse(text).error.code).toBe("INTERNAL");
  });

  it("HemisError va Postgres xatolari moslanadi", async () => {
    const captcha = Object.assign(new Error("CAPTCHA raw upstream text"), { name: "HemisError", code: "CAPTCHA_REQUIRED" });
    const r = toErrorResponse(captcha);
    expect(r.status).toBe(429);
    expect((await r.json()).error.code).toBe("HEMIS_CAPTCHA");
    const down = Object.assign(new Error("x"), { name: "HemisError", code: "TIMEOUT" });
    expect(toErrorResponse(down).status).toBe(502);
    expect(toErrorResponse({ code: "23505" }).status).toBe(409);
    expect(toErrorResponse({ code: "FORBIDDEN", message: "Ruxsat yo'q" }).status).toBe(403);
  });
});

describe("response", () => {
  it("ok / list / accepted konvertlari", async () => {
    expect(await ok({ a: 1 }).json()).toEqual({ data: { a: 1 } });
    const l = list([1, 2], { page: 1, size: 50, total: 2, asOf: "2027-01-12" });
    expect(await l.json()).toEqual({ data: [1, 2], meta: { page: 1, size: 50, total: 2, asOf: "2027-01-12" } });
    const a = accepted("job-1");
    expect(a.status).toBe(202);
    expect(await a.json()).toEqual({ data: { jobId: "job-1" } });
    expect(a.headers.get("Cache-Control")).toBe("no-store, private");
  });
});

describe("route()", () => {
  it("X-Request-Id va xatoni konvertga aylantiradi", async () => {
    const h = route(async () => {
      throw new ValidationError("Xato", { name: "Majburiy" });
    });
    const r = await h(req("/api/v1/x"), ctx);
    expect(r.status).toBe(400);
    expect(r.headers.get("X-Request-Id")).toBeTruthy();
    expect((await r.json()).error.fields).toEqual({ name: "Majburiy" });
  });

  it("mutatsiyada Origin APP_ORIGIN ga teng bo'lmasa 403", async () => {
    vi.stubEnv("APP_ORIGIN", ORIGIN);
    const h = route(async () => ok(true));
    const bad = await h(req("/api/v1/x", { method: "POST", headers: { origin: "https://evil.example" } }), ctx);
    expect(bad.status).toBe(403);
    const none = await h(req("/api/v1/x", { method: "POST" }), ctx);
    expect(none.status).toBe(403);
    const good = await h(req("/api/v1/x", { method: "POST", headers: { origin: ORIGIN } }), ctx);
    expect(good.status).toBe(200);
    const viaReferer = await h(req("/api/v1/x", { method: "DELETE", headers: { referer: `${ORIGIN}/kpi` } }), ctx);
    expect(viaReferer.status).toBe(200);
    const get = await h(req("/api/v1/x"), ctx);
    expect(get.status).toBe(200);
  });

  it("apiRoute: sessiya yo'q → 401; B2 AuthError'lari konvertga; actor uzatiladi", async () => {
    const h = apiRoute(async ({ actor }) => ok({ id: actor.userId }));
    configureActorResolver(async () => null);
    expect((await h(req("/api/v1/me"), ctx)).status).toBe(401);

    const authErr = (code: string, extra: Record<string, unknown> = {}) =>
      Object.assign(new Error("Avval tizimga kiring"), { name: "AuthError", code, ...extra });
    configureActorResolver(async () => {
      throw authErr("UNAUTHORIZED");
    });
    expect((await h(req("/api/v1/me"), ctx)).status).toBe(401);
    configureActorResolver(async () => {
      throw authErr("FORBIDDEN", { reason: "PENDING" });
    });
    const pending = await h(req("/api/v1/me"), ctx);
    expect(pending.status).toBe(403);
    expect((await pending.json()).error.reason).toBe("PENDING");
    configureActorResolver(async () => {
      throw authErr("LOCKED", { retryAfterS: 90 });
    });
    const locked = await h(req("/api/v1/me"), ctx);
    expect(locked.status).toBe(429);
    expect(locked.headers.get("Retry-After")).toBe("90");

    configureActorResolver(async () => ({ userId: "u1" }) as unknown as HttpActor);
    const r = await h(req("/api/v1/me"), ctx);
    expect(await r.json()).toEqual({ data: { id: "u1" } });
  });

  it("500 bo'lganda server logida sirlar redakt qilinadi", async () => {
    const spy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const h = route(async () => {
      throw new Error("connect postgres://app:s3cret@db/x failed, Authorization: Bearer abc.def.ghi");
    });
    const r = await h(req("/api/v1/public/surveys/aVeryLongSurveyTokenValue123456"), ctx);
    expect(r.status).toBe(500);
    const logged = spy.mock.calls.map((c) => String(c[0])).join("");
    spy.mockRestore();
    expect(logged).not.toContain("s3cret");
    expect(logged).not.toContain("abc.def.ghi");
    expect(logged).not.toContain("aVeryLongSurveyTokenValue123456");
  });
});

describe("validation", () => {
  const schema = z.object({ name: z.string().min(1), n: z.number().int() });

  it("415 / 413 / 400", async () => {
    await expect(parseBody(req("/x", { method: "POST", body: "{}", headers: { "content-type": "text/plain" } }), schema)).rejects.toMatchObject({
      code: "UNSUPPORTED_MEDIA_TYPE",
    });
    const big = JSON.stringify({ name: "x".repeat(70 * 1024), n: 1 });
    await expect(parseBody(req("/x", { method: "POST", body: big, headers: { "content-type": "application/json" } }), schema)).rejects.toMatchObject({
      code: "PAYLOAD_TOO_LARGE",
    });
    await expect(parseBody(req("/x", { method: "POST", body: "{bad", headers: { "content-type": "application/json" } }), schema)).rejects.toMatchObject({
      code: "VALIDATION",
    });
    const e = (await parseBody(req("/x", { method: "POST", body: JSON.stringify({ n: 1.5 }), headers: { "content-type": "application/json" } }), schema).catch(
      (x: unknown) => x,
    )) as ValidationError;
    expect(e.fields).toMatchObject({ name: "Majburiy maydon", n: "Butun son bo'lishi kerak" });
  });

  it("zDate haqiqiy sanani talab qiladi", () => {
    expect(zDate.safeParse("2027-02-28").success).toBe(true);
    expect(zDate.safeParse("2027-02-30").success).toBe(false);
    expect(zDate.safeParse("27-02-01").success).toBe(false);
  });
});

describe("query (§9.1)", () => {
  const opts = { sortable: ["total", "fullName"], filterable: ["facultyId"], defaultSort: "-total" };

  it("standartlar: page 1, size 50, default sort", () => {
    const q = parseListQuery(new URLSearchParams(""), opts);
    expect(q).toMatchObject({ page: 1, size: 50, sort: [{ field: "total", dir: "desc" }], filter: {}, format: "json" });
  });

  it("size ≤ 200, filter vergul bilan, sort whitelist", () => {
    const q = parseListQuery(new URLSearchParams("size=1000&sort=-total,fullName&filter[facultyId]=a,b&q=  Ali "), opts);
    expect(q.size).toBe(200);
    expect(q.sort).toEqual([
      { field: "total", dir: "desc" },
      { field: "fullName", dir: "asc" },
    ]);
    expect(q.filter).toEqual({ facultyId: ["a", "b"] });
    expect(q.q).toBe("Ali");
    expect(() => parseListQuery(new URLSearchParams("sort=password"), opts)).toThrow(ValidationError);
    expect(() => parseListQuery(new URLSearchParams("filter[role]=x"), opts)).toThrow(ValidationError);
    expect(() => parseListQuery(new URLSearchParams("page=0"), opts)).toThrow(ValidationError);
    expect(() => parseListQuery(new URLSearchParams("format=csv"), opts)).toThrow(ValidationError);
    expect(parseListQuery(new URLSearchParams("format=csv"), { ...opts, allowCsv: true }).format).toBe("csv");
  });
});

describe("lock", () => {
  it("version majburiy, mos kelmasa 409", () => {
    expect(() => assertVersion(undefined, { version: 1 })).toThrow(ValidationError);
    expect(() => assertVersion(2, { version: 3 })).toThrow(ConflictError);
    expect(() => assertVersion("3", { version: 3 })).not.toThrow();
    expect(versionFromIfMatch(req("/x", { headers: { "if-match": 'W/"7"' } }))).toBe(7);
  });
});

describe("redact", () => {
  it("token/parol/PINFL yashiriladi", () => {
    const s = redactSecrets('token=abc123 "client_secret":"zzz" pinfl 12345678901234 Bearer eyJ.x.y');
    expect(s).not.toMatch(/abc123|zzz|12345678901234|eyJ\.x\.y/);
    expect(safePath(req("/api/v1/public/surveys/tok123/answers"))).toBe("/api/v1/public/surveys/:token/answers");
  });
});
