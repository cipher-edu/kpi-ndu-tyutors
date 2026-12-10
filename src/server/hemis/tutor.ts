/**
 * HEMIS Tutor API (`/ver1/tutor/*`, tyutor JWT) — §4.3, BRIEF 5, 7.
 *  - `tutorRefresh` — faqat oxirgi 2 kunda faol tyutor uchun (modul ichida tekshiriladi, I-40).
 *  - `tutorLogin` — POST, HECH QACHON qayta yuborilmaydi (xato login avtomatik qayta yuborilmaydi).
 *    Kiruvchi lockout (login 5/15, IP 8/10) CHAQIRUVCHIDA (`auth/flows.ts`) HEMIS'dan oldin tekshiriladi.
 *  - `CAPTCHA_REQUIRED` (429 yoki 200+ok:false) → HemisError(CAPTCHA_REQUIRED) → UI: "HEMIS (OAuth) orqali kiring".
 *  - Tyutor tokeni bilan chaqiruvlar: tyutor bo'yicha 1 so'rov/s (alohida jarayonlararo kalit `tutor:<subject>`)
 *    + umumiy IP limitatori (`hemisFetch`).
 * Parol/token log/xato matniga chiqmaydi.
 */
import "server-only";
import { eq, max } from "drizzle-orm";
import { db as defaultDb } from "../../db/client";
import { sessions, users } from "../../db/schema/auth";
import { apiBaseUrl } from "./config";
import { unwrapTutor } from "./envelope";
import { HemisError, isHemisError } from "./errors";
import { hemisFetch, type HemisDeps } from "./http";
import { createHemisLimiter, type HemisLimiter } from "./limiter";
import { tutorLoginSchema, tutorProfileSchema, type TutorLoginResult, type TutorProfile } from "./schemas";

const INTERACTIVE_WAIT_MS = 10_000;

const tutorUrl = (path: string) => `${apiBaseUrl()}/ver1/tutor/${path}`;

const perTutor = new Map<string, HemisLimiter>();
/** Tyutor bo'yicha 1 rps / 1 parallel (holat Postgres'da — jarayonlararo). */
function tutorSlot(subject: string): HemisLimiter {
  const key = `tutor:${subject}`.slice(0, 120);
  let l = perTutor.get(key);
  if (!l) {
    if (perTutor.size > 500) perTutor.clear();
    l = createHemisLimiter({ key, maxRps: 1, maxConcurrency: 1 });
    perTutor.set(key, l);
  }
  return l;
}

async function withTutorSlot<T>(subject: string, fn: () => Promise<T>, deps: HemisDeps & { perTutor?: boolean }): Promise<T> {
  if (deps.perTutor === false) return fn();
  return tutorSlot(subject).run(fn, { maxWaitMs: INTERACTIVE_WAIT_MS });
}

/** Login/parol → token. 401/422 → UNAUTHORIZED/CLIENT_ERROR (chaqiruvchi INVALID_CREDENTIALS qiladi). */
export async function tutorLogin(login: string, password: string, deps: HemisDeps = {}): Promise<TutorLoginResult> {
  const r = await hemisFetch(
    {
      bucket: "tutor_api",
      method: "POST",
      url: tutorUrl("auth/login"),
      body: { login, password },
      retry: "none",
      maxWaitMs: INTERACTIVE_WAIT_MS,
    },
    deps,
  );
  const parsed = tutorLoginSchema.safeParse(unwrapTutor(r.data));
  if (!parsed.success) throw new HemisError("BAD_RESPONSE", { status: r.status });
  return parsed.data;
}

