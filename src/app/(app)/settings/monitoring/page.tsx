import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Badge, Button, Card, formatDateTime, formatNumber, Input, PageHeader } from "@/components/ui";
import { hasPermission, requirePageUser } from "@/server/auth";
import { notifyAdminView } from "@/server/notify/admin";
import { NOTIFY_TYPE_META, NOTIFY_TYPES } from "@/server/notify/types";
import { installWebhookAction, runChecksAction, saveBotMetaAction, setGlobalTypeAction } from "./actions";

export const metadata: Metadata = { title: "Monitoring va bildirishnomalar" };
export const dynamic = "force-dynamic";

const KIND_LABEL: Record<string, string> = { sync_failed: "Sinxron", hemis_auth: "HEMIS 401/403", upload: "Disk/yuklash", health: "Health", http_5xx: "5xx" };

/**
 * D-121 · `/settings/monitoring` (superadmin): tizim holati (tekshiruvlar), so'nggi ogohlantirishlar (6 soat bostirish),
 * Telegram bot holati va webhook, xabar turlarining global kalitlari, navbat statistikasi.
 */
export default async function MonitoringSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = await requirePageUser("security.manage", "/settings/monitoring");
  const sp = await searchParams;
  const msg = typeof sp.msg === "string" ? sp.msg : null;
  const v = await notifyAdminView(s);
  const canWrite = hasPermission(s, "integrations.manage");
  const msgText = msg === "checked" ? "Tekshiruv bajarildi." : msg === "meta_saved" ? "Bot sozlamalari saqlandi." : msg;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Monitoring va bildirishnomalar" description="Tizim holati, ogohlantirishlar (superadmin'larga Telegram + ilova), Telegram bot va xabar turlari." />
      {msgText ? <Alert tone="info">{msgText}</Alert> : null}

      <Card
        title="Holat"
        actions={
          <form action={runChecksAction}>
            <Button type="submit" size="sm" iconLeft="refresh">
              Hozir tekshirish
            </Button>
          </form>
        }
      >
        <ul className="m-0 flex list-none flex-col divide-y divide-line-subtle p-0">
          {v.checks.map((c) => (
            <li key={c.kind} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <span className="font-medium text-fg">{c.label}</span>
              <span className="flex items-center gap-2">
                <span className="text-muted">{c.detail}</span>
                <Badge tone={c.ok ? "success" : "danger"}>{c.ok ? "Yaxshi" : "Muammo"}</Badge>
              </span>
            </li>
          ))}
        </ul>
        <p className="m-0 mt-2 text-xs text-subtle">Avtomatik tekshiruv har 5 daqiqada; bir xil ogohlantirish 6 soat ichida qayta yuborilmaydi.</p>
      </Card>

      <Card title="So'nggi ogohlantirishlar">
        {v.alerts.length === 0 ? (
          <p className="m-0 text-sm text-muted">Ogohlantirish yo&apos;q.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-2 pr-3 font-medium">Tur</th>
                  <th className="py-2 pr-3 font-medium">Ogohlantirish</th>
                  <th className="py-2 pr-3 font-medium">Oxirgi</th>
                  <th className="py-2 pr-3 text-right font-medium">Takror / bostirilgan</th>
                  <th className="py-2 font-medium">Holat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {v.alerts.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 pr-3">
                      <Badge tone={a.severity === "critical" ? "danger" : "warning"} size="sm">
                        {KIND_LABEL[a.kind] ?? a.kind}
                      </Badge>
                    </td>
                    <td className="py-2 pr-3">
                      <span className="text-fg">{a.title}</span>
                      {a.body ? <span className="block text-xs text-muted">{a.body}</span> : null}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap text-muted">{formatDateTime(a.lastAt)}</td>
                    <td className="te-num py-2 pr-3 text-right">
                      {formatNumber(a.occurrences)} / {formatNumber(a.suppressed)}
                    </td>
                    <td className="py-2">{a.resolvedAt ? <Badge tone="success" size="sm">Tuzaldi</Badge> : <Badge tone="danger" size="sm">Faol</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Telegram bot">
        <div className="flex flex-col gap-4 text-sm">
          {!v.bot.configured ? (
            <Alert tone="warning" title="Telegram sozlanmagan">
              {v.bot.message}{" "}
              <Link href="/settings/integrations" className="text-link underline">
                Integratsiyalar
              </Link>
            </Alert>
          ) : (
            <p className="m-0 flex flex-wrap items-center gap-2">
              <Badge tone={v.bot.reason === "ok" ? "success" : "warning"}>{v.bot.reason === "ok" ? "Sozlangan" : "Bot nomi kerak"}</Badge>
              <span className="text-muted">{v.bot.message}</span>
              <span className="text-muted">· Adminlar chati: {v.bot.adminChat ? "bor" : "yo'q"}</span>
            </p>
          )}
          <p className="m-0 text-muted">
            Telegram xabarlari flagi (notify.telegram): <strong className="text-fg">{v.telegramFlag ? "yoqilgan" : "o'chirilgan"}</strong> ·{" "}
            <Link href="/settings/features" className="text-link underline">
              Funksiya kalitlari
            </Link>{" "}
            · Bog&apos;langan foydalanuvchilar: <strong className="te-num text-fg">{formatNumber(v.linkedUsers)}</strong>
          </p>
          {canWrite ? (
            <form action={saveBotMetaAction} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <label className="flex flex-col gap-1">
                <span className="font-medium">Bot nomi (username)</span>
                <Input name="botUsername" placeholder="masalan: tyutor_erp_bot" defaultValue={v.bot.configured ? (v.bot.username ?? "") : ""} disabled={!v.bot.configured} autoComplete="off" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium">Adminlar chati ID (ixtiyoriy)</span>
                <Input name="adminChatId" placeholder="-1001234567890" disabled={!v.bot.configured} autoComplete="off" inputMode="numeric" />
              </label>
              <Button type="submit" disabled={!v.bot.configured}>
                Saqlash
              </Button>
            </form>
          ) : null}
          <div className="flex flex-col gap-1">
            <p className="m-0 font-medium">Webhook</p>
            <p className="m-0 break-all font-mono text-xs text-muted">{v.webhook.url ?? "APP_ORIGIN sozlanmagan"}</p>
            <p className="m-0 text-xs text-subtle">
              Maxfiy sarlavha (X-Telegram-Bot-Api-Secret-Token) tokendan HMAC bilan avtomatik hosil qilinadi. Dev (http) muhitida webhook o&apos;rniga TELEGRAM_POLLING=true.
            </p>
            {canWrite ? (
              <form action={installWebhookAction}>
                <Button type="submit" size="sm" disabled={!v.bot.configured || !v.webhook.https}>
                  Webhookni o&apos;rnatish
                </Button>
              </form>
            ) : null}
          </div>
          <p className="m-0 text-muted">
            Navbat: kutmoqda <strong className="te-num text-fg">{formatNumber(v.outbox.queued)}</strong> · 24 soatda yuborilgan{" "}
            <strong className="te-num text-fg">{formatNumber(v.outbox.sent24h)}</strong> · xato <strong className="te-num text-fg">{formatNumber(v.outbox.failed24h)}</strong>
            {v.outbox.lastError ? ` · oxirgi xato kodi: ${v.outbox.lastError}` : ""}
          </p>
        </div>
      </Card>

      <Card title="Xabar turlari (global)">
        <ul className="m-0 flex list-none flex-col divide-y divide-line-subtle p-0">
          {NOTIFY_TYPES.map((t) => {
            const on = v.globalTypes[t];
            return (
              <li key={t} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="m-0 text-sm font-medium text-fg">{NOTIFY_TYPE_META[t].label}</p>
                  <p className="m-0 text-xs text-muted">{NOTIFY_TYPE_META[t].description}</p>
                </div>
                <form action={setGlobalTypeAction} className="flex items-center gap-2">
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
        <p className="m-0 mt-2 text-xs text-subtle">O&apos;chirilgan tur hech kimga yuborilmaydi (na Telegram, na ilova ichida). Yuborish oynasi: 00:00–06:00 va 08:00–20:00 (Toshkent); monitoring ogohlantirishlari — har doim.</p>
      </Card>
    </div>
  );
}
