import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { hashPii, hashPinfl, normalizePinfl, pinflMatches } from "@/server/security/pii-hash";

beforeEach(() => vi.stubEnv("PII_HASH_KEY", "test-only-pii-key-cccccccccccccccccccccc"));
afterEach(() => vi.unstubAllEnvs());

const FAKE_PINFL = "12345678901234";

describe("pii-hash", () => {
  it("normalizes and validates 14-digit PINFL", () => {
    expect(normalizePinfl("1234 5678-901234")).toBe(FAKE_PINFL);
    expect(normalizePinfl("123")).toBeNull();
    expect(normalizePinfl(null)).toBeNull();
  });

  it("HMAC is deterministic, hex, and does not contain the input", () => {
    const h = hashPinfl(FAKE_PINFL)!;
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).toBe(hashPinfl("1234 5678 901234"));
    expect(h).not.toContain(FAKE_PINFL);
  });

  it("depends on key", () => {
    const a = hashPinfl(FAKE_PINFL);
    vi.stubEnv("PII_HASH_KEY", "test-only-pii-key-dddddddddddddddddddddd");
    expect(hashPinfl(FAKE_PINFL)).not.toBe(a);
  });

  it("domain separation", () => {
    expect(hashPii("phone", FAKE_PINFL)).not.toBe(hashPinfl(FAKE_PINFL));
  });

  it("pinflMatches", () => {
    const h = hashPinfl(FAKE_PINFL);
    expect(pinflMatches(FAKE_PINFL, h)).toBe(true);
    expect(pinflMatches("12345678901235", h)).toBe(false);
    expect(pinflMatches(FAKE_PINFL, null)).toBe(false);
  });

  it("missing key throws without leaking value", () => {
    vi.stubEnv("PII_HASH_KEY", "");
    expect(() => hashPinfl(FAKE_PINFL)).toThrow(/PII_HASH_KEY/);
    try {
      hashPinfl(FAKE_PINFL);
    } catch (e) {
      expect(String(e)).not.toContain(FAKE_PINFL);
    }
  });
});
