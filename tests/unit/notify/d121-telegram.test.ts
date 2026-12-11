/**
 * D-121 · Telegram bildirishnomalari va monitoring: deep-link token, webhook secret, outbox + rate limit, notify(),
 * monitoring bostirish. Telegram — FAQAT mock fetch (real api.telegram.org'ga so'rov yo'q). Sintetik ma'lumot.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../api/_db")).createTestDb());

import { eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { integrationSecrets, users } from "@/db/schema/auth";
import { featureFlags } from "@/db/schema/settings";
import { notifyOutbox, userTelegram } from "@/db/schema/notify";
import { seal } from "@/server/security/secret-box";
import { clearSettingsCache } from "@/server/settings";
import { botStatusOf, configureTelegramFetch, deepLink, loadBotConfig, verifyWebhookSecret, webhookSecret, type TgFetch } from "@/server/notify/bot";
import { consumeLinkToken, issueLinkToken, LINK_TOKEN_RE } from "@/server/notify/link";
import { handleTelegramUpdate } from "@/server/notify/webhook";
import { backoffMs, dispatchOutbox, enqueueOutbox, RateGate, sendWindowOpen } from "@/server/notify/outbox";
import { notify } from "@/server/notify/notify";
import { renderNotification, telegramText } from "@/server/notify/types";
import { consecutiveFailures, raiseAlert, shouldNotify, SUPPRESS_MS } from "@/server/notify/monitor";
import { countSince, record5xx, resetCounters } from "@/server/notify/counters";

const KEY = "k".repeat(40);
const TOKEN = "123456:TEST-not-a-real-token";
let userId: string;
const calls: { url: string; body: Record<string, unknown> }[] = [];
let respond: (method: string) => { ok: boolean; status: number; json: () => Promise<unknown> } = () => ({ ok: true, status: 200, json: async () => ({ ok: true, result: {} }) });

const mockFetch: TgFetch = async (url, init) => {
  expect(url.startsWith("https://api.telegram.org/bot")).toBe(true);
  calls.push({ url, body: JSON.parse(String(init.body)) });
  return respond(url.split("/").pop()!);
};

async function configureBot(meta: Record<string, unknown> = { bot_username: "tyutor_test_bot" }) {
  await db
    .insert(integrationSecrets)
    .values({ key: "telegram.bot", sealed: seal(TOKEN, "integration:telegram.bot"), meta })
    .onConflictDoUpdate({ target: integrationSecrets.key, set: { sealed: seal(TOKEN, "integration:telegram.bot"), meta } });
}

beforeAll(async () => {
  vi.stubEnv("SECRET_BOX_KEY", KEY);
  const [u] = await db.insert(users).values({ login: "tutor_d121", name: "Sinov Tyutor", status: "active" }).returning();
  userId = u.id;
});
beforeEach(() => {
  vi.stubEnv("SECRET_BOX_KEY", KEY);
  calls.length = 0;
  configureTelegramFetch(mockFetch);
  respond = () => ({ ok: true, status: 200, json: async () => ({ ok: true, result: {} }) });
});
afterEach(() => configureTelegramFetch(null));

describe("bot sozlanmagan holat", () => {
  it("token yo'q → aniq 'Telegram sozlanmagan', havola berilmaydi, navbat yuborilmaydi", async () => {
    await db.delete(integrationSecrets).where(eq(integrationSecrets.key, "telegram.bot"));
    expect(await loadBotConfig(db)).toBeNull();
    const st = botStatusOf(null);
    expect(st.configured).toBe(false);
    expect(st.message).toContain("Telegram sozlanmagan");
    const r = await issueLinkToken(userId);
    expect(r.status).toBe("not_configured");
    expect((await dispatchOutbox({ db })).status).toBe("not_configured");
    expect(calls).toHaveLength(0);
  });
});

describe("deep-link token", () => {
  it("bir martalik, 15 daqiqa, DB'da faqat hash; /start bog'laydi, /stop uzadi", async () => {
    await configureBot();
    const now = new Date("2026-12-11T08:00:00Z");
    const r = await issueLinkToken(userId, now);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    const token = new URL(r.url).searchParams.get("start")!;
    expect(r.url).toBe(deepLink("tyutor_test_bot", token));
    expect(token).toMatch(LINK_TOKEN_RE);
    const rows = (await db.execute(sql`select token_hash from telegram_link_tokens`)) as unknown as { rows: { token_hash: string }[] };
    expect(JSON.stringify(rows.rows)).not.toContain(token);

    expect((await consumeLinkToken(token, "555", new Date(now.getTime() + 16 * 60_000))).status).toBe("expired");
    const ok = await consumeLinkToken(token, "555", new Date(now.getTime() + 60_000));
    expect(ok.status).toBe("linked");
    expect((await consumeLinkToken(token, "555", new Date(now.getTime() + 61_000))).status).toBe("used");
    expect((await consumeLinkToken("bad", "555")).status).toBe("invalid");
    const [link] = await db.select().from(userTelegram).where(eq(userTelegram.userId, userId));
    expect(link.chatId).toBe("555");

    const reply = await handleTelegramUpdate({ message: { chat: { id: 555, type: "private" }, text: "/stop" } });
    expect(reply?.text).toContain("uzildi");
    expect(await db.select().from(userTelegram).where(eq(userTelegram.userId, userId))).toHaveLength(0);
    // guruh chatlari e'tiborsiz
    expect(await handleTelegramUpdate({ message: { chat: { id: -1, type: "group" }, text: "/start x" } })).toBeNull();
  });

  it("webhook orqali /start <token>", async () => {
    await configureBot();
    const r = await issueLinkToken(userId);
    if (r.status !== "ok") throw new Error("link");
    const token = new URL(r.url).searchParams.get("start")!;
    const reply = await handleTelegramUpdate({ message: { chat: { id: 777, type: "private" }, text: `/start ${token}` } });
    expect(reply).toMatchObject({ method: "sendMessage", chat_id: "777" });
    expect(reply?.text).toContain("bog'landi");
  });
});

describe("webhook secret", () => {
  it("HMAC(token), timing-safe; noto'g'ri/yo'q sarlavha rad", () => {
    const s = webhookSecret(TOKEN);
    expect(s).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(s).not.toContain(TOKEN);
    expect(verifyWebhookSecret(s, TOKEN)).toBe(true);
    expect(verifyWebhookSecret(`${s.slice(0, -1)}x`, TOKEN)).toBe(false);
    expect(verifyWebhookSecret(null, TOKEN)).toBe(false);
    expect(verifyWebhookSecret(s, "other:token")).toBe(false);
  });
});

describe("rate limit va yuborish oynasi", () => {
  it("umumiy 30/s, chatga 1/s", () => {
    const g = new RateGate();
    const t = 1_000_000;
    for (let i = 0; i < 30; i++) {
      expect(g.waitFor(`c${i}`, t)).toBe(0);
      g.record(`c${i}`, t);
    }
    expect(g.waitFor("c99", t + 10)).toBe(990);
    expect(g.waitFor("c99", t + 1000)).toBe(0);
    const h = new RateGate();
    h.record("a", t);
    expect(h.waitFor("a", t + 200)).toBe(800);
    expect(h.waitFor("b", t + 200)).toBe(0);
  });

  it("oyna: 00–06 va 08–20 Toshkent", () => {
    expect(sendWindowOpen(new Date("2026-12-11T04:00:00Z"))).toBe(true); // 09:00
    expect(sendWindowOpen(new Date("2026-12-11T16:00:00Z"))).toBe(false); // 21:00
    expect(sendWindowOpen(new Date("2026-12-11T20:00:00Z"))).toBe(true); // 01:00
    expect(sendWindowOpen(new Date("2026-12-11T01:30:00Z"))).toBe(false); // 06:30
  });

  it("backoff eksponensial, ≤ 1 soat", () => {
    expect(backoffMs(1)).toBe(30_000);
    expect(backoffMs(3)).toBe(120_000);
    expect(backoffMs(20)).toBe(3600_000);
  });
});

describe("outbox dispatch (mock fetch)", () => {
  const day = () => new Date("2026-12-11T05:00:00Z"); // 10:00 Toshkent
  beforeEach(async () => {
    await configureBot();
    await db.delete(notifyOutbox);
  });

  it("yuboradi, dedupe, oyna yopiq → urgent'dan boshqasi kutadi", async () => {
    expect(await enqueueOutbox(db, { chatId: "1", type: "t", text: "salom", dedupeKey: "d1" }, day())).toBe(true);
    expect(await enqueueOutbox(db, { chatId: "1", type: "t", text: "salom", dedupeKey: "d1" }, day())).toBe(false);
    const r = await dispatchOutbox({ db, now: day, sleep: async () => undefined, gate: new RateGate() });
    expect(r.sent).toBe(1);
    expect(calls[0].body).toMatchObject({ chat_id: "1", text: "salom" });

    const night = () => new Date("2026-12-11T16:30:00Z"); // 21:30
    await enqueueOutbox(db, { chatId: "2", type: "t", text: "kech" }, night());
    await enqueueOutbox(db, { chatId: "3", type: "t", text: "shoshilinch", urgent: true }, night());
    const r2 = await dispatchOutbox({ db, now: night, sleep: async () => undefined, gate: new RateGate() });
    expect(r2.sent).toBe(1);
    expect(calls.at(-1)!.body.text).toBe("shoshilinch");
  });

  it("429 → retry_after, 5xx → backoff va max'dan keyin failed, 403 → blocked", async () => {
    await db.insert(userTelegram).values({ userId, chatId: "900" }).onConflictDoUpdate({ target: userTelegram.userId, set: { chatId: "900", blocked: false } });
    await enqueueOutbox(db, { chatId: "429", type: "t", text: "a" }, day());
    await enqueueOutbox(db, { chatId: "500", type: "t", text: "b", maxAttempts: 2 }, day());
    await enqueueOutbox(db, { chatId: "900", type: "t", text: "c", userId }, day());
    respond = () => ({ ok: false, status: 200, json: async () => ({}) });
    const byChat: Record<string, number> = { "429": 429, "500": 502, "900": 403 };
    let lastChat = "";
    configureTelegramFetch(async (url, init) => {
      lastChat = String(JSON.parse(String(init.body)).chat_id);
      calls.push({ url, body: JSON.parse(String(init.body)) });
      const st = byChat[lastChat];
      return { ok: false, status: st, json: async () => (st === 429 ? { parameters: { retry_after: 7 } } : {}) };
    });
    const sleeps: number[] = [];
    const r = await dispatchOutbox({ db, now: day, sleep: async (ms) => void sleeps.push(ms), gate: new RateGate() });
    expect(r).toMatchObject({ retried: 2, failed: 1 });
    const rows = await db.select().from(notifyOutbox);
    const by = Object.fromEntries(rows.map((x) => [x.chatId, x]));
    expect(by["429"].status).toBe("queued");
    expect(by["429"].nextAttemptAt.getTime() - day().getTime()).toBe(7000);
    expect(by["500"].attempts).toBe(1);
    expect(by["500"].lastError).toBe("http_502");
    expect(by["900"]).toMatchObject({ status: "failed", lastError: "blocked" });
    const [link] = await db.select().from(userTelegram).where(eq(userTelegram.userId, userId));
    expect(link.blocked).toBe(true);
    // 500: ikkinchi urinish → failed
    const later = () => new Date(day().getTime() + 3600_000);
    await dispatchOutbox({ db, now: later, sleep: async () => undefined, gate: new RateGate() });
    const [b] = await db.select().from(notifyOutbox).where(eq(notifyOutbox.chatId, "500"));
    expect(b.status).toBe("failed");
    // xato kodida token yo'q
    expect(JSON.stringify(rows)).not.toContain(TOKEN);
  });

  it("muddati o'tgan xabar → skipped", async () => {
    await enqueueOutbox(db, { chatId: "5", type: "t", text: "x", expiresAt: new Date(day().getTime() - 1) }, new Date(day().getTime() - 10_000));
    const r = await dispatchOutbox({ db, now: day, sleep: async () => undefined, gate: new RateGate() });
    expect(r.skipped).toBe(1);
    expect(calls).toHaveLength(0);
  });
});

describe("notify()", () => {
  beforeEach(async () => {
    await configureBot();
    await db.delete(notifyOutbox);
    clearSettingsCache();
  });

  it("ilova ichida doim; Telegram — flag + bog'langan + sozlama; dedupe", async () => {
    await db.update(userTelegram).set({ blocked: false }).where(eq(userTelegram.userId, userId));
    await db.insert(userTelegram).values({ userId, chatId: "900" }).onConflictDoNothing();
    const r0 = await notify(userId, "visit.rejected", { visitId: "11111111-1111-4111-8111-111111111111", studentName: "Ali Valiyev", visitedAt: "2026-12-10T07:00:00Z", reason: "joy mos emas", passport: "AA1234567" });
    expect(r0).toMatchObject({ status: "ok", inApp: true, telegram: "flag_off" });
    await db.insert(featureFlags).values({ key: "notify.telegram", enabled: true }).onConflictDoUpdate({ target: featureFlags.key, set: { enabled: true } });
    clearSettingsCache();
    const r1 = await notify(userId, "visit.approved", { visitId: "22222222-2222-4222-8222-222222222222", studentName: "Ali Valiyev" });
    expect(r1).toMatchObject({ inApp: true, telegram: "queued" });
    const r2 = await notify(userId, "visit.approved", { visitId: "22222222-2222-4222-8222-222222222222", studentName: "Ali Valiyev" });
    expect(r2.status).toBe("duplicate");
    const [row] = await db.select().from(notifyOutbox);
    expect(row.text).toContain("Ali Valiyev");
    expect(row.text).not.toContain("AA1234567");
    expect(await notify("not-a-uuid", "visit.approved", {})).toMatchObject({ status: "invalid" });
  });

  it("shablon PII'siz", () => {
    const r = renderNotification("tutor.absent_daily", { count: 4, excused: 1, unexcused: 3, day: "2026-12-10", phone: "+998901234567" });
    const t = telegramText(r, "https://erp.example.uz");
    expect(t).toContain("Bugun 4 talabangiz darsga kelmadi");
    expect(t).not.toContain("998901234567");
    expect(t).toContain("https://erp.example.uz/me/students");
  });
});

describe("monitoring bostirish", () => {
  it("6 soat ichida takror yuborilmaydi", async () => {
    const t0 = new Date("2026-12-11T05:00:00Z");
    expect(shouldNotify(null, t0)).toBe(true);
    expect(shouldNotify(t0, new Date(t0.getTime() + SUPPRESS_MS - 1))).toBe(false);
    expect(shouldNotify(t0, new Date(t0.getTime() + SUPPRESS_MS))).toBe(true);

    const a = { kind: "hemis_auth", fingerprint: "hemis_auth:test", severity: "critical" as const, title: "HEMIS 401", body: null };
    expect((await raiseAlert(db, a, t0)).notify).toBe(true);
    expect((await raiseAlert(db, a, new Date(t0.getTime() + 3600_000))).notify).toBe(false);
    expect((await raiseAlert(db, a, new Date(t0.getTime() + SUPPRESS_MS + 1))).notify).toBe(true);
    const r = (await db.execute(sql`select occurrences, suppressed from monitoring_alerts where fingerprint = 'hemis_auth:test'`)) as unknown as { rows: { occurrences: number; suppressed: number }[] };
    expect(r.rows[0]).toMatchObject({ occurrences: 3, suppressed: 1 });
  });

  it("sinxron: ketma-ket 2 kun xato", () => {
    const now = new Date("2026-12-11T03:00:00Z"); // 08:00 Toshkent
    const rows = [
      { resource: "students", day: "2026-12-11", failed: true, ok: false },
      { resource: "students", day: "2026-12-10", failed: true, ok: false },
      { resource: "gpa", day: "2026-12-11", failed: true, ok: false },
      { resource: "gpa", day: "2026-12-10", failed: false, ok: true },
    ];
    expect(consecutiveFailures(rows, now)).toEqual(["students"]);
  });

  it("5xx hisoblagich", () => {
    resetCounters();
    const t = Date.now();
    for (let i = 0; i < 3; i++) record5xx(t - i * 1000);
    record5xx(t - 20 * 60_000);
    expect(countSince("http_5xx", t - 10 * 60_000, t)).toBe(3);
  });
});
