/**
 * D-121 · Foydalanuvchi ↔ Telegram bog'lash.
 *  - `issueLinkToken(userId)` — bir martalik token (24 bayt base64url = 32 belgi, Telegram `start` parametri ≤ 64 [A-Za-z0-9_-]),
 *    DB'da faqat sha256, 15 daqiqa; yangi token avvalgi ishlatilmaganlarini bekor qiladi.
 *  - `consumeLinkToken(token, chatId)` — `/start <token>`: token yaroqli → `user_telegram` (chat boshqa foydalanuvchida bo'lsa —
 *    o'sha bog'lanish olib tashlanadi: bitta chat = bitta foydalanuvchi).
 *  - `unlinkChat(chatId)` — `/stop`; `unlinkUser(userId)` — profil sahifasidan.
 * chat_id hech qachon log/audit/javobga chiqmaydi.
 */
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, ne } from "drizzle-orm";
import { db } from "../../db/client";
import { telegramLinkTokens, userTelegram } from "../../db/schema/notify";
import { users } from "../../db/schema/auth";
import { writeAudit } from "../auth/audit";
import { botStatusOf, deepLink, loadBotConfig } from "./bot";

export const LINK_TOKEN_TTL_MS = 15 * 60_000;
export const LINK_TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;

export const hashLinkToken = (t: string) => createHash("sha256").update(`tg-link:${t}`).digest("hex");

export type IssueLinkResult =
  | { status: "ok"; url: string; expiresAt: string }
  | { status: "not_configured" | "no_username"; message: string };

export async function issueLinkToken(userId: string, now = new Date()): Promise<IssueLinkResult> {
  const cfg = await loadBotConfig(db);
  const st = botStatusOf(cfg);
  if (!st.configured) return { status: "not_configured", message: st.message };
  if (!st.username) return { status: "no_username", message: st.message };
  const token = randomBytes(24).toString("base64url");
  const expiresAt = new Date(now.getTime() + LINK_TOKEN_TTL_MS);
  await db.update(telegramLinkTokens).set({ usedAt: now }).where(and(eq(telegramLinkTokens.userId, userId), isNull(telegramLinkTokens.usedAt)));
  await db.insert(telegramLinkTokens).values({ tokenHash: hashLinkToken(token), userId, expiresAt, createdAt: now });
  await writeAudit({ action: "telegram.link_issued", entity: "user", entityId: userId, actorUserId: userId });
  return { status: "ok", url: deepLink(st.username, token), expiresAt: expiresAt.toISOString() };
}

export type ConsumeResult = { status: "linked"; userId: string; name: string } | { status: "invalid" | "expired" | "used" };

export async function consumeLinkToken(token: string, chatId: string, now = new Date()): Promise<ConsumeResult> {
  if (!LINK_TOKEN_RE.test(token)) return { status: "invalid" };
  return db.transaction(async (tx) => {
    const [t] = await tx.select().from(telegramLinkTokens).where(eq(telegramLinkTokens.tokenHash, hashLinkToken(token))).limit(1);
    if (!t) return { status: "invalid" as const };
    if (t.usedAt) return { status: "used" as const };
    if (t.expiresAt.getTime() <= now.getTime()) return { status: "expired" as const };
    await tx.update(telegramLinkTokens).set({ usedAt: now }).where(eq(telegramLinkTokens.tokenHash, t.tokenHash));
    // Bitta chat — bitta foydalanuvchi: chat boshqa hisobga bog'langan bo'lsa ajratiladi.
    await tx.delete(userTelegram).where(and(eq(userTelegram.chatId, chatId), ne(userTelegram.userId, t.userId)));
    await tx
      .insert(userTelegram)
      .values({ userId: t.userId, chatId, linkedAt: now, blocked: false })
      .onConflictDoUpdate({ target: userTelegram.userId, set: { chatId, linkedAt: now, blocked: false } });
    const [u] = await tx.select({ name: users.name }).from(users).where(eq(users.id, t.userId)).limit(1);
    return { status: "linked" as const, userId: t.userId, name: u?.name ?? "" };
  }).then(async (r) => {
    if (r.status === "linked") await writeAudit({ action: "telegram.linked", entity: "user", entityId: r.userId, actorUserId: r.userId });
    return r;
  });
}

export async function unlinkChat(chatId: string): Promise<boolean> {
  const rows = await db.delete(userTelegram).where(eq(userTelegram.chatId, chatId)).returning({ userId: userTelegram.userId });
  for (const r of rows) await writeAudit({ action: "telegram.unlinked", entity: "user", entityId: r.userId, actorUserId: r.userId, after: { via: "bot_stop" } });
  return rows.length > 0;
}

export async function unlinkUser(userId: string, meta: { ip?: string | null; userAgent?: string | null; requestId?: string | null } = {}): Promise<boolean> {
  const rows = await db.delete(userTelegram).where(eq(userTelegram.userId, userId)).returning({ userId: userTelegram.userId });
  if (rows.length) await writeAudit({ action: "telegram.unlinked", entity: "user", entityId: userId, actorUserId: userId, after: { via: "profile" }, ...meta });
  return rows.length > 0;
}

export type TelegramLinkView = { linked: boolean; blocked: boolean; linkedAt: string | null };

export async function telegramLinkOf(userId: string): Promise<TelegramLinkView> {
  const [r] = await db.select({ linkedAt: userTelegram.linkedAt, blocked: userTelegram.blocked }).from(userTelegram).where(eq(userTelegram.userId, userId)).limit(1);
  return r ? { linked: true, blocked: r.blocked, linkedAt: r.linkedAt.toISOString() } : { linked: false, blocked: false, linkedAt: null };
}

/** Faqat server ichida (outbox): chat id. */
export async function chatIdOf(userId: string): Promise<string | null> {
  const [r] = await db.select({ chatId: userTelegram.chatId, blocked: userTelegram.blocked }).from(userTelegram).where(eq(userTelegram.userId, userId)).limit(1);
  return r && !r.blocked ? r.chatId : null;
}
