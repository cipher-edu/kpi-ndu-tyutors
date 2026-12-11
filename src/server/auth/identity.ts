/**
 * Identity linking (§4.4, D-07, D-08). `items[0]` TAQIQLANGAN: moslik faqat UNIQUE kalitlar bo'yicha
 * (`user_identities(provider, external_id)`, `employees.hemis_id`, `tutors.hemis_tutor_id`, `users.employee_id`).
 * Bir nechta mos yozuv — hech qachon "birinchisi" olinmaydi (UNIQUE bo'lgani uchun aslida 0/1; himoya baribir bor).
 *
 * | identity bor, active/pending            | kirish; profil (ism/email/rasm) yangilanadi
 * | identity bor, blocked                   | blocked
 * | identity yo'q, users.employee_id mos     | identity bog'lanadi (status — admin qo'ygani)
 * | identity yo'q, employees.hemis_id mos    | yangi users(pending, ROLLARSIZ) + identity
 * | mos yozuv yo'q                          | not_participant
 * | tyutor login, profil groups bo'sh emas  | `tutor` roli source=hemis_tutor, scope self (yagona avtomatik rol); bo'shasa valid_to bilan yopiladi
 */
import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { userIdentities, userRoles, users, type IdentityProvider, type UserStatus } from "../../db/schema/auth";
import { employees, tutors } from "../../db/schema/people";
import type { OAuthUser, TutorProfile } from "../hemis/schemas";
import { isDevLogin } from "./dev-login";

export type LinkResult =
  | { kind: "ok"; userId: string; status: UserStatus; created: boolean; roleChanged: boolean }
  | { kind: "blocked"; userId: string }
  | { kind: "not_participant" };

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function normalizeLogin(v: string): string {
  return v.trim().toLowerCase().slice(0, 120);
}

async function findIdentity(tx: Tx, provider: IdentityProvider, externalId: string) {
  const rows = await tx
    .select({ userId: users.id, status: users.status })
    .from(userIdentities)
    .innerJoin(users, eq(users.id, userIdentities.userId))
    .where(and(eq(userIdentities.provider, provider), eq(userIdentities.externalId, externalId)))
    .limit(2);
  return rows.length === 1 ? rows[0] : null;
}

async function uniqueLogin(tx: Tx, base: string, suffix: string): Promise<string> {
  const login = normalizeLogin(base) || `hemis-${suffix}`;
  const [taken] = await tx.select({ id: users.id }).from(users).where(eq(users.login, login)).limit(1);
  return taken ? `${login}#${suffix}` : login;
}

async function addIdentity(tx: Tx, userId: string, provider: IdentityProvider, externalId: string, now: Date) {
  await tx.insert(userIdentities).values({ userId, provider, externalId, lastSeenAt: now });
}

type Profile = { name: string; email?: string | null; pictureUrl?: string | null; phone?: string | null };

async function touchProfile(tx: Tx, userId: string, provider: IdentityProvider, externalId: string, p: Profile, now: Date) {
  await tx
    .update(users)
    .set({
      name: p.name.slice(0, 300),
      ...(p.email ? { email: p.email.slice(0, 200) } : {}),
      ...(p.pictureUrl ? { pictureUrl: p.pictureUrl.slice(0, 500) } : {}),
      lastLoginAt: now,
    })
    .where(eq(users.id, userId));
  await tx
    .update(userIdentities)
    .set({ lastSeenAt: now })
    .where(and(eq(userIdentities.provider, provider), eq(userIdentities.externalId, externalId)));
}

/**
 * Employee topilganda: oldindan yaratilgan user (users.employee_id) → bog'lash; yo'q → yangi user.
 */
