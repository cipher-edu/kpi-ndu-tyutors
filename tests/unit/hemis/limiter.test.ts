import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../auth/_authdb")).createAuthTestDb());

import { backoffDelayMs, parseRetryAfter } from "@/server/hemis/backoff";
import { createHemisLimiter } from "@/server/hemis/limiter";
import { HemisError } from "@/server/hemis/errors";

/** Har 1 s oynada boshlangan so'rovlar soni. */
function maxPerSecond(starts: number[]): number {
  const s = [...starts].sort((a, b) => a - b);
  let best = 0;
  for (let i = 0, j = 0; i < s.length; i++) {
    while (s[i] - s[j] >= 1000) j++;
    best = Math.max(best, i - j + 1);
  }
  return best;
}

describe("HEMIS limiter (Postgres)", () => {
  it("50 parallel calls: ≤ MAX_RPS per any 1 s window", async () => {
    const MAX_RPS = 20;
    const lim = createHemisLimiter({ key: "t-rps", maxRps: MAX_RPS, maxConcurrency: 50 });
    const starts: number[] = [];
    await Promise.all(Array.from({ length: 50 }, () => lim.run(async () => void starts.push(Date.now()))));
    expect(starts).toHaveLength(50);
    expect(maxPerSecond(starts)).toBeLessThanOrEqual(MAX_RPS);
  });

  it("two limiter instances (= two processes) share the same budget", async () => {
    const a = createHemisLimiter({ key: "t-shared", maxRps: 10, maxConcurrency: 10 });
    const b = createHemisLimiter({ key: "t-shared", maxRps: 10, maxConcurrency: 10 });
    const starts: number[] = [];
    await Promise.all(
      Array.from({ length: 24 }, (_, i) => (i % 2 ? a : b).run(async () => void starts.push(Date.now()))),
    );
    expect(maxPerSecond(starts)).toBeLessThanOrEqual(10);
  });

  it("default config: 2 rps / concurrency 1 (no overlap)", async () => {
    const lim = createHemisLimiter({ key: "t-default" });
    expect(lim.maxRps).toBe(2);
    expect(lim.maxConcurrency).toBe(1);
    let active = 0;
    let maxActive = 0;
    const starts: number[] = [];
    await Promise.all(
      Array.from({ length: 4 }, () =>
        lim.run(async () => {
          active++;
          maxActive = Math.max(maxActive, active);
          starts.push(Date.now());
          await new Promise((r) => setTimeout(r, 30));
          active--;
        }),
      ),
    );
    expect(maxActive).toBe(1);
    expect(maxPerSecond(starts)).toBeLessThanOrEqual(2);
  });

  it("env caps HEMIS_MAX_RPS at 8 (HEMIS allows 10/IP)", () => {
    vi.stubEnv("HEMIS_MAX_RPS", "50");
    expect(createHemisLimiter({ key: "x" }).maxRps).toBe(8);
    vi.unstubAllEnvs();
  });

  it("429 → circuit breaker pauses ALL callers for ≥ minPause; interactive callers fail fast", async () => {
    const lim = createHemisLimiter({ key: "t-429", maxRps: 50, maxConcurrency: 5, minPauseMs: 400 });
    const pause = await lim.reportRateLimited(null);
    expect(pause).toBe(400);
    expect((await lim.status()).paused).toBe(true);
    // interaktiv (login) — kutmaydi, HEMIS'ga yubormaydi
    await expect(lim.acquire({ maxWaitMs: 50 })).rejects.toBeInstanceOf(HemisError);
    // boshqa "jarayon" ham pauzani ko'radi
    const other = createHemisLimiter({ key: "t-429", maxRps: 50, maxConcurrency: 5 });
    const t0 = Date.now();
    await other.run(async () => undefined);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(350);
  });

  it("Retry-After longer than min pause wins; default min pause is 60 s", async () => {
    const lim = createHemisLimiter({ key: "t-ra" });
    expect(await lim.reportRateLimited(5_000)).toBe(60_000);
    expect(await lim.reportRateLimited(120_000)).toBe(120_000);
    await lim.resetPause();
    expect((await lim.status()).paused).toBe(false);
  });

  it("10 failures/min trip breaker", async () => {
    const lim = createHemisLimiter({ key: "t-5xx", failThreshold: 3, failPauseMs: 10_000 });
    expect(await lim.reportFailure()).toBe(false);
    expect(await lim.reportFailure()).toBe(false);
    expect(await lim.reportFailure()).toBe(true);
    expect((await lim.status()).pauseReason).toBe("5xx");
  });
});

describe("backoff", () => {
  it("1→2→4→8→16 s without jitter", () => {
    const d = [1, 2, 3, 4, 5].map((a) => backoffDelayMs(a, { jitter: 0 }));
    expect(d).toEqual([1000, 2000, 4000, 8000, 16000]);
  });
  it("jitter within ±20%", () => {
    expect(backoffDelayMs(3, { random: () => 0 })).toBe(3200);
    expect(backoffDelayMs(3, { random: () => 1 })).toBe(4800);
  });
  it("parses Retry-After", () => {
    expect(parseRetryAfter("7")).toBe(7000);
    expect(parseRetryAfter(null)).toBeNull();
  });
});
