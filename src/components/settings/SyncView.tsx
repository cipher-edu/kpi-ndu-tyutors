import Link from "next/link";
import {
  Alert,
  ButtonLink,
  Card,
  EmptyState,
  LinkTabs,
  Progress,
  StatCard,
  StatGrid,
  StatusPill,
  Table,
  formatDateTime,
  formatNumber,
  type Column,
} from "@/components/ui";
import { HemisRequestsPanel } from "./HemisRequestsPanel";
import { relativeTime } from "./relative";
import { RunSyncButton } from "./RunSyncButton";
import { SyncAutoRefresh } from "./SyncAutoRefresh";
import { MODE_SELECTABLE, STATE_META, elapsedMs, estimateText, formatDuration, noteText, runDisabledReason, summarize } from "./sync-model";
import type { HemisRequestsDto, Loaded, SyncConflictDto, SyncErrorDto, SyncOverviewDto, SyncResourceDto, SyncRunDto } from "./types";

/*
 * Sinxronlash va ma'lumot sifati (docs/pages §7, UX §4.11.3) — FAQAT REAL ma'lumot: `getSyncStatus` (sync_runs, sync_cursors,
 * sync_errors, sync_conflicts, jobs, app_settings.sync.schedule) + `getHemisRequests` (hemis_request_log, hemis_rate_state).
 * Sahifa HEMIS'ni chaqirmaydi. D-113 (D-66d): jadvallarda HEMIS/ichki ID ustuni yo'q. Tablar — URL `?tab=` (JS'siz). Run ketayotganda — 4 s polling (`SyncAutoRefresh`).
 */

export const SYNC_TABS = ["resources", "errors", "history", "conflicts", "hemis"] as const;
export type SyncTab = (typeof SYNC_TABS)[number];
export const HEMIS_WINDOWS = [60, 180, 1440] as const;

export type SyncViewProps = {
  tab: SyncTab;
  basePath: string;
  overview: Loaded<SyncOverviewDto>;
  hemis: Loaded<HemisRequestsDto>;
  minutes: number;
  canRun: boolean;
  now?: number;
  /** I-QX08: konflikt yechish server action'i (yo'q bo'lsa — faqat ko'rish). */
  resolveAction?: (form: FormData) => Promise<void>;
  /** Oxirgi amal natijasi (`?msg=`). */
  msg?: string;
};

function ErrorBox({ l, retryHref }: { l: Extract<Loaded<unknown>, { ok: false }>; retryHref: string }) {
  return <EmptyState variant="error" description={l.message} requestId={l.requestId} retryHref={retryHref} />;
}

function When({ iso, now }: { iso: string | null; now: number }) {
  if (!iso) return <span className="text-subtle">—</span>;
  return (
    <span className="flex flex-col">
      <span className="te-num">{formatDateTime(iso)}</span>
      <span className="text-2xs text-muted">{relativeTime(iso, now)}</span>
    </span>
  );
}

const num = (n: number) => <span className="te-num">{formatNumber(n)}</span>;
const triggerText = (t: string) => (t === "manual" ? "Qo'lda" : t === "retry" ? "Qayta urinish" : "Jadval");
const modeText = (m: string) => (m === "full" ? "To'liq" : "Inkremental");

