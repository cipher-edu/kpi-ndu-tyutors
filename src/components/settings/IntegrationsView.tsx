import Link from "next/link";
import { Alert, Badge, Card, StatusPill, formatDateTime, formatNumber } from "@/components/ui";
import type { CallbackSet } from "./callbacks.server";
import { CopyField } from "./CopyField";
import { relativeTime } from "./relative";
import { SecretUpdateButton } from "./SecretUpdateButton";
import { TestConnectionButton } from "./TestConnectionButton";
import type { HemisRequestsDto, IntegrationDto, IntegrationKey } from "./types";

/*
 * Integratsiyalar (UX §0, §4.11.2; ARCHITECTURE §0, D-02/D-03). Server Component.
 * IKKI kalit hech qachon bitta formada/kartada emas: 1) Kirish (OAuth) — callback bor; 2) Ma'lumot yuklash (Backend API token) — callback yo'q.
 * Sir qiymati DOM'ga hech qachon tushmaydi: API `{configured, hint, source}` qaytaradi, UI faqat "•••• hint" ko'rsatadi.
 */

export type IntegrationsViewProps = {
  items: IntegrationDto[];
  hemis: HemisRequestsDto | null;
  callbacks: CallbackSet;
  portals: { employee: string; student: string };
  apiBaseUrl: string;
  /** `integrations.manage` (faqat superadmin) — kalit yozish. */
  canWrite: boolean;
  now?: number;
};

function Status({ it }: { it: IntegrationDto | undefined }) {
  if (!it || !it.configured) return <StatusPill label="Sozlanmagan" tone="neutral" />;
  return <StatusPill domain="secret" status={it.status} />;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-t border-line-subtle py-3 first:border-t-0 first:pt-0 sm:flex-row sm:items-center sm:gap-3">
      <dt className="w-28 shrink-0 text-xs font-medium text-muted">{label}</dt>
      <dd className="m-0 flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg">{children}</dd>
    </div>
  );
}

/** Sir ko'rinishi: faqat maska + oxirgi 4 belgi (`hint`), manba va kim/qachon. */
function SecretValue({ it }: { it: IntegrationDto | undefined }) {
  if (!it?.configured) return <span className="text-muted">kiritilmagan</span>;
  return (
    <>
      <span className="te-num font-mono text-sm" aria-label={it.hint ? `yashirin, oxirgi 4 belgi ${it.hint.split("").join(" ")}` : "yashirin"}>
        <span aria-hidden>••••••••</span> {it.hint ? <span aria-hidden>{it.hint}</span> : null}
      </span>
      <span className="text-xs text-subtle">
        manba: {it.source === "db" ? "DB" : it.source === "env" ? "env" : "—"}
        {it.updatedAt ? ` · ${formatDateTime(it.updatedAt)}${it.updatedBy ? ` · ${it.updatedBy}` : ""}` : ""}
      </span>
    </>
  );
}

function LastCheck({ it }: { it: IntegrationDto | undefined }) {
  const c = it?.lastCheck;
  if (!c) return <span className="text-xs text-subtle">Hali tekshirilmagan</span>;
  return (
    <span className={c.ok ? "text-xs text-muted" : "text-xs font-medium text-danger-fg"}>
      Oxirgi tekshiruv: {formatDateTime(c.at)} · {c.ok ? "OK" : "xato"}
      {c.message ? ` · ${c.message}` : ""}
      {c.ms != null ? ` · ${formatNumber(c.ms)} ms` : ""}
    </span>
  );
}

