/**
 * OAuth state + PKCE cookie `te_oauth` (§4.2): `seal({state, verifier, portal, next, iat})` (AES-GCM, aad `oauth_state`),
 * httpOnly, Secure, SameSite=Lax, Path=/api/auth/hemis, Max-Age 600. Callback'da ochiladi va DARHOL o'chiriladi.
 */
import "server-only";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { open, seal } from "../security/secret-box";
import { cookieSecure, HEMIS_PORTALS, OAUTH_COOKIE, OAUTH_COOKIE_MAX_AGE_S, OAUTH_COOKIE_PATH, type HemisPortal } from "./constants";

const AAD = "oauth_state";

const payloadSchema = z.object({
  state: z.string().min(32).max(128),
  verifier: z.string().min(43).max(128),
  portal: z.enum(HEMIS_PORTALS),
  next: z.string().max(500),
  iat: z.number().int(),
});
export type OAuthStatePayload = z.infer<typeof payloadSchema>;

export function sealOAuthState(p: OAuthStatePayload): string {
  return seal(JSON.stringify(p), AAD);
}

export type OAuthStateCheck =
  | { ok: true; payload: OAuthStatePayload }
  | { ok: false; reason: "missing" | "invalid" | "expired" | "portal_mismatch" | "state_mismatch" };

function safeEq(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Cookie + yo'ldagi portal + query state → tekshiruv. */
export function verifyOAuthState(
  cookie: string | undefined | null,
  portal: HemisPortal,
  state: string | null,
  now = Date.now(),
): OAuthStateCheck {
  if (!cookie) return { ok: false, reason: "missing" };
  const raw = open(cookie, AAD);
  if (!raw) return { ok: false, reason: "invalid" };
  let parsed: OAuthStatePayload;
  try {
    const r = payloadSchema.safeParse(JSON.parse(raw));
    if (!r.success) return { ok: false, reason: "invalid" };
    parsed = r.data;
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (now - parsed.iat > OAUTH_COOKIE_MAX_AGE_S * 1000 || parsed.iat > now + 60_000) return { ok: false, reason: "expired" };
  if (parsed.portal !== portal) return { ok: false, reason: "portal_mismatch" };
  if (!state || !safeEq(parsed.state, state)) return { ok: false, reason: "state_mismatch" };
  return { ok: true, payload: parsed };
}

export function oauthStateCookie(value: string) {
  return {
    name: OAUTH_COOKIE,
    value,
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: "lax" as const,
    path: OAUTH_COOKIE_PATH,
    maxAge: OAUTH_COOKIE_MAX_AGE_S,
  };
}

export function clearedOAuthStateCookie() {
  return { ...oauthStateCookie(""), maxAge: 0 };
}
