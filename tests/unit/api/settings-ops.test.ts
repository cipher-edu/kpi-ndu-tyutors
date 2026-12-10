/**
 * I-39: `GET /api/v1/settings/hemis-requests` (+ `/settings/integrations/hemis-requests`) va `notify:hemis-429` (Telegram).
 * I-41: `POST /api/v1/sync/run` — faqat navbat (202), dedupe, ruxsat, flag, audit; so'rov ichida HEMIS/fetch YO'Q.
 * PGlite + B1 haqiqiy migratsiyasi. Hamma qiymatlar soxta (token/chat — sintetik).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_db")).createTestDb());

import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { configureActorResolver, type HttpActor } from "@/server/http";
import { PermanentJobError, type SqlExecutor } from "@/server/jobs";
import { clearRegistry, getJobDefinition, registeredKinds } from "@/server/jobs/registry";
import { DEFAULT_SCHEDULE } from "@/server/jobs/scheduler";
import { runOnce } from "@/server/jobs/worker";
import { getHemisRequests } from "@/server/monitoring";
import { hemis429Text, loadTelegramConfig, registerNotifyJobs, runHemis429Alert, sendTelegram, HEMIS_429_ALERT_KIND, type FetchLike } from "@/server/notify";
import { clearSettingsCache } from "@/server/settings";
import * as hemisReqRoute from "@/app/api/v1/settings/hemis-requests/route";
import * as hemisReqAlias from "@/app/api/v1/settings/integrations/hemis-requests/route";
import * as syncRunRoute from "@/app/api/v1/sync/run/route";
import { actors, ID, seed } from "./_seed";

const ORIGIN = "http://127.0.0.1:3200";
const FAKE_TOKEN = "123456:FAKE-test-token-not-real";
let current: HttpActor | null = null;
const ctx = () => ({ params: Promise.resolve({}) });
const get = (path: string) => new Request(`${ORIGIN}${path}`);
const post = (path: string, body: unknown, origin: string | null = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...(origin ? { origin } : {}) } });
const exec = db as unknown as SqlExecutor;
const fetchSpy = vi.fn(async () => {
  throw new Error("HEMIS/tashqi fetch so'rov ichida chaqirilmasligi kerak");
});

beforeAll(async () => {
  vi.stubEnv("APP_ORIGIN", ORIGIN);
  vi.stubGlobal("fetch", fetchSpy);
  await seed();
  configureActorResolver(async () => current);
});
afterAll(() => {
  configureActorResolver(null);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setFlag(key: "integration.hemis" | "notify.telegram", enabled: boolean) {
  await db.insert(s.featureFlags).values({ key, enabled }).onConflictDoUpdate({ target: s.featureFlags.key, set: { enabled } });
  clearSettingsCache();
}

describe("I-39 GET /settings/hemis-requests", () => {
  const NOW = new Date("2026-12-11T10:05:30.000Z");
  beforeAll(async () => {
    const at = (iso: string) => new Date(iso);
    await db.insert(s.hemisRequestLog).values([
      // 10:03 — 3 so'rov bir soniyada (peak 3), bittasi 429
      { at: at("2026-12-11T10:03:10.100Z"), bucket: "backend", method: "GET", endpoint: "/v1/data/student-list?page=1", status: 200, durationMs: 100 },
      { at: at("2026-12-11T10:03:10.500Z"), bucket: "backend", method: "GET", endpoint: "/v1/data/student-list?page=2", status: 200, durationMs: 300 },
      { at: at("2026-12-11T10:03:10.900Z"), bucket: "backend", method: "GET", endpoint: "/v1/data/student-list?page=3", status: 429, durationMs: 50, rateLimited: true, errorCode: "RATE_LIMITED" },
      // 10:05 — oxirgi daqiqada 2 ta: 5xx va timeout (status null)
      { at: at("2026-12-11T10:05:00.000Z"), bucket: "backend", method: "GET", endpoint: "/v1/data/group-list", status: 502, durationMs: 900, errorCode: "UPSTREAM" },
      { at: at("2026-12-11T10:05:20.000Z"), bucket: "tutor_api", method: "GET", endpoint: "/v1/tutor/profile/index", status: null, durationMs: 30000, errorCode: "TIMEOUT" },
      // oynadan tashqarida
      { at: at("2026-12-11T08:00:00.000Z"), bucket: "backend", method: "GET", endpoint: "/v1/data/old", status: 200, durationMs: 10 },
    ]);
    await db.insert(s.hemisRateState).values({
      bucket: "hemis",
      pausedUntil: new Date("2026-12-11T10:06:10.900Z"),
      pauseReason: "429",
      last429At: new Date("2026-12-11T10:03:10.900Z"),
    });
  });

  it("agregat: daqiqalar (bo'sh = 0), peak/current rps, top (query'siz), circuit open, oxirgi 429", async () => {
    const r = await getHemisRequests(actors.admin, { minutes: 5 }, { now: NOW });
    expect(r.windowMinutes).toBe(5);
    expect(r.perMinute.map((m) => m.at)).toEqual([
      "2026-12-11T10:01:00.000Z",
      "2026-12-11T10:02:00.000Z",
      "2026-12-11T10:03:00.000Z",
      "2026-12-11T10:04:00.000Z",
      "2026-12-11T10:05:00.000Z",
    ]);
    expect(r.perMinute[2]).toMatchObject({ total: 3, rate429: 1, errors5xx: 0 });
    expect(r.perMinute[3]).toMatchObject({ total: 0, rate429: 0, errors5xx: 0 });
    expect(r.perMinute[4]).toMatchObject({ total: 2, rate429: 0, errors5xx: 2 });
    expect(r.peakRps).toBe(3);
    expect(r.currentRps).toBe(0.03); // 2 / 60
    expect(r).toMatchObject({ limitRps: 2, maxConcurrency: 1, circuit: "open", pauseReason: "429", last429At: "2026-12-11T10:03:10.900Z" });
    expect(r.pausedUntil).toBe("2026-12-11T10:06:10.900Z");
    expect(r.top[0]).toEqual({ path: "/v1/data/student-list", count: 3, avgMs: 150, rate429: 1 });
    expect(r.top.some((t) => t.path.includes("?"))).toBe(false);
    expect(r.top.some((t) => t.path === "/v1/data/old")).toBe(false);
  });

  it("pauza tugagach circuit closed; HEMIS_MAX_RPS env (≤ 8) aks etadi", async () => {
    vi.stubEnv("HEMIS_MAX_RPS", "50");
    const r = await getHemisRequests(actors.admin, {}, { now: new Date("2026-12-11T10:30:00.000Z") });
    vi.stubEnv("HEMIS_MAX_RPS", "");
    expect(r).toMatchObject({ circuit: "closed", pausedUntil: null, pauseReason: null, limitRps: 8, windowMinutes: 60 });
    expect(r.perMinute).toHaveLength(60);
  });

  it("route: admin 200 + no-store; alias yo'li; tyutor/dekan 403; noto'g'ri minutes 400; fetch chaqirilmaydi", async () => {
    current = actors.admin as unknown as HttpActor;
    const res = await hemisReqRoute.GET(get("/api/v1/settings/hemis-requests?minutes=10"), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store, private");
    const body = await res.json();
    expect(body.data.windowMinutes).toBe(10);
    expect(body.data.perMinute).toHaveLength(10);
    const alias = await hemisReqAlias.GET(get("/api/v1/settings/integrations/hemis-requests"), ctx());
    expect(alias.status).toBe(200);
    expect((await alias.json()).data.windowMinutes).toBe(60);
    expect((await hemisReqRoute.GET(get("/api/v1/settings/hemis-requests?minutes=1"), ctx())).status).toBe(400);
    expect((await hemisReqRoute.GET(get("/api/v1/settings/hemis-requests?minutes=abc"), ctx())).status).toBe(400);
    for (const a of [actors.tutor, actors.dean, actors.leadership]) {
      current = a as unknown as HttpActor;
      expect((await hemisReqRoute.GET(get("/api/v1/settings/hemis-requests"), ctx())).status).toBe(403);
    }
    current = null;
    expect((await hemisReqRoute.GET(get("/api/v1/settings/hemis-requests"), ctx())).status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("I-41 POST /sync/run", () => {
  beforeEach(async () => {
    await db.execute(sql`delete from jobs`);
  });

  it("flag o'chiq → 403 feature_disabled, navbatga hech narsa qo'yilmaydi", async () => {
    await setFlag("integration.hemis", false);
    current = actors.admin as unknown as HttpActor;
    const r = await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "students", mode: "incremental" }), ctx());
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatchObject({ code: "FORBIDDEN", reason: "feature_disabled" });
    expect((await db.select().from(s.jobs)).length).toBe(0);
  });

  it("202 {jobId}; ish navbatda (queued, trigger manual, triggeredBy); qayta bosish — dedupe (o'sha jobId); audit; fetch yo'q", async () => {
    await setFlag("integration.hemis", true);
    current = actors.admin as unknown as HttpActor;
    const r1 = await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "students", mode: "full" }), ctx());
    expect(r1.status).toBe(202);
    expect(r1.headers.get("cache-control")).toBe("no-store, private");
    const b1 = (await r1.json()).data;
    expect(b1).toMatchObject({ deduped: false });
    expect(b1.jobId).toMatch(/^[0-9a-f-]{36}$/);
    const rows = await db.select().from(s.jobs);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: b1.jobId, kind: "sync:students", status: "queued", dedupeKey: "sync:students" });
    expect(rows[0].payload).toEqual({ mode: "full", trigger: "manual", triggeredBy: ID.U_ADMIN });

    const r2 = await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "students", mode: "full" }), ctx());
    expect(r2.status).toBe(202);
    expect((await r2.json()).data).toEqual({ jobId: b1.jobId, deduped: true });
    expect(await db.select().from(s.jobs)).toHaveLength(1);

    const r3 = await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "all" }), ctx());
    expect(r3.status).toBe(202);
    const all = await db.select().from(s.jobs);
    expect(all.map((j) => j.kind).sort()).toEqual(["sync:all", "sync:students"]);
    expect(all.find((j) => j.kind === "sync:all")?.payload).toMatchObject({ mode: "incremental", trigger: "manual" });

    const audits = await db.select().from(s.auditLog).where(sql`action = 'sync.run.manual'`);
    expect(audits.length).toBe(3);
    expect(audits[0]).toMatchObject({ entity: "job", actorUserId: ID.U_ADMIN });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("ruxsat: dekan/tyutor/rahbariyat 403, sessiyasiz 401; validatsiya 400; Origin yo'q 403", async () => {
    await setFlag("integration.hemis", true);
    for (const a of [actors.dean, actors.tutor, actors.leadership]) {
      current = a as unknown as HttpActor;
      expect((await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "groups", mode: "full" }), ctx())).status).toBe(403);
    }
    current = null;
    expect((await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "groups", mode: "full" }), ctx())).status).toBe(401);
    current = actors.superadmin as unknown as HttpActor;
    const bad = await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "passwords", mode: "full" }), ctx());
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.fields).toHaveProperty("resource");
    expect((await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "groups", mode: "turbo" }), ctx())).status).toBe(400);
    expect((await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "groups", extra: 1 }), ctx())).status).toBe(400);
    expect((await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "groups" }, null), ctx())).status).toBe(403);
    expect(await db.select().from(s.jobs)).toHaveLength(0);
    const ok = await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "groups" }), ctx());
    expect(ok.status).toBe(202);
  });
});

describe("I-39 notify:hemis-429 (Telegram)", () => {
  const T0 = new Date("2026-12-11T12:00:00.000Z");
  const cfg = { token: FAKE_TOKEN, chatId: "-1001234567890" };
  const okFetch = () => vi.fn<FetchLike>(async () => ({ ok: true, status: 200 }));
  const failOf = async (p: Promise<void>) => {
    try {
      await p;
    } catch (e) {
      return e as Error & { retryable?: boolean };
    }
    throw new Error("rad etilishi kutilgan edi");
  };

  beforeEach(async () => {
    await db.execute(sql`delete from jobs`);
    await db.execute(sql`delete from hemis_request_log`);
    await db.execute(sql`delete from hemis_rate_state`);
    await db.execute(sql`delete from integration_secrets`);
  });

  const set429 = (at: Date, pausedUntil: Date | null = new Date(at.getTime() + 60_000)) =>
    db
      .insert(s.hemisRateState)
      .values({ bucket: "hemis", last429At: at, pausedUntil, pauseReason: "429" })
      .onConflictDoUpdate({ target: s.hemisRateState.bucket, set: { last429At: at, pausedUntil } });
  const markSent = (result: Record<string, unknown>) =>
    db.execute(sql`insert into jobs (kind, status, result, finished_at) values (${HEMIS_429_ALERT_KIND}, 'done', ${JSON.stringify(result)}::jsonb, now())`);

  it("429 yo'q → no_429; eski 429 → stale; Telegram sozlanmagan → not_configured (fetch yo'q)", async () => {
    const f = okFetch();
    expect(await runHemis429Alert({ db: exec, now: () => T0, fetch: f, loadConfig: async () => cfg })).toEqual({ status: "no_429" });
    await set429(new Date(T0.getTime() - 31 * 60_000));
    expect((await runHemis429Alert({ db: exec, now: () => T0, fetch: f, loadConfig: async () => cfg })).status).toBe("stale");
    await set429(new Date(T0.getTime() - 10_000));
    expect((await runHemis429Alert({ db: exec, now: () => T0, fetch: f })).status).toBe("not_configured");
    expect(f).not.toHaveBeenCalled();
  });

  it("yangi 429 → bitta xabar (token faqat URL'da, matnda yo'q); takror → already_notified; cooldown; cooldown'dan keyin yangisi", async () => {
    const last = new Date(T0.getTime() - 20_000);
    await set429(last);
    await db.insert(s.hemisRequestLog).values([
      { at: last, bucket: "backend", method: "GET", endpoint: "/v1/data/student-list", status: 429, durationMs: 5, rateLimited: true },
      { at: new Date(last.getTime() - 1000), bucket: "backend", method: "GET", endpoint: "/v1/data/student-list", status: 429, durationMs: 5, rateLimited: true },
    ]);
    const f = okFetch();
    const r = await runHemis429Alert({ db: exec, now: () => T0, fetch: f, loadConfig: async () => cfg });
    expect(r).toEqual({ status: "sent", notified429At: last.toISOString(), notifiedAt: T0.toISOString(), count: 2 });
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe(`https://api.telegram.org/bot${FAKE_TOKEN}/sendMessage`);
    const body = JSON.parse(String(init.body));
    expect(body.chat_id).toBe(cfg.chatId);
    expect(body.parse_mode).toBeUndefined();
    expect(body.text).toContain("HEMIS 429");
    expect(body.text).toContain("2026-12-11 16:59:40 (Toshkent)"); // 11:59:40Z + 5 soat
    expect(body.text).toContain("429 soni: 2");
    expect(body.text).not.toContain(FAKE_TOKEN);
    expect(JSON.stringify(r)).not.toContain(FAKE_TOKEN);

    await markSent(r);
    expect((await runHemis429Alert({ db: exec, now: () => T0, fetch: f, loadConfig: async () => cfg })).status).toBe("already_notified");

    const newer = new Date(T0.getTime() + 5 * 60_000);
    await set429(newer);
    expect((await runHemis429Alert({ db: exec, now: () => new Date(newer.getTime() + 1000), fetch: f, loadConfig: async () => cfg })).status).toBe("cooldown");
    const later = new Date(T0.getTime() + 16 * 60_000);
    const r2 = await runHemis429Alert({ db: exec, now: () => later, fetch: f, loadConfig: async () => cfg });
    expect(r2).toMatchObject({ status: "sent", notified429At: newer.toISOString() });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("sendTelegram: 401 → PermanentJobError; 5xx/429/tarmoq → qayta urinish mumkin; xatoda token yo'q", async () => {
    const res = (status: number) => async () => ({ ok: false, status });
    await expect(sendTelegram(cfg, "x", res(401))).rejects.toBeInstanceOf(PermanentJobError);
    for (const st of [429, 502]) {
      const e = await failOf(sendTelegram(cfg, "x", res(st)));
      expect(e).not.toBeInstanceOf(PermanentJobError);
      expect(e.retryable).toBe(true);
    }
    const net = await failOf(
      sendTelegram(cfg, "x", async (u: string) => {
        throw new Error(`connect failed ${u}`);
      }),
    );
    expect(net.message).toBe("Telegram: tarmoq xatosi");
    expect(String(net.stack)).not.toContain(FAKE_TOKEN);
  });

  it("loadTelegramConfig: integration_secrets['telegram.bot'] (sealed + meta.chat_id); chat_id yo'q → null", async () => {
    expect(await loadTelegramConfig(exec)).toBeNull();
    const sealed = `plain:${Buffer.from(FAKE_TOKEN).toString("base64url")}`;
    await db.insert(s.integrationSecrets).values({ key: "telegram.bot", sealed, meta: {} });
    expect(await loadTelegramConfig(exec)).toBeNull();
    await db.execute(sql`update integration_secrets set meta = '{"chat_id": -1001234567890}'::jsonb where key = 'telegram.bot'`);
    expect(await loadTelegramConfig(exec)).toEqual({ token: FAKE_TOKEN, chatId: "-1001234567890" });
  });

  it("job: scheduler'da (har 2 daq), flag notify.telegram o'chiq → worker skipped (Telegram'ga yuborilmaydi)", async () => {
    expect(DEFAULT_SCHEDULE).toContainEqual({ kind: "notify:hemis-429", cron: "*/2 * * * *" });
    clearRegistry();
    registerNotifyJobs();
    expect(getJobDefinition(HEMIS_429_ALERT_KIND)).toMatchObject({ flag: "notify.telegram", owner: "B3" });
    await db.execute(sql`insert into jobs (kind, status) values (${HEMIS_429_ALERT_KIND}, 'queued')`);
    const r = await runOnce({ db: exec, workerId: "t1", signal: new AbortController().signal, isFlagEnabled: async () => false, log: () => undefined });
    expect(r?.outcome).toBe("skipped");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("worker registerAll: B1 sync:* va notify:hemis-429 ro'yxatda (I-41 navbatdagi ish bajariladi)", async () => {
    // notify allaqachon oldingi testda ro'yxatda (registerNotifyJobs idempotent) — registry tozalanmaydi
    const { registerAll } = await import("@/server/jobs/handlers");
    await registerAll();
    const kinds = registeredKinds();
    expect(kinds).toEqual(expect.arrayContaining(["sync:students", "sync:groups", "sync:all", HEMIS_429_ALERT_KIND]));
    expect(getJobDefinition("sync:students")).toMatchObject({ flag: "integration.hemis" });
  });

  it("xabar matni: pauza tugagan bo'lsa shuni aytadi", () => {
    const t = hemis429Text({ last429At: T0, pausedUntil: new Date(T0.getTime() - 1), count: 1, now: T0 });
    expect(t).toContain("pauza tugagan");
    expect(t).toContain("2026-12-11 17:00:00");
  });
});
