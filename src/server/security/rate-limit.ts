/**
 * Kiruvchi rate-limit — JARAYONLARARO (Postgres `rate_limit_hits`), sirpanuvchi oyna (§12, BRIEF qoida 5).
 * Rad etilgan urinish yozilmaydi (blok oyna tugashi bilan tugaydi, cho'zilmaydi).
 * count+insert — `pg_advisory_xact_lock(hashtext(key))` ichida (atomar, I-36/I-S01).
 *
 *   const r = await hitRateLimit(RATE_RULES.tutorLoginIp, ip);
 *   if (r.limited) → 429 RATE_LIMIT, Retry-After = ceil(r.retryAfterMs/1000)
 */
import "server-only";
import { and, count, eq, gte, inArray, lt, min, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { rateLimitHits } from "../../db/schema/auth";

export type RateRule = { name: string; windowMs: number; max: number };

const MIN = 60_000;

/** §12 + BRIEF: login himoyasi HEMIS limitidan qattiqroq (HEMIS: IP 10/10 daq, login 10/60 daq). */
export const RATE_RULES = {
  /** Tyutor login XATOLARI: login bo'yicha 5 / 15 daq. */
  tutorLoginFailByLogin: { name: "tutor_login_fail:login", windowMs: 15 * MIN, max: 5 },
  /** Tyutor login XATOLARI: IP bo'yicha 8 / 10 daq. */
  tutorLoginFailByIp: { name: "tutor_login_fail:ip", windowMs: 10 * MIN, max: 8 },
  /**
   * GLOBAL (D-60, BRIEF 5): HEMIS'ga yetgan xato tyutor loginlari BARCHA mijozlar bo'yicha ≤ 6 / 10 daq.
   * HEMIS limiti IP bo'yicha (10/10 daq), bizning barcha tyutorlar — bitta server IP. "pending" urinishlar ham hisoblanadi.
   */
  tutorLoginFailGlobal: { name: "tutor_login_fail:global", windowMs: 10 * MIN, max: 6 },
  /** Tyutor login urinishlari (hammasi): IP 10 / 15 daq. */
  tutorLoginIp: { name: "tutor_login:ip", windowMs: 15 * MIN, max: 10 },
  oauthIp: { name: "oauth:ip", windowMs: 5 * MIN, max: 30 },
  emergencyIp: { name: "emergency:ip", windowMs: 15 * MIN, max: 5 },
  upload: { name: "upload:user", windowMs: 60 * MIN, max: 60 },
  export: { name: "export:user", windowMs: 60 * MIN, max: 20 },
} as const satisfies Record<string, RateRule>;

export type RateResult = { limited: boolean; retryAfterMs: number; count: number };

const keyOf = (rule: RateRule, subject: string) => `${rule.name}:${subject.toLowerCase().slice(0, 200)}`;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = typeof db | Tx;

/** Jarayonlararo qulf (tranzaksiya oxirida o'zi bo'shaydi). count+insert shu qulf ichida — poyga yo'q (I-S01). */
async function lockKey(tx: Tx, key: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
}

async function countWindow(ex: Exec, rule: RateRule, key: string, now: Date): Promise<RateResult> {
  const since = new Date(now.getTime() - rule.windowMs);
  const [row] = await ex
    .select({ n: count(), oldest: min(rateLimitHits.at) })
    .from(rateLimitHits)
    .where(and(eq(rateLimitHits.key, key), gte(rateLimitHits.at, since)));
  const n = Number(row?.n ?? 0);
  if (n < rule.max) return { limited: false, retryAfterMs: 0, count: n };
  // Oyna bo'shashi uchun: (n - max + 1) ta eng eski urinish chiqishi kerak — soddalik uchun eng eskisidan hisoblaymiz.
  const oldest = row?.oldest ? new Date(row.oldest as unknown as string | Date) : now;
  return { limited: true, retryAfterMs: Math.max(1000, oldest.getTime() + rule.windowMs - now.getTime()), count: n };
}

/** Hisoblamasdan tekshiradi. */
export async function checkRateLimit(rule: RateRule, subject: string, now = new Date()): Promise<RateResult> {
  return countWindow(db, rule, keyOf(rule, subject), now);
}

/** Urinishni hisobga oladi (limit oshmagan bo'lsa). limited=true — rad eting. Atomar: advisory lock ichida count+insert. */
export async function hitRateLimit(rule: RateRule, subject: string, now = new Date()): Promise<RateResult> {
  const key = keyOf(rule, subject);
  return db.transaction(async (tx) => {
    await lockKey(tx, key);
    const r = await countWindow(tx, rule, key, now);
    if (r.limited) return r;
    await tx.insert(rateLimitHits).values({ key, at: now });
    return { limited: false, retryAfterMs: 0, count: r.count + 1 };
  });
}

/** Muvaffaqiyatli login'dan keyin xato hisoblagichini tozalash. */
export async function resetRateLimit(rule: RateRule, subject: string): Promise<void> {
  await db.delete(rateLimitHits).where(eq(rateLimitHits.key, keyOf(rule, subject)));
}

/** Eskirgan yozuvlarni tozalash (cleanup job, B3 chaqiradi). Eng uzun oyna — 60 daq. */
export async function purgeRateLimitHits(now = new Date(), olderThanMs = 2 * 60 * MIN): Promise<void> {
  await db.delete(rateLimitHits).where(lt(rateLimitHits.at, new Date(now.getTime() - olderThanMs)));
}

/**
 * Tyutor login himoyasi (BRIEF qoida 5): HEMIS'ga yuborishdan OLDIN chaqiriladi.
 * login bo'yicha 5 xato/15 daq, IP bo'yicha 8 xato/10 daq yoki GLOBAL 6/10 daq → HEMIS'ga umuman yuborilmaydi.
 * Faqat o'qish (UI/test); haqiqiy oqim — atomar `reserveTutorLoginAttempt`.
 */
export async function tutorLoginBlocked(login: string, ip: string, now = new Date()): Promise<RateResult> {
  const [byLogin, byIp, global] = await Promise.all([
    checkRateLimit(RATE_RULES.tutorLoginFailByLogin, login, now),
    checkRateLimit(RATE_RULES.tutorLoginFailByIp, ip, now),
    checkRateLimit(RATE_RULES.tutorLoginFailGlobal, "all", now),
  ]);
  if (byLogin.limited || byIp.limited || global.limited) {
    return {
      limited: true,
      retryAfterMs: Math.max(byLogin.retryAfterMs, byIp.retryAfterMs, global.retryAfterMs),
      count: Math.max(byLogin.count, byIp.count),
    };
  }
  return { limited: false, retryAfterMs: 0, count: Math.max(byLogin.count, byIp.count) };
}

/** Xato login — login/IP/global hisoblagichlarga yoziladi (limitdan qat'i nazar). Xato login QAYTA YUBORILMAYDI. */
export async function recordTutorLoginFailure(login: string, ip: string, now = new Date()): Promise<void> {
  await db.insert(rateLimitHits).values([
    { key: keyOf(RATE_RULES.tutorLoginFailByLogin, login), at: now },
    { key: keyOf(RATE_RULES.tutorLoginFailByIp, ip), at: now },
    { key: keyOf(RATE_RULES.tutorLoginFailGlobal, "all"), at: now },
  ]);
}

/* ───────── I-36: atomar tyutor login rezervatsiyasi (global byudjet, CAPTCHA pauzasi, single-flight) ───────── */

const TUTOR_LOGIN_LOCK = "tutor_login:reserve";
const PAUSE_KEY = "tutor_login:paused";
const INFLIGHT_PREFIX = "tutor_login:inflight:";
/** CAPTCHA_REQUIRED → tyutor login global pauzasi (D-60). */
export const TUTOR_LOGIN_PAUSE_MS = 15 * MIN;
/** "Osilib qolgan" in-flight belgisi (jarayon o'lgan) shu vaqtdan keyin e'tiborsiz. */
const INFLIGHT_STALE_MS = 60_000;

export type TutorLoginBlockReason = "PAUSED" | "IN_PROGRESS" | "LOGIN" | "IP" | "GLOBAL";

export type TutorLoginReservation =
  | { ok: true; pendingIds: number[]; inflightId: number }
  | { ok: false; reason: TutorLoginBlockReason; retryAfterMs: number };

/**
 * HEMIS'ga yuborishdan OLDIN (bitta advisory lock ichida, jarayonlararo):
 *   1) global pauza (CAPTCHA'dan keyin 15 daq) → PAUSED;
 *   2) shu login hozir HEMIS'da (boshqa so'rov/jarayon) → IN_PROGRESS (single-flight, parallel so'rovlar HEMIS'ga bormaydi);
 *   3) login 5/15, IP 8/10, GLOBAL 6/10 (pending'lar bilan) → limit;
 *   4) aks holda xato OLDINDAN "pending" yoziladi (login/IP/global) + in-flight belgisi.
 * Natijaga qarab: `settleTutorLogin(r, "success"|"neutral")` pending'ni o'chiradi, "failure" — qoldiradi.
 */
export async function reserveTutorLoginAttempt(login: string, ip: string, now = new Date()): Promise<TutorLoginReservation> {
  return db.transaction(async (tx) => {
    await lockKey(tx, TUTOR_LOGIN_LOCK);
    const t = now.getTime();
    const [pause] = await tx
      .select({ at: rateLimitHits.at })
      .from(rateLimitHits)
      .where(and(eq(rateLimitHits.key, PAUSE_KEY), gte(rateLimitHits.at, new Date(t - TUTOR_LOGIN_PAUSE_MS))))
      .orderBy(sql`${rateLimitHits.at} desc`)
      .limit(1);
    if (pause) return { ok: false as const, reason: "PAUSED" as const, retryAfterMs: Math.max(1000, new Date(pause.at).getTime() + TUTOR_LOGIN_PAUSE_MS - t) };

    const inflightKey = `${INFLIGHT_PREFIX}${login.toLowerCase().slice(0, 200)}`;
    const [busy] = await tx
      .select({ id: rateLimitHits.id })
      .from(rateLimitHits)
      .where(and(eq(rateLimitHits.key, inflightKey), gte(rateLimitHits.at, new Date(t - INFLIGHT_STALE_MS))))
      .limit(1);
    if (busy) return { ok: false as const, reason: "IN_PROGRESS" as const, retryAfterMs: 3000 };

    const checks: [TutorLoginBlockReason, RateRule, string][] = [
      ["LOGIN", RATE_RULES.tutorLoginFailByLogin, login],
      ["IP", RATE_RULES.tutorLoginFailByIp, ip],
      ["GLOBAL", RATE_RULES.tutorLoginFailGlobal, "all"],
    ];
    for (const [reason, rule, subject] of checks) {
      const r = await countWindow(tx, rule, keyOf(rule, subject), now);
      if (r.limited) return { ok: false as const, reason, retryAfterMs: r.retryAfterMs };
    }
    const rows = await tx
      .insert(rateLimitHits)
      .values([...checks.map(([, rule, subject]) => ({ key: keyOf(rule, subject), at: now })), { key: inflightKey, at: now }])
      .returning({ id: rateLimitHits.id });
    const ids = rows.map((r) => r.id);
    return { ok: true as const, pendingIds: ids.slice(0, 3), inflightId: ids[3] };
  });
}

/**
 * Rezervatsiyani yakunlash. "failure" — xato (HEMIS'ga yetdi) hisobda qoladi; "success" — login hisoblagichi tozalanadi;
 * "neutral" (429/5xx/tarmoq — parol tekshirilmagan) — pending o'chadi. In-flight belgisi har doim o'chadi.
 */
export async function settleTutorLogin(
  r: Extract<TutorLoginReservation, { ok: true }>,
  outcome: "success" | "failure" | "neutral",
  login?: string,
): Promise<void> {
  const ids = outcome === "failure" ? [r.inflightId] : [...r.pendingIds, r.inflightId];
  await db.delete(rateLimitHits).where(inArray(rateLimitHits.id, ids));
  if (outcome === "success" && login) await resetRateLimit(RATE_RULES.tutorLoginFailByLogin, login);
}

/** CAPTCHA_REQUIRED → tyutor login 15 daq global pauza (D-60). Takroriy chaqiruv pauzani uzaytiradi. */
export async function pauseTutorLogin(now = new Date()): Promise<void> {
  await db.insert(rateLimitHits).values({ key: PAUSE_KEY, at: now });
}

/** Pauza holati (UI/monitoring uchun). */
export async function tutorLoginPausedUntil(now = new Date()): Promise<Date | null> {
  const [p] = await db
    .select({ at: rateLimitHits.at })
    .from(rateLimitHits)
    .where(and(eq(rateLimitHits.key, PAUSE_KEY), gte(rateLimitHits.at, new Date(now.getTime() - TUTOR_LOGIN_PAUSE_MS))))
    .orderBy(sql`${rateLimitHits.at} desc`)
    .limit(1);
  return p ? new Date(new Date(p.at).getTime() + TUTOR_LOGIN_PAUSE_MS) : null;
}

export async function recordTutorLoginSuccess(login: string): Promise<void> {
  await resetRateLimit(RATE_RULES.tutorLoginFailByLogin, login);
}
