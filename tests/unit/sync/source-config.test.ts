/**
 * B1 — I-37 / D-69 (1): sinxron manbasi token va base URL'ni B2 `getDataConfig()` dan oladi
 * (DB `integration_secrets['hemis.api_token']` > env `HEMIS_API_TOKEN`, D-05). Barcha qiymatlar SOXTA.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_syncdb")).createSyncTestDb());

import { db } from "@/db/client";
import { integrationSecrets } from "@/db/schema/auth";
import { createHemisLimiter } from "@/server/hemis/limiter";
import { seal } from "@/server/security/secret-box";
import { createHemisDataSource } from "@/server/sync";
import { backendPage, jsonResponse } from "./_syncdb";

const BASE = "https://hemis.example.test/rest";
let n = 0;

function capture() {
  const calls: { url: string; auth: string | null }[] = [];
  const fetchImpl = (async (input: URL | RequestInfo, init?: RequestInit) => {
    calls.push({ url: String(input), auth: new Headers(init?.headers).get("authorization") });
    return jsonResponse(backendPage([{ id: 1 }], 1, 2));
  }) as typeof fetch;
  const deps = { fetchImpl, limiter: createHemisLimiter({ key: `src-cfg-${++n}`, maxRps: 50, maxConcurrency: 1 }), sleep: async () => undefined };
  return { calls, deps };
}

beforeEach(() => {
  vi.stubEnv("SECRET_BOX_KEY", "fake-secret-box-key-for-tests-only-0123456789");
  vi.stubEnv("HEMIS_API_BASE_URL", `${BASE}/`);
  vi.stubEnv("HEMIS_API_TOKEN", "env-fake-token");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await db.delete(integrationSecrets);
});
afterAll(() => vi.unstubAllEnvs());

describe("sync source ← getDataConfig (I-37)", () => {
  it("Sozlamalar'da saqlangan token (DB) env'dan ustun", async () => {
    await db.insert(integrationSecrets).values({ key: "hemis.api_token", sealed: seal("db-fake-token", "integration:hemis.api_token") });
    const { calls, deps } = capture();
    const src = createHemisDataSource({ deps });
    await src.listPage("group-list", {}, 1);
    expect(calls).toHaveLength(1);
    expect(calls[0].auth).toBe("Bearer db-fake-token");
    expect(calls[0].url.startsWith(`${BASE}/v1/data/group-list?`)).toBe(true);
  });

  it("DB'da sir yo'q → env token", async () => {
    const { calls, deps } = capture();
    await createHemisDataSource({ deps }).versionInfo();
    expect(calls[0].auth).toBe("Bearer env-fake-token");
  });

  it("token hech qayerda yo'q → CONFIG, HEMIS chaqirilmaydi", async () => {
    vi.stubEnv("HEMIS_API_TOKEN", "");
    const { calls, deps } = capture();
    await expect(createHemisDataSource({ deps }).listPage("group-list", {}, 1)).rejects.toMatchObject({ code: "CONFIG" });
    expect(calls).toHaveLength(0);
  });

  it("base URL yo'q → CONFIG", async () => {
    vi.stubEnv("HEMIS_API_BASE_URL", "");
    const { calls, deps } = capture();
    await expect(createHemisDataSource({ deps }).versionInfo()).rejects.toMatchObject({ code: "CONFIG" });
    expect(calls).toHaveLength(0);
  });

  it("konfiguratsiya bitta manba (run) uchun bir marta o'qiladi; xato keshlanmaydi", async () => {
    const loadConfig = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("cfg"), { code: "CONFIG" }))
      .mockResolvedValue({ baseUrl: BASE, token: "loaded-fake-token" });
    const { calls, deps } = capture();
    const src = createHemisDataSource({ deps, loadConfig });
    await expect(src.versionInfo()).rejects.toMatchObject({ code: "CONFIG" });
    await src.listPage("group-list", {}, 1);
    await src.listPage("group-list", {}, 2);
    expect(loadConfig).toHaveBeenCalledTimes(2);
    expect(calls.map((c) => c.auth)).toEqual(["Bearer loaded-fake-token", "Bearer loaded-fake-token"]);
  });

  it("aniq berilgan baseUrl+token (testlar) — getDataConfig chaqirilmaydi", async () => {
    const loadConfig = vi.fn();
    const { calls, deps } = capture();
    await createHemisDataSource({ baseUrl: BASE, token: "explicit-fake-token", deps, loadConfig }).versionInfo();
    expect(loadConfig).not.toHaveBeenCalled();
    expect(calls[0].auth).toBe("Bearer explicit-fake-token");
  });

  it("source.ts process.env tokenini o'zi o'qimaydi", async () => {
    const { readFileSync } = await import("node:fs");
    const text = readFileSync("src/server/sync/source.ts", "utf8");
    expect(text).not.toMatch(/process\.env\.[A-Z_]+/);
  });
});