async function linkByEmployee(
  tx: Tx,
  employeeId: string,
  provider: IdentityProvider,
  externalId: string,
  login: string,
  p: Profile,
  newStatus: UserStatus,
  now: Date,
): Promise<LinkResult> {
  const pre = await tx.select({ id: users.id, status: users.status }).from(users).where(eq(users.employeeId, employeeId)).limit(2);
  if (pre.length > 1) return { kind: "not_participant" };
  if (pre.length === 1) {
    await addIdentity(tx, pre[0].id, provider, externalId, now);
    if (pre[0].status === "blocked") return { kind: "blocked", userId: pre[0].id };
    await touchProfile(tx, pre[0].id, provider, externalId, p, now);
    return { kind: "ok", userId: pre[0].id, status: pre[0].status, created: false, roleChanged: false };
  }
  const [u] = await tx
    .insert(users)
    .values({
      employeeId,
      login: await uniqueLogin(tx, login, `${provider}-${externalId}`),
      name: p.name.slice(0, 300),
      email: p.email ?? null,
      pictureUrl: p.pictureUrl ?? null,
      status: newStatus,
      lastLoginAt: now,
    })
    .returning({ id: users.id, status: users.status });
  await addIdentity(tx, u.id, provider, externalId, now);
  return { kind: "ok", userId: u.id, status: u.status, created: true, roleChanged: false };
}

