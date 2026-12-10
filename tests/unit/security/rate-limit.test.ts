import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../auth/_authdb")).createAuthTestDb());

import { eq, like } from "drizzle-orm";
import { db } from "@/db/client";
import { rateLimitHits } from "@/db/schema/auth";
import {
  hitRateLimit,
  pauseTutorLogin,
  reserveTutorLoginAttempt,
  settleTutorLogin,
  tutorLoginPausedUntil,
  recordTutorLoginFailure,
  recordTutorLoginSuccess,
  tutorLoginBlocked,
} from "@/server/security/rate-limit";

const MIN = 60_000;

describe("inbound rate limit (Postgres, cross-process)", () => {
  it("sliding window: max hits then limited with retryAfter; rejected hits not counted", async () => {
    const rule = { name: "t", windowMs: MIN, max: 3 };
    const t0 = new Date("2026-12-10T08:00:00Z");
    for (let i = 0; i < 3; i++) expect((await hitRateLimit(rule, "k", new Date(t0.getTime() + i))).limited).toBe(false);
    const r = await hitRateLimit(rule, "k", new Date(t0.getTime() + 10));
    expect(r.limited).toBe(true);
    expect(r.retryAfterMs).toBeGreaterThan(0);
    // oyna o'tgach — ochiq (rad etilgan urinish oynani cho'zmagan)
    expect((await hitRateLimit(rule, "k", new Date(t0.getTime() + MIN + 5))).limited).toBe(false);
  });

  it("tutor login lockout: 5 failures per login / 15 min → HEMIS not called", async () => {
    const t0 = new Date("2026-12-10T09:00:00Z");
    for (let i = 0; i < 5; i++) {
      expect((await tutorLoginBlocked("tutor01", `10.0.0.${i}`, t0)).limited).toBe(false);
      await recordTutorLoginFailure("tutor01", `10.0.0.${i}`, t0);
    }
    expect((await tutorLoginBlocked("TUTOR01", "10.0.0.99", t0)).limited).toBe(true);
    expect((await tutorLoginBlocked("tutor01", "10.0.0.99", new Date(t0.getTime() + 15 * MIN + 1))).limited).toBe(false);
  });

  it("tutor login lockout: 8 failures per IP / 10 min across logins", async () => {
    const t0 = new Date("2026-12-10T10:00:00Z");
    for (let i = 0; i < 8; i++) await recordTutorLoginFailure(`user${i}`, "10.9.9.9", t0);
    await db.delete(rateLimitHits).where(eq(rateLimitHits.key, "tutor_login_fail:global:all")); // faqat IP qoidasi
    expect((await tutorLoginBlocked("fresh-user", "10.9.9.9", t0)).limited).toBe(true);
    expect((await tutorLoginBlocked("fresh-user", "10.9.9.8", t0)).limited).toBe(false);
  });

  it("success resets per-login failures", async () => {
    const t0 = new Date();
    for (let i = 0; i < 4; i++) await recordTutorLoginFailure("tutor02", "10.1.1.1", t0);
    await recordTutorLoginSuccess("tutor02");
    await recordTutorLoginFailure("tutor02", "10.1.1.2", t0);
    expect((await tutorLoginBlocked("tutor02", "10.1.1.3", t0)).count).toBe(1);
  });

  it("I-36: hitRateLimit is atomic — 20 parallel hits with max 3 → exactly 3 allowed", async () => {
    const rule = { name: "atomic", windowMs: MIN, max: 3 };
    const res = await Promise.all(Array.from({ length: 20 }, () => hitRateLimit(rule, "same")));
    expect(res.filter((r) => !r.limited)).toHaveLength(3);
    expect(await db.select().from(rateLimitHits).where(eq(rateLimitHits.key, "atomic:same"))).toHaveLength(3);
  });

  it("I-36: global budget 6/10 min across logins and IPs; pending counts; neutral outcome releases", async () => {
    await db.delete(rateLimitHits);
    const t0 = new Date();
    const held = [];
    for (let i = 0; i < 6; i++) {
      const r = await reserveTutorLoginAttempt(`g${i}`, `10.7.0.${i}`, t0);
      expect(r.ok).toBe(true);
      held.push(r);
    }
    // 6 pending (javob kelmagan) — 7-si rad
    expect(await reserveTutorLoginAttempt("g-new", "10.7.1.1", t0)).toMatchObject({ ok: false, reason: "GLOBAL" });
    // bittasi 429/5xx (neutral) — joy bo'shaydi
    const first = held[0];
    if (first.ok) await settleTutorLogin(first, "neutral");
    const again = await reserveTutorLoginAttempt("g-new", "10.7.1.1", t0);
    expect(again.ok).toBe(true);
    // failure — hisobda qoladi; oyna o'tgach ochiladi
    for (const r of [...held.slice(1), again]) if (r.ok) await settleTutorLogin(r, "failure");
    expect(await reserveTutorLoginAttempt("g-x", "10.7.2.2", t0)).toMatchObject({ ok: false, reason: "GLOBAL" });
    expect((await reserveTutorLoginAttempt("g-x", "10.7.2.2", new Date(t0.getTime() + 10 * MIN + 1))).ok).toBe(true);
    expect((await tutorLoginBlocked("g-y", "10.7.3.3", t0)).limited).toBe(true);
  });

  it("I-36: single-flight per login (cross-process via DB); success clears pending + login counter", async () => {
    await db.delete(rateLimitHits);
    const t0 = new Date();
    const a = await reserveTutorLoginAttempt("Solo", "10.6.0.1", t0);
    expect(a.ok).toBe(true);
    expect(await reserveTutorLoginAttempt("solo", "10.6.0.2", t0)).toMatchObject({ ok: false, reason: "IN_PROGRESS" });
    if (a.ok) await settleTutorLogin(a, "success", "solo");
    expect(await db.select().from(rateLimitHits).where(like(rateLimitHits.key, "tutor_login%"))).toHaveLength(0);
    // osilib qolgan in-flight (60 s+) e'tiborsiz
    const b = await reserveTutorLoginAttempt("solo", "10.6.0.3", t0);
    expect(b.ok).toBe(true);
    expect((await reserveTutorLoginAttempt("solo", "10.6.0.4", new Date(t0.getTime() + 61_000))).ok).toBe(true);
  });

  it("I-36: CAPTCHA pause blocks all tutor logins for 15 min", async () => {
    await db.delete(rateLimitHits);
    const t0 = new Date();
    await pauseTutorLogin(t0);
    const r = await reserveTutorLoginAttempt("any", "10.5.0.1", new Date(t0.getTime() + 60_000));
    expect(r).toMatchObject({ ok: false, reason: "PAUSED" });
    if (!r.ok) expect(r.retryAfterMs).toBeGreaterThan(13 * MIN);
    expect((await tutorLoginPausedUntil(t0))?.getTime()).toBe(t0.getTime() + 15 * MIN);
    expect((await reserveTutorLoginAttempt("any", "10.5.0.1", new Date(t0.getTime() + 15 * MIN + 1))).ok).toBe(true);
  });
});
