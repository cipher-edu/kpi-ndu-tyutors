/**
 * HEMIS OAuth2 Authorization Code + PKCE (§4.2). FAQAT login uchun — `HEMIS_API_TOKEN` bu yerda ishlatilmaydi (D-03).
 *   authorize URL → `POST {portal}/oauth/access-token` (form-urlencoded, timeout 8 s, retry YO'Q) → `GET {portal}/oauth/api/user`.
 * Har ikki javob: `hemisFetch` (res.ok, JSON content-type) → `unwrapData` (`{data:{…}}`) → zod.
 * Access token saqlanmaydi va qaytarilmaydi (faqat userinfo uchun xotirada).
 */
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { HemisPortal } from "../auth/constants";
import { getOAuthConfig, type OAuthConfig } from "./config";
import { unwrapData } from "./envelope";
import { HemisError } from "./errors";
import { hemisFetch, type HemisDeps } from "./http";
import { oauthTokenSchema, oauthUserSchema, type OAuthUser } from "./schemas";

/** Interaktiv login: navbatda 10 s dan ko'p kutilmaydi (circuit ochiq → HEMIS_UNAVAILABLE). */
const INTERACTIVE_WAIT_MS = 10_000;
const TOKEN_TIMEOUT_MS = 8_000;

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** PKCE S256: verifier 43–128 belgi; challenge = base64url(sha256(verifier)). */
export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function buildAuthorizeUrl(cfg: OAuthConfig, state: string, verifier: string): string {
  const u = new URL(`${cfg.portalUrl}/oauth/authorize`);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", cfg.clientId);
  u.searchParams.set("redirect_uri", cfg.redirectUri);
  u.searchParams.set("state", state);
  u.searchParams.set("code_challenge", pkceChallenge(verifier));
  u.searchParams.set("code_challenge_method", "S256");
  return u.toString();
}

/** code → access token (POST, qayta yuborilmaydi). */
export async function exchangeCode(cfg: OAuthConfig, code: string, verifier: string, deps: HemisDeps = {}): Promise<string> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    code,
    redirect_uri: cfg.redirectUri,
    code_verifier: verifier,
  }).toString();
  const r = await hemisFetch(
    {
      bucket: "oauth",
      method: "POST",
      url: `${cfg.portalUrl}/oauth/access-token`,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      timeoutMs: TOKEN_TIMEOUT_MS,
      retry: "none",
      maxWaitMs: INTERACTIVE_WAIT_MS,
    },
    deps,
  );
  const rawTok = unwrapData(r.data, "access_token");
  const parsed = oauthTokenSchema.safeParse(rawTok);
  if (!parsed.success) {
    const keys = rawTok && typeof rawTok === "object" ? Object.keys(rawTok as object).slice(0, 20) : [];
    console.warn(JSON.stringify({ level: "warn", event: "hemis.token_invalid", status: r.status, keys, issues: parsed.error.issues.map((i) => `${i.path.join(".")}:${i.code}`).slice(0, 10) }));
    throw new HemisError("BAD_RESPONSE", { status: r.status });
  }
  return parsed.data.access_token;
}

/** Userinfo (faqat login paytida — kesh yo'q, BRIEF 6). */
export async function fetchUserInfo(cfg: OAuthConfig, accessToken: string, deps: HemisDeps = {}): Promise<OAuthUser> {
  const r = await hemisFetch(
    {
      bucket: "oauth",
      method: "GET",
      url: `${cfg.portalUrl}/oauth/api/user`,
      headers: { Authorization: `Bearer ${accessToken}` },
      timeoutMs: TOKEN_TIMEOUT_MS,
      retry: "none",
      maxWaitMs: INTERACTIVE_WAIT_MS,
    },
    deps,
  );
  const raw = unwrapData(r.data, "id");
  const parsed = oauthUserSchema.safeParse(raw);
  if (!parsed.success) {
    // Faqat maydon nomlari va xato turlari — qiymat/PII yo'q.
    const keys = raw && typeof raw === "object" ? Object.keys(raw as object).slice(0, 40) : [];
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}:${i.code}`).slice(0, 10);
    console.warn(JSON.stringify({ level: "warn", event: "hemis.userinfo_invalid", status: r.status, keys, issues }));
    throw new HemisError("BAD_RESPONSE", { status: r.status });
  }
  return parsed.data;
}

/** To'liq: code → token → userinfo (token tashqariga chiqmaydi). */
export async function completeOAuthCode(
  portal: HemisPortal,
  code: string,
  verifier: string,
  deps: HemisDeps = {},
): Promise<OAuthUser> {
  const cfg = await getOAuthConfig(portal);
  const token = await exchangeCode(cfg, code, verifier, deps);
  return fetchUserInfo(cfg, token, deps);
}
