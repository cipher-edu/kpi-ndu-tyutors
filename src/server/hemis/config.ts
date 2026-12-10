/**
 * HEMIS sozlamalari (§0, §10.1, D-03). IKKI kalit qat'iy ajratilgan:
 *   - `getOAuthConfig(portal)` — faqat login (OAuth client_id/secret). `HEMIS_API_TOKEN` ni KO'RMAYDI.
 *   - `getDataConfig()`        — faqat ma'lumot yuklash (Backend "API User" token). OAuth sirlarini KO'RMAYDI.
 * Ustuvorlik: DB `integration_secrets` (seal, aad = `integration:<key>`) > env (D-05).
 * redirect_uri FAQAT `APP_ORIGIN` + qat'iy yo'ldan (`Host` sarlavhasidan emas, env'da alohida REDIRECT_URI yo'q).
 */
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "../../db/client";
import { integrationSecrets, type IntegrationSecretKey } from "../../db/schema/auth";
import { open } from "../security/secret-box";
import { hemisCallbackPath, type HemisPortal } from "../auth/constants";
import { HemisError } from "./errors";

export type OAuthConfig = {
  portal: HemisPortal;
  /** `https://hemis.nspi.uz` (xodim) yoki `https://student.nspi.uz` (talaba) — oxirida `/` yo'q. */
  portalUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

export type DataConfig = { baseUrl: string; token: string };

const trimSlash = (s: string) => s.replace(/\/+$/, "");

function envUrl(name: string): string | null {
  const v = process.env[name]?.trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    return trimSlash(u.origin + u.pathname);
  } catch {
    return null;
  }
}

/** APP_ORIGIN (normallashtirilgan, path'siz). Yo'q yoki noto'g'ri → CONFIG. */
export function appOriginStrict(): string {
  const raw = process.env.APP_ORIGIN?.trim();
  if (!raw) throw new HemisError("CONFIG", { message: "APP_ORIGIN o'rnatilmagan" });
  try {
    return new URL(raw).origin;
  } catch {
    throw new HemisError("CONFIG", { message: "APP_ORIGIN noto'g'ri" });
  }
}

/** HEMIS client sozlamasiga yoziladigan callback — aynan shu satr (oxirida `/` yo'q, query yo'q). */
export function oauthRedirectUri(portal: HemisPortal): string {
  return `${appOriginStrict()}${hemisCallbackPath(portal)}`;
}

/** DB'dagi sir (ochilmasa yoki yo'q — null). Qiymat hech qachon log/xatoga chiqmaydi. */
async function dbSecret(key: IntegrationSecretKey): Promise<{ value: string | null; meta: Record<string, unknown> } | null> {
  try {
    const [row] = await db.select().from(integrationSecrets).where(eq(integrationSecrets.key, key)).limit(1);
    if (!row) return null;
    return { value: open(row.sealed, `integration:${key}`), meta: row.meta ?? {} };
  } catch {
    return null;
  }
}

const PORTAL_ENV = {
  employee: { url: "HEMIS_EMPLOYEE_PORTAL_URL", id: "HEMIS_OAUTH_EMPLOYEE_CLIENT_ID", secret: "HEMIS_OAUTH_EMPLOYEE_CLIENT_SECRET" },
  student: { url: "HEMIS_STUDENT_PORTAL_URL", id: "HEMIS_OAUTH_STUDENT_CLIENT_ID", secret: "HEMIS_OAUTH_STUDENT_CLIENT_SECRET" },
} as const;

export async function getOAuthConfig(portal: HemisPortal): Promise<OAuthConfig> {
  const env = PORTAL_ENV[portal];
  const stored = await dbSecret(portal === "employee" ? "hemis.oauth.employee.secret" : "hemis.oauth.student.secret");
  const metaId = typeof stored?.meta.client_id === "string" ? stored.meta.client_id.trim() : "";
  const clientId = metaId || process.env[env.id]?.trim() || "";
  const clientSecret = stored?.value || process.env[env.secret]?.trim() || "";
  const portalUrl = envUrl(env.url);
  if (!portalUrl || !clientId || !clientSecret) {
    throw new HemisError("CONFIG", { message: `HEMIS OAuth (${portal}) sozlanmagan` });
  }
  return { portal, portalUrl, clientId, clientSecret, redirectUri: oauthRedirectUri(portal) };
}

/** OAuth client sozlanganmi (sirsiz tekshiruv — login sahifasi tugmasi uchun). */
export async function isOAuthConfigured(portal: HemisPortal): Promise<boolean> {
  try {
    await getOAuthConfig(portal);
    return true;
  } catch {
    return false;
  }
}

/** Backend/Tutor API asosi: `HEMIS_API_BASE_URL` (masalan `https://student.nspi.uz/rest`). */
export function apiBaseUrl(): string {
  const u = envUrl("HEMIS_API_BASE_URL");
  if (!u) throw new HemisError("CONFIG", { message: "HEMIS_API_BASE_URL o'rnatilmagan" });
  return u;
}

export async function getDataConfig(): Promise<DataConfig> {
  const stored = await dbSecret("hemis.api_token");
  const token = stored?.value || process.env.HEMIS_API_TOKEN?.trim() || "";
  if (!token) throw new HemisError("CONFIG", { message: "HEMIS API token sozlanmagan" });
  return { baseUrl: apiBaseUrl(), token };
}

/** `HEMIS_UNIVERSITY_ID` — boshqa OTM akkauntlari rad etiladi. Sozlanmagan bo'lsa null (prod'da CONFIG). */
export function universityId(): number | null {
  const n = Number(process.env.HEMIS_UNIVERSITY_ID);
  if (Number.isInteger(n) && n > 0) return n;
  if (process.env.NODE_ENV === "production") throw new HemisError("CONFIG", { message: "HEMIS_UNIVERSITY_ID o'rnatilmagan" });
  return null;
}