function Banners({ o, canRun }: { o: SyncOverviewDto; canRun: boolean }) {
  const s = summarize(o);
  return (
    <>
      {!o.hemisEnabled ? (
        <Alert
          tone="warning"
          title="HEMIS integratsiyasi o'chirilgan"
          action={
            <Link className="text-link text-sm" href="/settings/features">
              Funksiya kalitlari
            </Link>
          }
        >
          Sinxron jadvali to&apos;xtatilgan, qo&apos;lda ishga tushirish ham o&apos;chiq.
        </Alert>
      ) : null}
      {o.hemis?.circuit === "open" ? (
        <Alert tone="danger" title="HEMIS so'rovlari vaqtincha to'xtatilgan (429)">
          {o.hemis.pausedUntil ? `${formatDateTime(o.hemis.pausedUntil)} gacha. ` : ""}
          Hech narsa qilish shart emas — sinxron avtomatik davom etadi.
        </Alert>
      ) : null}
      {s.tokenInvalid ? (
        <Alert
          tone="danger"
          title="Backend API tokeni noto'g'ri (401/403)"
          action={
            <Link className="text-link text-sm" href="/settings/integrations">
              Integratsiyalar
            </Link>
          }
        >
          Oxirgi sinxron token xatosi bilan to&apos;xtadi. Tokenni yangilang, keyin qayta ishga tushiring.
        </Alert>
      ) : null}
      {s.neverRan ? (
        <Alert tone="info" title="Hali birorta sinxron bo'lmagan">
          Ma&apos;lumotlar HEMIS&apos;dan hali yuklanmagan — sahifalardagi ko&apos;rsatkichlar &quot;sinxronlanmagan&quot; holatida bo&apos;ladi.
          {canRun ? ' Quyidagi "Hammasini sinxronlash" tugmasi bilan boshlang.' : ""}
        </Alert>
      ) : null}
    </>
  );
}

