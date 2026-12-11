import type { Metadata } from "next";
import { Alert, Badge, Button, Card, formatDateTime, PageHeader } from "@/components/ui";
import { requirePageUser } from "@/server/auth";
import { db } from "@/db/client";
import { botStatusOf, loadBotConfig } from "@/server/notify/bot";
import { telegramLinkOf } from "@/server/notify/link";
import { getGlobalTypes, getUserPrefs } from "@/server/notify/notify";
import { NOTIFY_TYPE_META, typesForRoles } from "@/server/notify/types";
import { isFeatureEnabled } from "@/server/settings";
import { setPrefAction, unlinkTelegramAction } from "./actions";
import { TelegramLinkButton } from "./ProfileClient";

export const metadata: Metadata = { title: "Profil: Telegram" };
export const dynamic = "force-dynamic";

/** D-121 · `/settings/profile` — har bir foydalanuvchi: Telegram bog'lash va xabar turlari. */
export default async function ProfilePage() {
  const s = await requirePageUser(undefined, "/settings/profile");
  const roles = [...new Set(s.grants.map((g) => g.role))];
  const [cfg, link, prefs, global, flag] = await Promise.all([
    loadBotConfig(db).catch(() => null),
    telegramLinkOf(s.userId),
    getUserPrefs(s.userId),
    getGlobalTypes(),
    isFeatureEnabled("notify.telegram"),
  ]);
  const bot = botStatusOf(cfg);
  const types = typesForRoles(roles);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Profil: Telegram" description="Telegram bildirishnomalari sozlamalari (faqat o'zingiz uchun)." />

      <Card title="Telegram">
        <div className="flex flex-col gap-3 text-sm">
          {!bot.configured ? (
            <Alert tone="warning" title="Telegram sozlanmagan">
              {bot.message}
            </Alert>
          ) : bot.reason === "no_username" ? (
            <Alert tone="warning">{bot.message}</Alert>
          ) : !flag ? (
            <Alert tone="info">Telegram xabarlari administrator tomonidan vaqtincha o&apos;chirilgan (bog&apos;lash ishlaydi).</Alert>
          ) : null}
          <p className="m-0 flex flex-wrap items-center gap-2">
            Holat:{" "}
            {link.linked ? (
              <Badge tone={link.blocked ? "warning" : "success"}>{link.blocked ? "Bot bloklangan — qayta /start bosing" : "Bog'langan"}</Badge>
            ) : (
              <Badge tone="neutral">Bog&apos;lanmagan</Badge>
            )}
            {link.linkedAt ? <span className="text-muted">({formatDateTime(link.linkedAt)})</span> : null}
          </p>
          <div className="flex flex-wrap items-start gap-3">
            <TelegramLinkButton disabled={!bot.configured || bot.reason !== "ok"} relink={link.linked} />
            {link.linked ? (
              <form action={unlinkTelegramAction}>
                <Button type="submit" variant="danger" iconLeft="x">
                  Uzish
                </Button>
              </form>
            ) : null}
          </div>
          <p className="m-0 text-xs text-subtle">Botda /stop yozsangiz ham hisob uziladi. Xabarlarda faqat ism va sonlar bo&apos;ladi (pasport/telefon yo&apos;q).</p>
        </div>
      </Card>

      <Card title="Xabar turlari (Telegram)">
        {types.length === 0 ? (
          <p className="m-0 text-sm text-muted">Rolingiz uchun Telegram xabar turlari yo&apos;q.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-line-subtle p-0">
            {types.map((t) => {
              const on = prefs[t];
              const g = global[t];
              return (
                <li key={t} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="m-0 text-sm font-medium text-fg">{NOTIFY_TYPE_META[t].label}</p>
                    <p className="m-0 text-xs text-muted">{NOTIFY_TYPE_META[t].description}</p>
                    {!g ? <p className="m-0 text-xs text-warning-fg">Administrator tomonidan o&apos;chirilgan</p> : null}
                  </div>
                  <form action={setPrefAction} className="flex items-center gap-2">
                    <input type="hidden" name="type" value={t} />
                    <input type="hidden" name="on" value={on ? "0" : "1"} />
                    <Badge tone={on ? "success" : "neutral"}>{on ? "Yoqilgan" : "O'chirilgan"}</Badge>
                    <Button type="submit" size="sm" aria-label={`${NOTIFY_TYPE_META[t].label}: ${on ? "o'chirish" : "yoqish"}`}>
                      {on ? "O'chirish" : "Yoqish"}
                    </Button>
                  </form>
                </li>
              );
            })}
          </ul>
        )}
        <p className="m-0 mt-2 text-xs text-subtle">Ilova ichidagi bildirishnomalar har doim yoziladi; bu kalitlar faqat Telegram&apos;ga yuborishni boshqaradi.</p>
      </Card>

    </div>
  );
}