/** Profil + guruhlar (faqat login paytida — kesh yo'q, BRIEF 6). */
export async function tutorProfile(token: string, deps: HemisDeps & { subject?: string; perTutor?: boolean } = {}): Promise<TutorProfile> {
  return withTutorSlot(
    deps.subject ?? "login",
    async () => {
      const r = await hemisFetch(
        { bucket: "tutor_api", url: tutorUrl("profile/index"), headers: { Authorization: `Bearer ${token}` }, retry: "none", maxWaitMs: INTERACTIVE_WAIT_MS },
        deps,
      );
      const parsed = tutorProfileSchema.safeParse(unwrapTutor(r.data));
      if (!parsed.success) throw new HemisError("BAD_RESPONSE", { status: r.status });
      return parsed.data;
    },
    deps,
  );
}

/** BRIEF 7: token faqat FAOL tyutor uchun yangilanadi — oxirgi faollik (sessiya yoki login) ≤ 2 kun (I-40). */
export const TUTOR_ACTIVE_WINDOW_MS = 2 * 24 * 3600_000;

/** Tyutor oxirgi 2 kunda faolmi (sessiya `last_seen_at` yoki `users.last_login_at`). */
export async function tutorRecentlyActive(userId: string, deps: Pick<HemisDeps, "db"> & { now?: number } = {}): Promise<boolean> {
  const d = deps.db ?? defaultDb;
  const now = deps.now ?? Date.now();
  const [s] = await d.select({ at: max(sessions.lastSeenAt) }).from(sessions).where(eq(sessions.userId, userId));
  const [u] = await d.select({ at: users.lastLoginAt }).from(users).where(eq(users.id, userId)).limit(1);
  const last = Math.max(s?.at ? new Date(s.at).getTime() : 0, u?.at ? new Date(u.at).getTime() : 0);
  return last > 0 && now - last <= TUTOR_ACTIVE_WINDOW_MS;
}

/**
 * Token yangilash (POST, qayta yuborilmaydi). `userId` MAJBURIY: tyutor oxirgi 2 kunda faol bo'lmasa
 * HEMIS'ga yuborilmaydi va `null` qaytadi (BRIEF 7 — chaqiruvchi intizomiga qoldirilmaydi).
 */
export async function tutorRefresh(
  refreshToken: string,
  deps: HemisDeps & { userId: string; subject?: string; perTutor?: boolean; now?: number },
): Promise<TutorLoginResult | null> {
  if (!(await tutorRecentlyActive(deps.userId, deps))) return null;
  return withTutorSlot(
    deps.subject ?? `refresh:${deps.userId}`,
    async () => {
      const r = await hemisFetch(
        { bucket: "tutor_api", method: "POST", url: tutorUrl("auth/refresh-token"), body: { refresh_token: refreshToken }, retry: "none" },
        deps,
      );
      const parsed = tutorLoginSchema.safeParse(unwrapTutor(r.data));
      if (!parsed.success) throw new HemisError("BAD_RESPONSE", { status: r.status });
      return parsed.data;
    },
    deps,
  );
}

/** Best-effort logout (xato yutiladi). */
export async function tutorLogout(token: string, deps: HemisDeps & { subject?: string; perTutor?: boolean } = {}): Promise<boolean> {
  try {
    await withTutorSlot(
      deps.subject ?? "logout",
      () => hemisFetch({ bucket: "tutor_api", method: "POST", url: tutorUrl("auth/logout"), headers: { Authorization: `Bearer ${token}` }, retry: "none", maxWaitMs: 5_000 }, deps),
      deps,
    );
    return true;
  } catch (e) {
    if (isHemisError(e)) return false;
    return false;
  }
}

/** JWT `exp` (imzo tekshirilmaydi — faqat muddat uchun). Topilmasa — 2 kun. */
export function tutorTokenExpiry(token: string, now = Date.now()): Date {
  const fallback = new Date(now + 2 * 24 * 3600_000);
  const parts = token.split(".");
  if (parts.length !== 3) return fallback;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { exp?: unknown };
    const exp = Number(payload.exp);
    if (Number.isFinite(exp) && exp * 1000 > now && exp * 1000 < now + 30 * 24 * 3600_000) return new Date(exp * 1000);
  } catch {
    /* noop */
  }
  return fallback;
}
