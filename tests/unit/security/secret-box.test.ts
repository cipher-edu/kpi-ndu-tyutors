import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { needsRewrap, open, seal, secretHint } from "@/server/security/secret-box";

const KEY_A = "test-only-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const KEY_B = "test-only-key-bbbbbbbbbbbbbbbbbbbbbbbbbbbb";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("secret-box", () => {
  it("seal/open round-trip with AES-256-GCM v1 format", () => {
    vi.stubEnv("SECRET_BOX_KEY", KEY_A);
    const s = seal("fake-secret-value", "integration:hemis.api_token");
    expect(s).toMatch(/^v1:[\w-]+:[\w-]+:[\w-]+$/);
    expect(s).not.toContain("fake-secret-value");
    expect(open(s, "integration:hemis.api_token")).toBe("fake-secret-value");
  });

  it("aad binds ciphertext to its field", () => {
    vi.stubEnv("SECRET_BOX_KEY", KEY_A);
    const s = seal("x-value", "tutor_token:u1");
    expect(open(s, "tutor_token:u2")).toBeNull();
  });

  it("tampered ciphertext fails", () => {
    vi.stubEnv("SECRET_BOX_KEY", KEY_A);
    const s = seal("x-value", "a");
    const parts = s.split(":");
    parts[3] = Buffer.from("zzzz").toString("base64url");
    expect(open(parts.join(":"), "a")).toBeNull();
  });

  it("key rotation: previous key still opens, needsRewrap=true", () => {
    vi.stubEnv("SECRET_BOX_KEY", KEY_A);
    const s = seal("rotated", "a");
    vi.stubEnv("SECRET_BOX_KEY", KEY_B);
    vi.stubEnv("SECRET_BOX_KEY_PREVIOUS", KEY_A);
    expect(open(s, "a")).toBe("rotated");
    expect(needsRewrap(s, "a")).toBe(true);
    expect(needsRewrap(seal("new", "a"), "a")).toBe(false);
  });

  it("rejects short key", () => {
    vi.stubEnv("SECRET_BOX_KEY", "short");
    expect(() => seal("x", "a")).toThrow(/32/);
  });

  it("no key: plain: in dev, error in production; plain: not opened in production", () => {
    vi.stubEnv("SECRET_BOX_KEY", "");
    vi.stubEnv("NODE_ENV", "development");
    const s = seal("dev-only", "a");
    expect(s.startsWith("plain:")).toBe(true);
    expect(open(s, "a")).toBe("dev-only");
    vi.stubEnv("NODE_ENV", "production");
    expect(() => seal("x", "a")).toThrow();
    expect(open(s, "a")).toBeNull();
  });

  it("hint shows only last 4 chars of long values", () => {
    expect(secretHint("abcdefghijklmnop")).toBe("…mnop");
    expect(secretHint("short")).toBeNull();
  });
});
