/**
 * Talaba portali (§4.2): sessiya OCHILMAYDI — faqat 30 daqiqalik imzoli `te_survey` cookie:
 * `{h: HMAC(SURVEY_HMAC_KEY, "student:<hemis id>"), g: [guruh id], exp}` + HMAC imzo. Talaba id'si ochiq saqlanmaydi.
 */
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookieSecure } from "./constants";

export const SURVEY_COOKIE = "te_survey";
const TTL_MS = 30 * 60_000;

function key(): string {
  const k = process.env.SURVEY_HMAC_KEY?.trim();
  if (!k || k.length < 32) throw new Error("SURVEY_HMAC_KEY o'rnatilmagan");
  return k;
}

const mac = (data: string) => createHmac("sha256", key()).update(data).digest("base64url");

export type SurveyClaims = { h: string; g: number[]; exp: number };

export function issueSurveyCookie(studentHemisId: number, groupIds: number[], now = Date.now()) {
  const claims: SurveyClaims = { h: mac(`student:${studentHemisId}`), g: groupIds.slice(0, 10), exp: now + TTL_MS };
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return {
    name: SURVEY_COOKIE,
    value: `${body}.${mac(`te_survey:${body}`)}`,
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: "lax" as const,
    path: "/",
    maxAge: TTL_MS / 1000,
  };
}

export function readSurveyCookie(value: string | null | undefined, now = Date.now()): SurveyClaims | null {
  if (!value) return null;
  const [body, sig] = value.split(".");
  if (!body || !sig) return null;
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(mac(`te_survey:${body}`));
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SurveyClaims;
    return typeof c.exp === "number" && c.exp > now && typeof c.h === "string" && Array.isArray(c.g) ? c : null;
  } catch {
    return null;
  }
}