function OAuthCard({
  n,
  portal,
  host,
  it,
  callbacks,
  canWrite,
  optional,
}: {
  n: string;
  portal: "employee" | "student";
  host: string;
  it: IntegrationDto | undefined;
  callbacks: CallbackSet;
  canWrite: boolean;
  optional?: boolean;
}) {
  const key: IntegrationKey = portal === "employee" ? "hemis_oauth_employee" : "hemis_oauth_student";
  return (
    <Card
      eyebrow={n}
      title={`Kirish — HEMIS OAuth (${portal === "employee" ? "xodim portali" : "talaba portali"}: ${host})`}
      subtitle={optional ? "Ixtiyoriy — talaba so'rovnomasi uchun" : "Xodimlar tizimga shu orqali kiradi"}
      actions={<Status it={it} />}
    >
      <dl className="m-0">
        <Row label="Client ID">
          <span className="te-num font-mono">{it?.publicConfig?.clientId ?? <span className="font-sans text-muted">kiritilmagan</span>}</span>
        </Row>
        <Row label="Client secret">
          <SecretValue it={it} />
          {canWrite ? <span className="ml-auto"><SecretUpdateButton integrationKey={key} title="Client secret'ni yangilash" label="Yangi client secret" /></span> : null}
        </Row>
      </dl>
      <div className="mt-2 rounded-lg border border-line-subtle bg-sunken/40 p-3">
        <p className="m-0 mb-2 text-sm font-medium text-fg">Callback (redirect_uri) — HEMIS client sozlamasiga aynan shunday kiriting:</p>
        {callbacks.ok ? (
          <div className="flex flex-col gap-2">
            {callbacks.byPortal[portal].map((r) => (
              <CopyField key={r.env} label={r.label} value={r.url} />
            ))}
          </div>
        ) : (
          <Alert tone="danger">{callbacks.message}</Alert>
        )}
        <p className="m-0 mt-2 flex items-start gap-1.5 text-xs text-muted">
          Oxirida &quot;/&quot; yo&apos;q, query yo&apos;q. <strong className="font-semibold">localhost emas — 127.0.0.1.</strong> Prod va dev callback&apos;ni bitta client&apos;ga vergul bilan birga yozish mumkin.
        </p>
      </div>
      {portal === "employee" ? (
        <p className="m-0 mt-3 text-xs text-muted">Oxirgi muvaffaqiyatli kirish: {it?.lastLoginAt ? formatDateTime(it.lastLoginAt) : "—"}</p>
      ) : null}
    </Card>
  );
}

function SimpleCard({ n, title, it, canWrite, note }: { n: string; title: string; it: IntegrationDto | undefined; canWrite: boolean; note?: string }) {
  return (
    <Card eyebrow={n} title={title} actions={<Status it={it} />} headingLevel={2}>
      <dl className="m-0">
        {it?.publicConfig?.label ? <Row label="Nomi"><span>{it.publicConfig.label}</span></Row> : null}
        <Row label="Kalit">
          <SecretValue it={it} />
          {canWrite && it ? <span className="ml-auto"><SecretUpdateButton integrationKey={it.key} title={`${title} — kalitni yangilash`} /></span> : null}
        </Row>
      </dl>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <LastCheck it={it} />
        {it?.configured ? <TestConnectionButton integrationKey={it.key} /> : null}
      </div>
      {note ? <p className="m-0 mt-2 text-xs text-subtle">{note}</p> : null}
    </Card>
  );
}

