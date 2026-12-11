/**
 * D-121 · Telegram bot yangilanishlari (webhook va dev long-polling uchun umumiy).
 *  /start <token> — hisobni bog'lash (bir martalik token, 15 daq); /start (tokensiz) — yo'riqnoma; /stop — uzish.
 * Faqat shaxsiy chatlar (guruh/kanal e'tiborsiz). Javob — Bot API metod obyekti: webhook'da HTTP javobining o'zi bo'ladi
 * (Telegram'ga qo'shimcha so'rov yo'q), polling'da `telegramCall` bilan yuboriladi. chat_id log/auditga yozilmaydi.
 */
import "server-only";
import { consumeLinkToken, unlinkChat } from "./link";

export type TgUpdate = {
  update_id?: number;
  message?: { chat?: { id?: number | string; type?: string }; text?: string };
};

export type TgReply = { method: "sendMessage"; chat_id: string; text: string } | null;

const HELP =
  "Tyutor ERP bildirishnomalari boti.\n" +
  "Ulash: ilovada Sozlamalar → Profil → \"Telegram'ni ulash\" tugmasini bosing va havolani oching.\n" +
  "/stop — bildirishnomalarni to'xtatish (hisobni uzish).";

export async function handleTelegramUpdate(u: TgUpdate, now = new Date()): Promise<TgReply> {
  const chat = u.message?.chat;
  const text = typeof u.message?.text === "string" ? u.message.text.trim() : "";
  if (!chat || chat.type !== "private" || chat.id === undefined || !text) return null;
  const chatId = String(chat.id);
  if (!/^-?\d{1,20}$/.test(chatId)) return null;
  const reply = (t: string): TgReply => ({ method: "sendMessage", chat_id: chatId, text: t });

  const [cmdRaw, arg] = text.split(/\s+/, 2);
  const cmd = cmdRaw.replace(/@\w+$/, "").toLowerCase();
  if (cmd === "/start") {
    if (!arg) return reply(HELP);
    const r = await consumeLinkToken(arg, chatId, now);
    switch (r.status) {
      case "linked":
        return reply(`Hisobingiz bog'landi${r.name ? `: ${r.name}` : ""}.\nQaysi xabarlarni olishni ilovadagi Profil sahifasida sozlang. To'xtatish: /stop`);
      case "expired":
        return reply("Havola muddati tugagan (15 daqiqa). Ilovadan yangi havola oling.");
      case "used":
        return reply("Bu havola allaqachon ishlatilgan. Ilovadan yangi havola oling.");
      default:
        return reply("Havola yaroqsiz. Ilovadan yangi havola oling.");
    }
  }
  if (cmd === "/stop") {
    const ok = await unlinkChat(chatId);
    return reply(ok ? "Hisob uzildi — xabarlar endi yuborilmaydi. Qayta ulash uchun ilovadan yangi havola oling." : "Bu chat hech bir hisobga bog'lanmagan.");
  }
  return reply(HELP);
}