function CurrentRun({ o, now }: { o: SyncOverviewDto; now: number }) {
  const c = o.current;
  if (!c && !o.inproc?.running) return null;
  const label = c ? (o.resources.find((r) => r.key === c.resource)?.label ?? c.resource) : (o.inproc?.resource ?? "—");
  // Oldingi to'liq run sahifalari — progress taxmini (faqat real oxirgi muvaffaqiyatli run bo'lsa)
  const prev = c ? o.runs.find((r) => r.resource === c.resource && r.status !== "running" && r.mode === c.mode && r.pagesDone > 0) : undefined;
  const pct = c && prev ? Math.min(99, Math.round((c.pagesDone / prev.pagesDone) * 100)) : null;
  return (
    <Card title="Hozir ishlayapti" subtitle={c ? `${label} · ${modeText(c.mode)} · ${triggerText(c.trigger)}` : `${label} · tayyorlanmoqda`}>
      <div className="flex flex-col gap-3">
        {pct !== null ? <Progress value={pct} label={`Taxminiy progress (oldingi run ${formatNumber(prev!.pagesDone)} sahifa)`} /> : null}
        {c ? (
          <dl className="m-0 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
            <div>
              <dt className="text-xs text-muted">Sahifa</dt>
              <dd className="te-num m-0 font-medium">
                {formatNumber(c.pagesDone)}
                {prev ? ` / ~${formatNumber(prev.pagesDone)}` : ""}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Ko&apos;rildi</dt>
              <dd className="te-num m-0 font-medium">{formatNumber(c.itemsSeen)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Yozildi</dt>
              <dd className="te-num m-0 font-medium">{formatNumber(c.itemsUpserted)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Xato</dt>
              <dd className={c.errorsCount ? "te-num m-0 font-medium text-danger-fg" : "te-num m-0 font-medium"}>{formatNumber(c.errorsCount)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Davomiylik</dt>
              <dd className="te-num m-0 font-medium">{formatDuration(elapsedMs(c.startedAt, now))}</dd>
            </div>
          </dl>
        ) : null}
        {c?.heartbeatAt ? <p className="m-0 text-2xs text-muted">Oxirgi signal: {relativeTime(c.heartbeatAt, now)}</p> : null}
      </div>
    </Card>
  );
}

function Summary({ o, href, now }: { o: SyncOverviewDto; href: (t: SyncTab) => string; now: number }) {
  const s = summarize(o);
  const h = o.hemis;
  const util = h && h.limitRps > 0 ? h.currentRps / h.limitRps : 0;
  const lastAgeH = o.lastSyncAt ? (now - Date.parse(o.lastSyncAt)) / 3_600_000 : null;
  return (
    <StatGrid>
      <StatCard
        label="Oxirgi muvaffaqiyatli sinxron"
        value={o.lastSyncAt ? relativeTime(o.lastSyncAt, now) : "Hali yo'q"}
        unit={o.lastSyncAt ? formatDateTime(o.lastSyncAt) : undefined}
        icon="calendar"
        tone={lastAgeH === null ? "neutral" : lastAgeH > 168 ? "danger" : lastAgeH > 48 ? "warning" : "success"}
        href={href("history")}
      />
      <StatCard
        label="Resurslar holati"
        value={`${s.byState.ok + s.byState.running} / ${s.total}`}
        unit="yangi"
        icon="layers"
        tone={s.byState.failed ? "danger" : s.byState.stale || s.byState.not_synced ? "warning" : "success"}
        split={[
          { label: "Eskirgan", value: s.byState.stale },
          { label: "Sinxronlanmagan", value: s.byState.not_synced },
          { label: "Xato", value: s.byState.failed },
        ]}
        href={href("resources")}
      />
      <StatCard
        label={`Oxirgi ${o.runs.length} run`}
        value={formatNumber(s.runs.success)}
        unit="muvaffaqiyatli"
        icon="activity"
        tone={s.runs.failed ? "danger" : s.runs.partial ? "warning" : o.runs.length ? "success" : "neutral"}
        split={[
          { label: "Qisman", value: s.runs.partial },
          { label: "Xato", value: s.runs.failed },
          { label: "Xato yozuvlar", value: o.errors.length },
        ]}
        href={href("history")}
      />
      <StatCard
        label="HEMIS so'rovlari / daq"
        value={h ? formatNumber(h.requestsLastMinute) : "—"}
        unit={h ? `limit ${formatNumber(h.limitRps * 60)}/daq` : undefined}
        icon="barChart"
        tone={!h ? "neutral" : h.circuit === "open" || util >= 0.9 ? "danger" : util >= 0.7 ? "warning" : "primary"}
        split={
          h
            ? [
                { label: "Soatda", value: formatNumber(h.requestsLastHour) },
                {
                  label: "Oxirgi 429",
                  value: h.last429At ? relativeTime(h.last429At, now) : "yo'q",
                },
              ]
            : undefined
        }
        href={href("hemis")}
      />
    </StatGrid>
  );
}

export function SyncView({ tab, basePath, overview, hemis, minutes, canRun, now: nowProp, resolveAction, msg }: SyncViewProps) {
  const now = nowProp ?? Date.now();
  const href = (t: SyncTab, extra = "") => `${basePath}?tab=${t}${extra}`;
  const o = overview.ok ? overview.data : null;
  const items = [
    { id: "resources", label: "Resurslar", href: href("resources") },
    {
      id: "errors",
      label: "Xatolar",
      href: href("errors"),
      count: o?.errors.length || undefined,
    },
    { id: "history", label: "Tarix", href: href("history") },
    {
      id: "conflicts",
      label: "Konfliktlar",
      href: href("conflicts"),
      count: o?.conflicts.open || undefined,
    },
    { id: "hemis", label: "HEMIS so'rovlari", href: href("hemis") },
  ];
  const disabledReason = o ? runDisabledReason(o) : "Holat yuklanmadi";
  const limitRps = o?.hemis?.limitRps ?? (hemis.ok ? hemis.data.limitRps : 2);
  const label = (key: string) => o?.resources.find((r) => r.key === key)?.label ?? key;

  const resourceCols: Column<SyncResourceDto>[] = [
    {
      id: "label",
      header: "Resurs",
      sticky: "start",
      minWidth: 200,
      cell: (r) => (
        <span className="flex flex-col">
          <span className="font-medium text-fg">{r.label}</span>
          <code className="text-2xs text-subtle">{r.key}</code>
        </span>
      ),
    },
    {
      id: "state",
      header: "Holat",
      cell: (r) => {
        const m = STATE_META[r.state];
        return (
          <span className="flex flex-col gap-0.5">
            <StatusPill label={m.label} tone={m.tone} size="sm" title={m.hint} />
            {r.queued ? <span className="text-2xs text-muted">navbatda ({r.queued.status})</span> : null}
          </span>
        );
      },
    },
    {
      id: "last",
      header: "Oxirgi run",
      minWidth: 150,
      cell: (r) =>
        r.lastRun ? (
          <span className="flex flex-col gap-0.5">
            <When iso={r.lastRun.startedAt} now={now} />
            <span className="flex items-center gap-1">
              <StatusPill domain="sync" status={r.lastRun.status} size="sm" />
              <span className="text-2xs text-muted">
                {modeText(r.lastRun.mode)} · {triggerText(r.lastRun.trigger)}
              </span>
            </span>
          </span>
        ) : (
          <span className="text-subtle">hali ishlamagan</span>
        ),
    },
    {
      id: "dur",
      header: "Davomiylik",
      align: "end",
      cell: (r) => <span className="te-num">{r.lastRun ? formatDuration(r.lastRun.durationMs) : "—"}</span>,
    },
    {
      id: "seen",
      header: "Ko'rildi",
      align: "end",
      cell: (r) => (r.lastRun ? num(r.lastRun.itemsSeen) : "—"),
    },
    {
      id: "ups",
      header: "Qo'shildi / yangilandi",
      align: "end",
      cell: (r) => (r.lastRun ? num(r.lastRun.itemsUpserted) : "—"),
    },
    {
      id: "deact",
      header: "Nofaol qilindi",
      align: "end",
      cell: (r) => (r.lastRun ? num(r.lastRun.itemsDeactivated) : "—"),
    },
    {
      id: "err",
      header: "Xato",
      align: "end",
      cell: (r) =>
        r.lastRun?.errorsCount ? (
          <Link href={href("errors")} className="te-num font-medium text-danger-fg underline-offset-2 hover:underline">
            {formatNumber(r.lastRun.errorsCount)}
          </Link>
        ) : (
          <span className="te-num text-subtle">{r.lastRun ? 0 : "—"}</span>
        ),
    },
    {
      id: "note",
      header: "Izoh",
      minWidth: 180,
      cell: (r) => <span className="text-xs text-muted">{noteText(r.lastRun?.note) ?? ""}</span>,
    },
    {
      id: "ok",
      header: "Oxirgi muvaffaqiyat",
      minWidth: 140,
      cell: (r) => <When iso={r.lastSuccessAt} now={now} />,
    },
    {
      id: "next",
      header: "Keyingi (jadval)",
      minWidth: 170,
      cell: (r) =>
        r.nextRunAt ? (
          <span className="flex flex-col">
            <span className="te-num">{formatDateTime(r.nextRunAt)}</span>
            <span className="text-2xs text-muted">{r.schedule.map((s) => s.text).join("; ")}</span>
          </span>
        ) : (
          <span className="text-xs text-subtle">rejalashtirilmagan</span>
        ),
    },
    ...(canRun
      ? [
          {
            id: "act",
            header: <span className="sr-only">Amal</span>,
            align: "end" as const,
            cell: (r: SyncResourceDto) => (
              <RunSyncButton
                resource={r.key}
                label={r.label}
                modeSelectable={MODE_SELECTABLE.has(r.key)}
                disabledReason={disabledReason}
                estimate={estimateText(r.lastRun)}
                limitRps={limitRps}
              />
            ),
          },
        ]
      : []),
  ];

  const runCols: Column<SyncRunDto>[] = [
    {
      id: "start",
      header: "Boshlanish",
      cell: (r) => <When iso={r.startedAt} now={now} />,
    },
    { id: "res", header: "Resurs", cell: (r) => label(r.resource) },
    { id: "mode", header: "Rejim", cell: (r) => modeText(r.mode) },
    { id: "trig", header: "Trigger", cell: (r) => triggerText(r.trigger) },
    {
      id: "dur",
      header: "Davomiylik",
      align: "end",
      cell: (r) => <span className="te-num">{formatDuration(r.durationMs)}</span>,
    },
    {
      id: "pages",
      header: "Sahifa",
      align: "end",
      cell: (r) => num(r.pagesDone),
    },
    {
      id: "cnt",
      header: "Ko'rildi / yozildi / nofaol",
      align: "end",
      cell: (r) => <span className="te-num">{`${formatNumber(r.itemsSeen)} / ${formatNumber(r.itemsUpserted)} / ${formatNumber(r.itemsDeactivated)}`}</span>,
    },
    {
      id: "err",
      header: "Xato",
      align: "end",
      cell: (r) => <span className={r.errorsCount ? "te-num font-medium text-danger-fg" : "te-num text-subtle"}>{formatNumber(r.errorsCount)}</span>,
    },
    {
      id: "st",
      header: "Holat",
      cell: (r) => <StatusPill domain="sync" status={r.status} size="sm" />,
    },
    {
      id: "note",
      header: "Izoh",
      minWidth: 180,
      cell: (r) => <span className="text-xs text-muted">{noteText(r.note) ?? ""}</span>,
    },
  ];

  const errorCols: Column<SyncErrorDto>[] = [
    { id: "at", header: "Vaqt", cell: (e) => <When iso={e.at} now={now} /> },
    { id: "res", header: "Resurs", cell: (e) => label(e.resource) },
    {
      id: "page",
      header: "Sahifa",
      align: "end",
      cell: (e) => (e.page == null ? "—" : num(e.page)),
    },
    {
      id: "code",
      header: "Kod",
      cell: (e) => <code className="text-xs">{e.code}</code>,
    },
    {
      id: "msg",
      header: "Xabar",
      minWidth: 240,
      cell: (e) => <span className="text-xs text-muted">{e.message ?? noteText(e.code) ?? ""}</span>,
    },
  ];

  const conflictCols: Column<SyncConflictDto>[] = [
    {
      id: "obj",
      header: "Obyekt",
      minWidth: 220,
      cell: (c) => (
        <span className="flex flex-col">
          <span className="font-medium text-fg">{c.object.name}</span>
          <span className="text-xs text-muted">{c.object.type === "group" ? "Guruh" : c.object.type === "student" ? "Talaba" : label(c.resource)}</span>
        </span>
      ),
    },
    {
      id: "reason",
      header: "Muammo",
      minWidth: 280,
      cell: (c) => (
        <span className="flex flex-col">
          <span className="text-sm text-fg">{c.reason}</span>
          <span className="text-xs text-muted">{c.hint}</span>
        </span>
      ),
    },
    {
      id: "at",
      header: "Aniqlangan",
      align: "end",
      cell: (c) => (c.at ? <When iso={c.at} now={now} /> : "—"),
    },
    ...(resolveAction && canRun
      ? [
          {
            id: "act",
            header: "Yechim",
            minWidth: 300,
            cell: (c: SyncConflictDto) => (
              <div className="flex flex-wrap items-center gap-2">
                <form action={resolveAction} className="flex items-center gap-1.5">
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="action" value="choose" />
                  <select
                    name="tutorId"
                    required
                    aria-label="Tyutorni tanlash"
                    className="h-8 max-w-[12rem] rounded-control border border-line bg-surface px-2 text-xs text-fg"
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Tyutorni tanlang
                    </option>
                    {c.tutors.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  <button type="submit" className="h-8 rounded-control bg-primary px-2.5 text-xs font-medium text-primary-fg hover:bg-primary-hover">
                    Biriktirish
                  </button>
                </form>
                <form action={resolveAction}>
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="action" value="ignore" />
                  <button type="submit" className="h-8 rounded-control border border-line px-2.5 text-xs font-medium text-fg hover:bg-hover">
                    E&apos;tiborsiz qoldirish
                  </button>
                </form>
              </div>
            ),
          } satisfies Column<SyncConflictDto>,
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-4">
      {o ? (
        <>
          <Banners o={o} canRun={canRun} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SyncAutoRefresh active={o.running || !!o.current} />
            <span className="text-2xs text-subtle">
              Holat: {formatDateTime(o.now)} · ijrochi: {o.executor === "inproc" ? "server ichida (dev)" : "fon navbati (worker)"}
            </span>
          </div>
          <CurrentRun o={o} now={now} />
          <Summary o={o} href={(t) => href(t)} now={now} />
        </>
      ) : null}
      <LinkTabs aria-label="Sinxronlash bo'limlari" items={items} value={tab} />
      {tab === "hemis" ? (
        <div className="flex flex-col gap-3">
          <nav aria-label="Oyna" className="flex gap-2">
            {HEMIS_WINDOWS.map((m) => (
              <ButtonLink
                key={m}
                size="xs"
                variant={m === minutes ? "primary" : "secondary"}
                href={href("hemis", `&minutes=${m}`)}
                aria-current={m === minutes ? "page" : undefined}
              >
                {m === 60 ? "60 daq" : m === 180 ? "3 soat" : "24 soat"}
              </ButtonLink>
            ))}
          </nav>
          {hemis.ok ? <HemisRequestsPanel data={hemis.data} now={now} /> : <ErrorBox l={hemis} retryHref={href("hemis")} />}
        </div>
      ) : !overview.ok ? (
        <ErrorBox l={overview} retryHref={href(tab)} />
      ) : tab === "resources" ? (
        <Card
          padding="none"
          title="Resurslar"
          subtitle="Har kuni 00:00 (Toshkent) to'liq zanjir avtomatik (D-74); kunduzi avtomatik HEMIS so'rovi yo'q, faqat qo'lda. Bir vaqtda bitta run. Raqamlar — oxirgi run hisoblagichlari."
          actions={
            canRun ? (
              <RunSyncButton resource="all" label="Barcha resurslar" modeSelectable disabledReason={disabledReason} limitRps={limitRps} size="sm" primary>
                Hammasini sinxronlash
              </RunSyncButton>
            ) : undefined
          }
        >
          <Table
            caption="Sinxronlash resurslari"
            columns={resourceCols}
            rows={overview.data.resources}
            getRowId={(r) => r.key}
            rowTone={(r) => (r.state === "failed" ? "danger" : r.state === "stale" ? "warning" : undefined)}
          />
        </Card>
      ) : tab === "errors" ? (
        <Table
          caption="Oxirgi sinxron xatolari (PII'siz)"
          columns={errorCols}
          rows={overview.data.errors}
          getRowId={(e) => e.id}
          empty={<EmptyState compact icon="checkCircle" title="Xato yo'q" description="Oxirgi sinxronlarda element darajasidagi xato qayd etilmagan." />}
        />
      ) : tab === "history" ? (
        <Table
          caption="Sinxronlash tarixi (oxirgi 20)"
          columns={runCols}
          rows={overview.data.runs}
          getRowId={(r) => r.id}
          empty="Hali birorta run bo'lmagan"
          rowTone={(r) => (r.status === "failed" ? "danger" : undefined)}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {msg === "resolved" ? (
            <Alert tone="success">Konflikt yechildi — amal audit jurnaliga yozildi.</Alert>
          ) : msg === "resolve_failed" ? (
            <Alert tone="danger">Konfliktni yechib bo&apos;lmadi (allaqachon yechilgan yoki tyutor nofaol).</Alert>
          ) : null}
          <p className="text-xs text-muted">
            Konflikt — HEMIS ma&apos;lumotini avtomatik bir ma&apos;noli biriktirib bo&apos;lmagan holat. &quot;Biriktirish&quot; — tanlangan tyutor
            qoldiriladi, boshqalari yopiladi; &quot;E&apos;tiborsiz qoldirish&quot; — hozirgi holat saqlanadi. Yechilgan konflikt keyingi sinxronda qayta
            ochilmaydi.
          </p>
          <Table
            caption={`Ochiq konfliktlar (${overview.data.conflicts.open})`}
            columns={conflictCols}
            rows={overview.data.conflicts.items}
            getRowId={(c) => c.id}
            empty={<EmptyState compact icon="checkCircle" title="Konflikt yo'q" description="Barcha HEMIS yozuvlari ERP bilan bir ma'noli bog'langan." />}
          />
        </div>
      )}
    </div>
  );
}