export function IntegrationsView({ items, hemis, callbacks, portals, apiBaseUrl, canWrite, now }: IntegrationsViewProps) {
  const by = (k: IntegrationKey) => items.find((i) => i.key === k);
  const api = by("hemis_api");
  return (
    <div className="flex flex-col gap-5">
      {!canWrite ? (
        <Alert tone="info" icon="lock">
          Siz o&apos;qish va tekshirish huquqiga egasiz. Kalitlarni faqat superadmin yozadi.
        </Alert>
      ) : null}

      <section aria-label="1. Kirish (HEMIS OAuth)" className="flex flex-col gap-4">
        <OAuthCard n="1" portal="employee" host={portals.employee} it={by("hemis_oauth_employee")} callbacks={callbacks} canWrite={canWrite} />
        <OAuthCard n="1b" portal="student" host={portals.student} it={by("hemis_oauth_student")} callbacks={callbacks} canWrite={canWrite} optional />
      </section>

      <Card eyebrow="2" title="Ma'lumot yuklash — HEMIS Backend API (&quot;API User&quot; token)" subtitle="Fon sinxronlash: server → HEMIS" actions={<Status it={api} />}>
        <dl className="m-0">
          <Row label="Base URL">
            <span className="te-num font-mono text-sm">{apiBaseUrl}</span>
            <span className="text-xs text-subtle">faqat env (panel orqali o&apos;zgarmaydi)</span>
          </Row>
          <Row label="Token">
            <SecretValue it={api} />
            {canWrite ? <span className="ml-auto"><SecretUpdateButton integrationKey="hemis_api" title="Backend API token'ni yangilash" label="Yangi API token" /></span> : null}
          </Row>
          <Row label="Callback">
            <Badge tone="neutral">kerak emas</Badge>
            <span className="text-xs text-muted">server → HEMIS, brauzer ishtirok etmaydi</span>
          </Row>
        </dl>
        <Alert tone="warning" className="mt-3" title="Bu token kirish (OAuth) kalitidan butunlay alohida">
          Bir-birining o&apos;rnini bosmaydi. OAuth client secret&apos;ni bu yerga yozmang.
        </Alert>
        {api?.source === "env" ? <p className="m-0 mt-2 text-xs text-subtle">Manba env. DB&apos;ga yozilsa env ustidan ustun bo&apos;ladi.</p> : null}
        {api?.status === "rate_limited" ? <Alert tone="warning" className="mt-3">HEMIS limitiga tushildi — kamida 60 s pauza (circuit breaker).</Alert> : null}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <TestConnectionButton integrationKey="hemis_api" />
          <LastCheck it={api} />
        </div>
        {hemis ? (
          <p className="m-0 mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
            <span>
              HEMIS so&apos;rovlari: <strong className="te-num text-fg">{formatNumber(hemis.currentRps, { maximumFractionDigits: 2 })}/s</strong> (limit {hemis.limitRps}/s)
            </span>
            <span aria-hidden>·</span>
            <span>Oxirgi 429: {relativeTime(hemis.last429At, now)}</span>
            <span aria-hidden>·</span>
            <span>Circuit: {hemis.circuit === "open" ? "ochiq (pauza)" : "yopiq"}</span>
            <Link href="/settings/sync?tab=hemis" className="text-link underline-offset-2 hover:underline">
              Batafsil
            </Link>
          </p>
        ) : null}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <SimpleCard n="3" title="Bildirishnomalar — Telegram bot" it={by("telegram")} canWrite={canWrite} note="429 va integratsiya xatolari haqida ogohlantirish (notify.telegram)." />
        <SimpleCard n="3b" title="Bildirishnomalar — SMTP" it={by("smtp")} canWrite={canWrite} />
        <SimpleCard n="4" title="AI xulosa provayderi (ixtiyoriy)" it={by("ai")} canWrite={canWrite} note="ai.summary flagi yoqilganda ishlatiladi." />
        <SimpleCard
          n="5"
          title="Yandex xarita (JS API 2.1)"
          it={by("yandex_maps")}
          canWrite={canWrite}
          note="Bepul tarif: 100 so'rov/sutka — shuning uchun JS API faqat tashrif kiritish formasida ishlatiladi; tafsilot va boshqa sahifalarda (va JS API xato/limitda) kalitsiz bepul Yandex xarita vidjeti. Kalit brauzerga xarita yuklash uchun beriladi — Yandex JS kaliti mohiyatan ochiq, shuning uchun developer.tech.yandex.ru kabinetida kalitga HTTP Referer cheklovi (faqat ilova domeni) qo'yilishi SHART. Zaxira: env YANDEX_MAPS_API_KEY. Kalitsiz ham bepul vidjet ishlaydi."
        />
        <SimpleCard
          n="6"
          title="Yandex Geocoder (ixtiyoriy)"
          it={by("yandex_geocoder")}
          canWrite={canWrite}
          note="Tashrif aktidagi «Tashrif nuqtasining manzili» (teskari geokodlash) uchun. Server so'rovi faqat akt birinchi ochilganda, natija tashrifga bir marta saqlanadi (timeout 5 s). Kalit yo'q bo'lsa koordinatalar tashqariga yuborilmaydi va aktda «manzil avtomatik aniqlanmadi» deb yoziladi. Boshqa geokoder ishlatilmaydi."
        />
      </div>
    </div>
  );
}
