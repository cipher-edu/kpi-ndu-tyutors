/**
 * B2 · Sozlamalar yozish API'lari (`src/server/settings/write.ts` + route'lar) va `/users/:id/roles` ruxsatlari.
 *  - PUT /settings/feature-flags/:key — RBAC, optimistik versiya (eskirgan → 409), audit;
 *  - PUT /settings/integrations/:key — sir faqat shifrlangan, javob/auditda faqat `hint`;
 *  - POST /settings/integrations/:key/test — hemis_api limitator orqali (mock), OAuth — tashqi so'rovsiz;
 *  - POST/DELETE /users/:id/roles — ruxsat.
 * Xotiradagi PGlite (`.data/pglite` ochilmaydi). Barcha qiymatlar sintetik.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../api/_db")).createTestDb());
const versionInfo = vi.fn(async () => ({ version: "test" }));
vi.mock("@/server/sync/source", () => ({ createHemisDataSource: () => ({ versionInfo, listPage: vi.fn() }) }));

import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { configureActorResolver, type HttpActor } from "@/server/http";
import { clearSettingsCache, isFeatureEnabled, listFeatureFlags } from "@/server/settings";
import { clearIntegrationCheckCache } from "@/server/settings/write";
import { open } from "@/server/security/secret-box";
import * as flagRoute from "@/app/api/v1/settings/feature-flags/[key]/route";
import * as integRoute from "@/app/api/v1/settings/integrations/[key]/route";
import * as testRoute from "@/app/api/v1/settings/integrations/[key]/test/route";
import * as rolesRoute from "@/app/api/v1/users/[id]/roles/route";
import * as roleRoute from "@/app/api/v1/users/[id]/roles/[roleId]/route";
import { actors, ID, seed } from "../api/_seed";

const ORIGIN = "http://127.0.0.1:3200";
const FAKE = "fake-token-NOT-REAL-abcdef-9z8y";
let current: HttpActor | null = null;
const as = (a: unknown) => (current = a as HttpActor);
const ctx = <P extends Record<string, string>>(p: P) => ({ params: Promise.resolve(p) });
const req = (method: string, path: string, body?: unknown) =>
  new Request(`${ORIGIN}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", origin: ORIGIN } });

beforeAll(async () => {
  vi.stubEnv("APP_ORIGIN", ORIGIN);
  vi.stubEnv("SECRET_BOX_KEY", "test-only-secret-box-key-0123456789abcdef");
  vi.stubEnv("HEMIS_API_TOKEN", "");
  vi.stubEnv("HEMIS_API_BASE_URL", "https://hemis.example.test/rest");
  vi.stubEnv("HEMIS_OAUTH_EMPLOYEE_CLIENT_ID", "");
  vi.stubEnv("HEMIS_OAUTH_EMPLOYEE_CLIENT_SECRET", "");
  vi.stubEnv("HEMIS_EMPLOYEE_PORTAL_URL", "https://hemis.example.test");
  await seed();
  configureActorResolver(async () => current);
});
afterAll(() => {
  configureActorResolver(null);
  vi.unstubAllEnvs();
});

describe("PUT /settings/feature-flags/:key", () => {
  const put = (key: string, body: unknown) => flagRoute.PUT(req("PUT", `/api/v1/settings/feature-flags/${key}`, body), ctx({ key }));

  it("yozuv yo'q → version 0 bilan yaratiladi; yangi versiya qaytadi; eskirgan versiya → 409", async () => {
    as(actors.admin);
    const r1 = await put("export.pdf", { enabled: true, version: 0 });
    expect(r1.status).toBe(200);
    const d1 = (await r1.json()).data;
    expect(d1).toMatchObject({ key: "export.pdf", enabled: true });
    expect(d1.version).toBeGreaterThan(0);
    clearSettingsCache();
    expect(await isFeatureEnabled("export.pdf")).toBe(true);
    // listFeatureFlags versiyasi bilan bir xil
    expect((await listFeatureFlags()).find((f) => f.key === "export.pdf")?.version).toBe(d1.version);

    const r2 = await put("export.pdf", { enabled: false, version: d1.version });
    expect(r2.status).toBe(200);
    const d2 = (await r2.json()).data;
    expect(d2.version).toBeGreaterThan(d1.version);

    // eski versiya bilan → 409, qiymat o'zgarmaydi
    const r3 = await put("export.pdf", { enabled: true, version: d1.version });
    expect(r3.status).toBe(409);
    const e3 = await r3.json();
    expect(e3.error.code).toBe("CONFLICT");
    // yozuv mavjud, lekin version 0 → 409
    expect((await put("export.pdf", { enabled: true, version: 0 })).status).toBe(409);
    clearSettingsCache();
    expect(await isFeatureEnabled("export.pdf")).toBe(false);

    const audits = await db.select().from(s.auditLog).where(eq(s.auditLog.action, "settings.feature_flag"));
    expect(audits.length).toBe(2);
  });

  it("ruxsat: dekan/tyutor/rahbar 403; noma'lum kalit 404; versiyasiz 400; Origin'siz 403", async () => {
    for (const a of [actors.dean, actors.tutor, actors.leadership]) {
      as(a);
      expect((await put("export.excel", { enabled: true, version: 0 })).status).toBe(403);
    }
    as(actors.superadmin);
    expect((await put("no.such.flag", { enabled: true, version: 0 })).status).toBe(404);
    expect((await put("export.excel", { enabled: true })).status).toBe(400);
    const noOrigin = new Request(`${ORIGIN}/api/v1/settings/feature-flags/export.excel`, { method: "PUT", body: JSON.stringify({ enabled: true, version: 0 }), headers: { "content-type": "application/json" } });
    expect((await flagRoute.PUT(noOrigin, ctx({ key: "export.excel" }))).status).toBe(403);
  });
});

describe("PUT /settings/integrations/:key", () => {
  const put = (key: string, body: unknown) => integRoute.PUT(req("PUT", `/api/v1/settings/integrations/${key}`, body), ctx({ key }));

  it("superadmin: sir shifrlanadi (AAD bilan), javobda faqat hint; sir hech qayerda qaytmaydi", async () => {
    as(actors.superadmin);
    const res = await put("hemis_api", { secret: FAKE });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(FAKE);
    const data = JSON.parse(text).data;
    expect(data).toMatchObject({ key: "hemis_api", configured: true, source: "db", hint: "…9z8y", status: "unknown" });

    const [row] = await db.select().from(s.integrationSecrets).where(eq(s.integrationSecrets.key, "hemis.api_token"));
    expect(row.sealed.startsWith("v1:")).toBe(true);
    expect(row.sealed).not.toContain(FAKE);
    expect(open(row.sealed, "integration:hemis.api_token")).toBe(FAKE);
    expect(open(row.sealed, "integration:telegram.bot")).toBeNull(); // boshqa maydon AAD'si bilan ochilmaydi

    const audits = await db.select().from(s.auditLog).where(eq(s.auditLog.action, "integration.secret"));
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits[0])).not.toContain(FAKE);
    expect(JSON.stringify(audits[0])).not.toContain("9z8y");
  });

  it("admin (faqat o'qish) 403; noma'lum kalit 404; qisqa sir / ortiqcha maydon 400; clientId faqat OAuth", async () => {
    as(actors.admin);
    expect((await put("hemis_api", { secret: FAKE })).status).toBe(403);
    as(actors.superadmin);
    expect((await put("nope", { secret: FAKE })).status).toBe(404);
    expect((await put("hemis_api", { secret: "short" })).status).toBe(400);
    expect((await put("hemis_api", { secret: FAKE, extra: 1 })).status).toBe(400);
    expect((await put("hemis_api", { clientId: "abc" })).status).toBe(400);
    // OAuth: client secret'siz client_id → 400; secret'dan keyin → meta.client_id
    expect((await put("hemis_oauth_employee", { clientId: "client-01" })).status).toBe(400);
    expect((await put("hemis_oauth_employee", { secret: `${FAKE}-oauth` })).status).toBe(200);
    const r = await put("hemis_oauth_employee", { clientId: "client-01" });
    expect(r.status).toBe(200);
    expect((await r.json()).data.publicConfig).toEqual({ clientId: "client-01" });
  });
});

describe("POST /settings/integrations/:key/test", () => {
  const post = (key: string) => testRoute.POST(req("POST", `/api/v1/settings/integrations/${key}/test`), ctx({ key }));

  it("hemis_api: bitta version-info (mock limitator) → status ok, last_checked_at; 15 daq kesh", async () => {
    await db.insert(s.featureFlags).values({ key: "integration.hemis", enabled: true }).onConflictDoUpdate({ target: s.featureFlags.key, set: { enabled: true } });
    clearSettingsCache();
    clearIntegrationCheckCache();
    as(actors.admin);
    const r = await post("hemis_api");
    expect(r.status).toBe(200);
    const d = (await r.json()).data;
    expect(d.status).toBe("ok");
    expect(d.lastCheck.ok).toBe(true);
    expect(versionInfo).toHaveBeenCalledTimes(1);
    const [row] = await db.select().from(s.integrationSecrets).where(eq(s.integrationSecrets.key, "hemis.api_token"));
    expect(row.status).toBe("ok");
    expect(row.lastCheckedAt).not.toBeNull();
    // ikkinchi bosish — HEMIS'ga bormaydi
    expect((await post("hemis_api")).status).toBe(200);
    expect(versionInfo).toHaveBeenCalledTimes(1);
  });

  it("hemis_api: 401 → invalid (keshsiz yangi tekshiruv)", async () => {
    clearIntegrationCheckCache();
    versionInfo.mockRejectedValueOnce(Object.assign(new Error("HEMIS: UNAUTHORIZED"), { name: "HemisError", code: "UNAUTHORIZED" }));
    as(actors.superadmin);
    const d = (await (await post("hemis_api")).json()).data;
    expect(d.status).toBe("invalid");
    expect(d.lastCheck.message).toMatch(/yaroqsiz/);
  });

  it("OAuth — tashqi so'rovsiz konfiguratsiya tekshiruvi; telegram — sozlanmagan; tyutor 403", async () => {
    as(actors.admin);
    const calls = versionInfo.mock.calls.length;
    const d = (await (await post("hemis_oauth_employee")).json()).data;
    expect(d.lastCheck.ok).toBe(true);
    expect(d.lastCheck.message).toMatch(/so'rov yuborilmadi/);
    expect(versionInfo.mock.calls.length).toBe(calls);
    const st = (await (await post("hemis_oauth_student")).json()).data;
    expect(st.lastCheck.ok).toBe(false);
    const tg = (await (await post("telegram")).json()).data;
    expect(tg.lastCheck).toMatchObject({ ok: false, message: "Sozlanmagan" });
    as(actors.tutor);
    expect((await post("hemis_api")).status).toBe(403);
  });
});

describe("POST/DELETE /users/:id/roles — ruxsat", () => {
  const add = (id: string, body: unknown) => rolesRoute.POST(req("POST", `/api/v1/users/${id}/roles`, body), ctx({ id }));
  const del = (id: string, roleId: string) => roleRoute.DELETE(req("DELETE", `/api/v1/users/${id}/roles/${roleId}`), ctx({ id, roleId }));

  it("dekan/tyutor/rahbar 403; admin superadmin rolini bera olmaydi; superadmin beradi va olib tashlaydi", async () => {
    for (const a of [actors.dean, actors.tutor, actors.leadership]) {
      as(a);
      expect((await add(ID.U_LEAD, { role: "leadership", scopeKind: "global" })).status).toBe(403);
    }
    as(actors.admin);
    expect((await add(ID.U_LEAD, { role: "superadmin", scopeKind: "global" })).status).toBe(403);

    as(actors.superadmin);
    const r = await add(ID.U_LEAD, { role: "leadership", scopeKind: "global" });
    expect(r.status).toBe(201);
    const roleId = ((await r.json()).data.roles as { id: string; role: string }[]).find((x) => x.role === "leadership")!.id;
    expect((await add(ID.U_LEAD, { role: "leadership", scopeKind: "global" })).status).toBe(409);

    as(actors.dean);
    expect((await del(ID.U_LEAD, roleId)).status).toBe(403);
    as(actors.superadmin);
    const d = await del(ID.U_LEAD, roleId);
    expect(d.status).toBe(200);
    expect(((await d.json()).data.roles as { role: string }[]).some((x) => x.role === "leadership")).toBe(false);
  });
});