/** F.I.O. tokenlari: katta harf, apostrof turlari birlashtirilgan, "O'G'LI/QIZI" kabi qo'shimchalarsiz. */
export function nameTokens(v: string | null | undefined): string[] {
  return String(v ?? "")
    .toLocaleUpperCase("uz")
    .replace(/[‘’ʻʼ`´']/g, "'")
    .split(/[\s.,]+/)
    .filter((w) => w.length >= 2 && !["O'G'LI", "QIZI", "OGLI", "UGLI", "KIZI"].includes(w));
}

/** OAuth ismi xodim F.I.O.siga mosmi: OAuth'dagi kamida 2 token (ism + familiya) xodim tokenlari ichida. */
export function samePerson(oauthName: string | null | undefined, employeeName: string): boolean {
  const a = nameTokens(oauthName);
  const b = new Set(nameTokens(employeeName));
  if (a.length < 2) return false;
  return a.filter((w) => b.has(w)).length >= Math.min(2, a.length);
}

export async function matchEmployee(tx: Tx, info: OAuthUser): Promise<string | null> {
  const name = info.name ?? null;
  const toks = nameTokens(name);
  if (toks.length < 2) return null;
  // id bo'yicha nomzod — faqat ism ham mos bo'lsa
  const byId = await tx.select({ id: employees.id, fullName: employees.fullName }).from(employees).where(eq(employees.hemisId, Number(info.id))).limit(1);
  // ism bo'yicha nomzodlar: familiya (eng uzun token emas — har bir token) bo'yicha LIKE, keyin aniq tekshiruv
  const cands = await tx
    .select({ id: employees.id, fullName: employees.fullName })
    .from(employees)
    .where(and(...toks.slice(0, 2).map((t) => sql`upper(${employees.fullName}) like ${"%" + t.replace(/'/g, "_") + "%"}`)))
    .limit(20);
  const matches = cands.filter((c) => samePerson(name, c.fullName));
  const uniq = [...new Set(matches.map((m) => m.id))];
  if (uniq.length === 1) return uniq[0];
  if (uniq.length > 1 && byId[0] && uniq.includes(byId[0].id)) return byId[0].id;
  return null;
}

/**
 * D-76: foydalanuvchi bog'langan xodim F.I.O.si OAuth ismiga mos kelmasa — to'g'ri xodimga qayta bog'lash
 * (noto'g'ri tyutor bog'lanishi uziladi, to'g'ri tyutor bo'sh bo'lsa bog'lanadi, tyutor roli aks holda yopiladi, audit).
 * Har kirishda va tungi tekshiruvda chaqiriladi.
 */
export async function relinkIfMismatch(tx: Tx, userId: string, info: Pick<OAuthUser, "id" | "name">, now: Date): Promise<boolean> {
  const [cur] = await tx
    .select({ employeeId: users.employeeId, name: employees.fullName })
    .from(users)
    .leftJoin(employees, eq(employees.id, users.employeeId))
    .where(eq(users.id, userId))
    .limit(1);
  if (cur?.name && samePerson(info.name, cur.name)) return false;
  const right = await matchEmployee(tx, info as OAuthUser);
  if (cur && right === cur.employeeId) return false;
  await tx.update(tutors).set({ userId: null }).where(eq(tutors.userId, userId));
  await tx.update(users).set({ employeeId: right }).where(eq(users.id, userId));
  let tutorLinked = false;
  if (right) {
    const t = await tx.update(tutors).set({ userId }).where(and(eq(tutors.employeeId, right), isNull(tutors.userId))).returning({ id: tutors.id });
    tutorLinked = t.length > 0;
  }
  if (!tutorLinked)
    await tx.update(userRoles).set({ validTo: now }).where(and(eq(userRoles.userId, userId), eq(userRoles.role, "tutor"), eq(userRoles.source, "hemis_tutor"), isNull(userRoles.validTo)));
  await tx.execute(sql`insert into audit_log (actor_label, action, entity, entity_id, after) values ('system:D-76', 'auth.employee_relinked', 'user', ${userId}, ${JSON.stringify({ fromEmployee: cur?.employeeId ?? null, toEmployee: right, tutorLinked })}::jsonb)`);
  console.warn(JSON.stringify({ level: "warn", event: "auth.employee_relinked", tutorLinked, matched: !!right }));
  return true;
}

/** D-76: tungi tekshiruv — HEMIS orqali kirgan barcha foydalanuvchilar bog'lanishi F.I.O. bo'yicha to'g'rimi. */
export async function verifyAllUserLinks(now = new Date()): Promise<{ checked: number; relinked: number }> {
  const rows = await db
    .select({ id: users.id, name: users.name, ext: userIdentities.externalId })
    .from(users)
    .innerJoin(userIdentities, and(eq(userIdentities.userId, users.id), eq(userIdentities.provider, "oauth_employee")))
    .where(sql`${users.login} not like 'dev:%'`);
  let relinked = 0;
  for (const r of rows) if (await db.transaction((tx) => relinkIfMismatch(tx, r.id, { id: Number(r.ext), name: r.name }, now))) relinked++;
  return { checked: rows.length, relinked };
}

/** OAuth xodim portali. Avtomatik rol YO'Q (D-08) — yangi foydalanuvchi `pending`. */
export async function linkOAuthEmployee(info: OAuthUser, now = new Date()): Promise<LinkResult> {
  const externalId = String(info.id);
  const profile: Profile = { name: info.name ?? info.login ?? externalId, email: info.email, pictureUrl: info.picture, phone: info.phone };
  return db.transaction(async (tx) => {
    const found = await findIdentity(tx, "oauth_employee", externalId);
    let res: LinkResult;
    if (found) {
      if (found.status === "blocked") return { kind: "blocked", userId: found.userId };
      await touchProfile(tx, found.userId, "oauth_employee", externalId, profile, now);
      await relinkIfMismatch(tx, found.userId, info, now);
      res = { kind: "ok", userId: found.userId, status: found.status, created: false, roleChanged: false };
    } else {
      // D-76: OAuth `id` — HEMIS FOYDALANUVCHI hisobi id'si, xodim (employee-list) id'si EMAS (tasodifan boshqa xodimga
      // to'g'ri kelishi mumkin — 2026-12-11 hodisasi). Xodim F.I.O. bo'yicha YAGONA moslik bilan topiladi; id faqat ism ham mos kelsa.
      const empId = await matchEmployee(tx, info);
      if (!empId) return { kind: "not_participant" };
      res = await linkByEmployee(tx, empId, "oauth_employee", externalId, info.login ?? externalId, profile, "pending", now);
    }
    return devAutoApprove(tx, res, now);
  });
}

/**
 * VAQTINCHA (foydalanuvchi qarori, D-69): `DEV_AUTO_APPROVE=true` VA `NODE_ENV=development` bo'lsa — HEMIS orqali kirgan
 * `pending` xodim darhol `active`; HEMIS'da tyutor bo'lsa `tutor` roli (scope self) beriladi. Prod'da HECH QACHON ishlamaydi.
 */
async function devAutoApprove(tx: Tx, res: LinkResult, now: Date): Promise<LinkResult> {
  if (res.kind !== "ok" || res.status !== "pending") return res;
  if (process.env.NODE_ENV !== "development" || process.env.DEV_AUTO_APPROVE !== "true") return res;
  await tx.update(users).set({ status: "active" }).where(eq(users.id, res.userId));
  const [u] = await tx.select({ employeeId: users.employeeId }).from(users).where(eq(users.id, res.userId)).limit(1);
  let roleChanged = false;
  if (u?.employeeId) {
    const [t] = await tx.select({ id: tutors.id, userId: tutors.userId }).from(tutors).where(eq(tutors.employeeId, u.employeeId)).limit(1);
    if (t) {
      if (!t.userId) await tx.update(tutors).set({ userId: res.userId }).where(and(eq(tutors.id, t.id), isNull(tutors.userId)));
      const has = await tx.select({ id: userRoles.id }).from(userRoles).where(and(eq(userRoles.userId, res.userId), eq(userRoles.role, "tutor"), isNull(userRoles.validTo))).limit(1);
      if (!has.length) {
        await tx.insert(userRoles).values({ userId: res.userId, role: "tutor", scopeKind: "self", source: "hemis_tutor", validFrom: now });
        roleChanged = true;
      }
    }
  }
  console.warn(JSON.stringify({ level: "warn", event: "auth.dev_auto_approve", userId: res.userId, tutorRole: roleChanged }));
  return { ...res, status: "active", roleChanged: res.roleChanged || roleChanged };
}

/**
 * Tyutor login/parol. Moslik: `tutors.hemis_tutor_id = tutor.id` (B1 sync) → employee → user.
 * OAuth `user.id` va `tutor.id` bir xilligi tasdiqlanmagan (Q-03) — shuning uchun employees.hemis_id bilan
 * TAXMINIY moslash qilinmaydi.
 */
export async function linkTutor(profile: TutorProfile, login: string, now = new Date()): Promise<LinkResult> {
  const externalId = String(profile.tutor.id);
  const p: Profile = { name: profile.tutor.full_name, email: profile.tutor.email };
  const hasGroups = profile.groups.length > 0;
  return db.transaction(async (tx) => {
    let res: LinkResult;
    const found = await findIdentity(tx, "tutor_api", externalId);
    const trow = await tx
      .select({ id: tutors.id, employeeId: tutors.employeeId, userId: tutors.userId })
      .from(tutors)
      .where(eq(tutors.hemisTutorId, profile.tutor.id))
      .limit(2);
    let tutorRow = trow.length === 1 ? trow[0] : null;
    if (tutorRow) {
      // D-76: Tutor API tutor.id ↔ tutors.hemis_tutor_id moslikni F.I.O. bilan tasdiqlash
      const [emp] = await tx.select({ name: employees.fullName }).from(employees).where(eq(employees.id, tutorRow.employeeId)).limit(1);
      if (!emp || !samePerson(profile.tutor.full_name, emp.name)) tutorRow = null;
    }
    if (found) {
      if (found.status === "blocked") return { kind: "blocked", userId: found.userId };
      await touchProfile(tx, found.userId, "tutor_api", externalId, p, now);
      res = { kind: "ok", userId: found.userId, status: found.status, created: false, roleChanged: false };
    } else {
      if (!tutorRow) return { kind: "not_participant" };
      res = await linkByEmployee(tx, tutorRow.employeeId, "tutor_api", externalId, login, p, hasGroups ? "active" : "pending", now);
      if (res.kind !== "ok") return res;
    }
    if (tutorRow && !tutorRow.userId) {
      await tx.update(tutors).set({ userId: res.userId }).where(and(eq(tutors.id, tutorRow.id), isNull(tutors.userId)));
    } else if (tutorRow && tutorRow.userId !== res.userId) {
      // DEV login (`dev:tutor:<id>`, faqat local) egallagan bog'lanishni real tyutor o'ziga oladi; real user'niki — tegilmaydi.
      const [holder] = await tx.select({ login: users.login }).from(users).where(eq(users.id, tutorRow.userId!)).limit(1);
      if (holder && isDevLogin(holder.login)) {
        await tx.update(tutors).set({ userId: res.userId }).where(and(eq(tutors.id, tutorRow.id), eq(tutors.userId, tutorRow.userId!)));
      }
    }
    const roleChanged = await syncTutorRole(tx, res.userId, hasGroups, now);
    let status = res.status;
    if (hasGroups && status === "pending") {
      await tx.update(users).set({ status: "active" }).where(eq(users.id, res.userId));
      status = "active";
    }
    return { ...res, status, roleChanged: roleChanged || status !== res.status };
  });
}

/** `tutor` roli (source=hemis_tutor, scope self): guruh bor → ochiladi; yo'q → valid_to bilan yopiladi. */
async function syncTutorRole(tx: Tx, userId: string, hasGroups: boolean, now: Date): Promise<boolean> {
  const active = await tx
    .select({ id: userRoles.id, source: userRoles.source })
    .from(userRoles)
    .where(and(eq(userRoles.userId, userId), eq(userRoles.role, "tutor"), isNull(userRoles.validTo)));
  if (hasGroups) {
    if (active.length > 0) return false;
    await tx.insert(userRoles).values({ userId, role: "tutor", scopeKind: "self", source: "hemis_tutor", validFrom: now });
    return true;
  }
  const auto = active.filter((r) => r.source === "hemis_tutor");
  if (auto.length === 0) return false;
  for (const r of auto) await tx.update(userRoles).set({ validTo: now }).where(eq(userRoles.id, r.id));
  return true;
}

/**
 * Bootstrap (direktor qarori D-60d; D-70 — ID to'qnashuvi tufayli qayta nomlandi): `BOOTSTRAP_FIRST_SUPERADMIN=true` bo'lsa VA tizimda hali faol superadmin
 * bo'lmasa — HEMIS OAuth orqali kirgan birinchi xodim (employees jadvalida bo'lmasa ham) `active` + `superadmin`
 * (global, source=seed) bo'ladi. Birinchi superadmin paydo bo'lgach o'z-o'zidan ishlamaydi. Prod'da o'chiq turadi.
 */
export async function bootstrapFirstSuperadmin(info: OAuthUser, now = new Date()): Promise<LinkResult | null> {
  if (process.env.BOOTSTRAP_FIRST_SUPERADMIN !== "true") return null;
  const externalId = String(info.id);
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: userRoles.id })
      .from(userRoles)
      .where(and(eq(userRoles.role, "superadmin"), isNull(userRoles.validTo)))
      .limit(1);
    if (existing.length > 0) return null;
    if (await findIdentity(tx, "oauth_employee", externalId)) return null;
    const [u] = await tx
      .insert(users)
      .values({
        login: await uniqueLogin(tx, info.login ?? `hemis-${externalId}`, `oauth_employee-${externalId}`),
        name: (info.name ?? info.login ?? externalId).slice(0, 300),
        email: info.email ?? null,
        pictureUrl: info.picture ?? null,
        status: "active",
        lastLoginAt: now,
      })
      .returning({ id: users.id });
    await addIdentity(tx, u.id, "oauth_employee", externalId, now);
    await tx.insert(userRoles).values({ userId: u.id, role: "superadmin", scopeKind: "global", source: "seed", basisDoc: "bootstrap" });
    return { kind: "ok", userId: u.id, status: "active", created: true, roleChanged: true } as LinkResult;
  });
}
