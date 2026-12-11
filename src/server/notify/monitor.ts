/**
 * D-121 · Monitoring ogohlantirishlari → superadmin(lar)ga Telegram + ilova bildirishnomasi.
 *
 * Tekshiruvlar (HEMIS'ga so'rov YO'Q — faqat lokal jadvallar/jarayon holati):
 *  - `sync_failed:<resurs>` — tungi (cron) sinxronda resurs ketma-ket 2 kun muvaffaqiyatsiz (nightly_resource_failed);
 *  - `hemis_auth`           — so'nggi 60 daqiqada HEMIS 401/403 (`hemis_request_log`);
 *  - `upload`               — UPLOAD_DIR'ga yozib bo'lmaydi / bo'sh joy < 5% yoki < 1 GB / yuklash xatolari (hisoblagich);
 *  - `health`               — /api/health readiness: DB `select 1` xato yoki > 2 s;
 *  - `http_5xx`             — so'nggi 10 daqiqada ≥ 10 ta 5xx (jarayon hisoblagichi).
 * Bostirish: bir fingerprint bo'yicha takror ogohlantirish 6 soat ichida qayta yuborilmaydi (`suppressed`++). Holat tuzalsa — `resolved_at`.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, rm, statfs, writeFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { rowsOf, type SqlExecutor } from "../jobs";
import { countSince } from "./counters";

export const SUPPRESS_MS = 6 * 3600_000;
export const HTTP_5XX_WINDOW_MS = 10 * 60_000;
export const HTTP_5XX_THRESHOLD = 10;
export const HEALTH_SLOW_MS = 2000;

export type AlertInput = { kind: string; fingerprint: string; severity: "warning" | "critical"; title: string; body: string | null };
export type CheckOutcome = { kind: string; ok: boolean; label: string; detail: string; alerts: AlertInput[] };

/** Takror ogohlantirishni yuborish kerakmi (6 soat bostirish). */
export function shouldNotify(lastNotifiedAt: Date | null, now: Date, windowMs = SUPPRESS_MS): boolean {
  return !lastNotifiedAt || now.getTime() - lastNotifiedAt.getTime() >= windowMs;
}

const tashkentDay = (d: Date) => new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10);

/** Ketma-ket 2 kun (bugun+kecha yoki kecha+oldingi kun) tungi run'da muvaffaqiyatsiz resurslar. Sof funksiya. */
export function consecutiveFailures(rows: { resource: string; day: string; failed: boolean; ok: boolean }[], now: Date): string[] {
  const today = tashkentDay(now);
  const days = [0, 1, 2].map((i) => tashkentDay(new Date(new Date(`${today}T12:00:00Z`).getTime() - i * 86_400_000)));
  const by = new Map<string, Map<string, { failed: boolean; ok: boolean }>>();
  for (const r of rows) {
    const m = by.get(r.resource) ?? new Map();
    m.set(r.day, { failed: r.failed, ok: r.ok });
    by.set(r.resource, m);
  }
  const out: string[] = [];
  for (const [res, m] of by) {
    const bad = (d: string) => !!m.get(d)?.failed && !m.get(d)?.ok;
    if ((bad(days[0]) && bad(days[1])) || (!m.has(days[0]) && bad(days[1]) && bad(days[2]))) out.push(res);
  }
  return out.sort();
}

async function checkSync(db: SqlExecutor, now: Date): Promise<CheckOutcome> {
  const since = new Date(now.getTime() - 4 * 86_400_000).toISOString();
  const rows = rowsOf(
    await db.execute(sql`
      select resource, to_char((coalesce(started_at, created_at) at time zone 'Asia/Tashkent')::date, 'YYYY-MM-DD') as day,
             bool_or(status = 'failed') as failed, bool_or(status = 'success') as ok
        from sync_runs where trigger = 'cron' and coalesce(started_at, created_at) >= ${since}::timestamptz
       group by 1, 2`),
  ).map((r) => ({ resource: String(r.resource), day: String(r.day), failed: r.failed === true, ok: r.ok === true }));
  const bad = consecutiveFailures(rows, now);
  return {
    kind: "sync_failed",
    ok: bad.length === 0,
    label: "Tungi sinxron",
    detail: bad.length ? `Ketma-ket 2 kun xato: ${bad.join(", ")}` : rows.length ? "Ketma-ket xato yo'q" : "Oxirgi 4 kunda tungi run yo'q",
    alerts: bad.map((r) => ({ kind: "sync_failed", fingerprint: `sync_failed:${r}`, severity: "critical", title: `Tungi sinxron xatosi: ${r} (ketma-ket 2 kun)`, body: "Sozlamalar → Sinxronlash sahifasida xato kodini tekshiring." })),
  };
}

async function checkHemisAuth(db: SqlExecutor, now: Date): Promise<CheckOutcome> {
  const since = new Date(now.getTime() - 60 * 60_000).toISOString();
  const [r] = rowsOf(await db.execute(sql`select count(*)::int n, max(at) last from hemis_request_log where status in (401, 403) and at >= ${since}::timestamptz`));
  const n = Number(r?.n ?? 0);
  return {
    kind: "hemis_auth",
    ok: n === 0,
    label: "HEMIS ruxsati (401/403)",
    detail: n ? `So'nggi 60 daqiqada ${n} ta 401/403` : "401/403 yo'q",
    alerts: n ? [{ kind: "hemis_auth", fingerprint: "hemis_auth", severity: "critical", title: `HEMIS 401/403: so'nggi soatda ${n} ta`, body: "HEMIS API tokeni yaroqsiz yoki ruxsatlar o'zgargan. Sozlamalar → Integratsiyalar." }] : [],
  };
}

export const uploadDir = () => path.resolve(process.cwd(), process.env.UPLOAD_DIR?.trim() || ".data/uploads");

async function checkUpload(now: Date): Promise<CheckOutcome> {
  const dir = uploadDir();
  const problems: string[] = [];
  try {
    await mkdir(dir, { recursive: true });
    const probe = path.join(dir, `.probe-${randomUUID()}`);
    await writeFile(probe, "ok", { mode: 0o600 });
    await rm(probe, { force: true });
  } catch {
    problems.push("katalogga yozib bo'lmaydi");
  }
  let freeText = "";
  try {
    const s = await statfs(dir);
    const free = Number(s.bavail) * Number(s.bsize);
    const total = Number(s.blocks) * Number(s.bsize);
    const pct = total > 0 ? (free / total) * 100 : 100;
    freeText = `bo'sh joy ${(free / 1024 ** 3).toFixed(1)} GB (${pct.toFixed(0)}%)`;
    if (pct < 5 || free < 1024 ** 3) problems.push(`disk deyarli to'la: ${freeText}`);
  } catch {
    /* statfs qo'llab-quvvatlanmasa — o'tkazib yuboriladi */
  }
  const errs = countSince("upload_error", now.getTime() - 60 * 60_000, now.getTime());
  if (errs >= 5) problems.push(`so'nggi soatda ${errs} ta yuklash xatosi`);
  return {
    kind: "upload",
    ok: problems.length === 0,
    label: "Disk / fayl yuklash",
    detail: problems.length ? problems.join("; ") : freeText || "Yozish mumkin",
    alerts: problems.length ? [{ kind: "upload", fingerprint: "upload", severity: "critical", title: "Disk / fayl yuklash muammosi", body: problems.join("; ") }] : [],
  };
}

async function checkHealth(db: SqlExecutor): Promise<CheckOutcome> {
  const t0 = Date.now();
  let ok = true;
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<false>((r) => {
      timer = setTimeout(() => r(false), 3000);
    });
    ok = await Promise.race([Promise.resolve(db.execute(sql`select 1`)).then(() => true), timeout]);
    clearTimeout(timer);
  } catch {
    ok = false;
  }
  const ms = Date.now() - t0;
  const degraded = !ok || ms > HEALTH_SLOW_MS;
  return {
    kind: "health",
    ok: !degraded,
    label: "/api/health (DB tayyorligi)",
    detail: ok ? `DB javobi ${ms} ms` : "DB javob bermadi",
    alerts: degraded ? [{ kind: "health", fingerprint: "health", severity: ok ? "warning" : "critical", title: ok ? `Health degradatsiya: DB ${ms} ms` : "Health: DB javob bermayapti", body: null }] : [],
  };
}

function check5xx(now: Date): CheckOutcome {
  const n = countSince("http_5xx", now.getTime() - HTTP_5XX_WINDOW_MS, now.getTime());
  const bad = n >= HTTP_5XX_THRESHOLD;
  return {
    kind: "http_5xx",
    ok: !bad,
    label: "5xx xatolar (10 daqiqa)",
    detail: `${n} ta (chegara ${HTTP_5XX_THRESHOLD})`,
    alerts: bad ? [{ kind: "http_5xx", fingerprint: "http_5xx", severity: "warning", title: `5xx xatolar ko'paydi: 10 daqiqada ${n} ta`, body: "Server logini (requestId) tekshiring." }] : [],
  };
}

export async function runChecks(db: SqlExecutor, now = new Date()): Promise<CheckOutcome[]> {
  const safe = async (kind: string, label: string, f: () => Promise<CheckOutcome> | CheckOutcome): Promise<CheckOutcome> => {
    try {
      return await f();
    } catch {
      return { kind, ok: true, label, detail: "Tekshirib bo'lmadi", alerts: [] };
    }
  };
  return Promise.all([
    safe("sync_failed", "Tungi sinxron", () => checkSync(db, now)),
    safe("hemis_auth", "HEMIS ruxsati (401/403)", () => checkHemisAuth(db, now)),
    safe("upload", "Disk / fayl yuklash", () => checkUpload(now)),
    safe("health", "/api/health (DB tayyorligi)", () => checkHealth(db)),
    safe("http_5xx", "5xx xatolar (10 daqiqa)", () => check5xx(now)),
  ]);
}

export type RaiseResult = { id: string; notify: boolean; created: boolean };

/** Ogohlantirishni yozadi; yuborish kerakligini (6 soat bostirish) qaytaradi. */
export async function raiseAlert(db: SqlExecutor, a: AlertInput, now = new Date()): Promise<RaiseResult> {
  const nowIso = now.toISOString();
  const [cur] = rowsOf(
    await db.execute(sql`select id, notified_at from monitoring_alerts where fingerprint = ${a.fingerprint} and resolved_at is null order by last_at desc limit 1`),
  );
  if (cur) {
    const last = cur.notified_at ? new Date(cur.notified_at as string) : null;
    const send = shouldNotify(last, now);
    await db.execute(sql`update monitoring_alerts set last_at = ${nowIso}::timestamptz, occurrences = occurrences + 1, title = ${a.title}, body = ${a.body},
      severity = ${a.severity}, ${send ? sql`notified_at = ${nowIso}::timestamptz` : sql`suppressed = suppressed + 1`} where id = ${String(cur.id)}::uuid`);
    return { id: String(cur.id), notify: send, created: false };
  }
  const [ins] = rowsOf(
    await db.execute(sql`insert into monitoring_alerts (kind, fingerprint, severity, title, body, first_at, last_at, notified_at)
      values (${a.kind}, ${a.fingerprint}, ${a.severity}, ${a.title}, ${a.body}, ${nowIso}::timestamptz, ${nowIso}::timestamptz, ${nowIso}::timestamptz) returning id`),
  );
  return { id: String(ins.id), notify: true, created: true };
}

export async function resolveAlerts(db: SqlExecutor, kind: string, activeFingerprints: string[], now = new Date()): Promise<number> {
  const keep = activeFingerprints.length ? sql`and fingerprint not in (${sql.join(activeFingerprints.map((f) => sql`${f}`), sql`, `)})` : sql``;
  const r = rowsOf(await db.execute(sql`update monitoring_alerts set resolved_at = ${now.toISOString()}::timestamptz where kind = ${kind} and resolved_at is null ${keep} returning id`));
  return r.length;
}

export type MonitorCycleResult = { checks: { kind: string; ok: boolean }[]; raised: number; notified: number; resolved: number };

/** Bitta sikl: tekshiruvlar → ogohlantirish/tuzalish → superadmin'larga `notify("monitoring.alert")`. */
export async function runMonitorCycle(
  db: SqlExecutor,
  deps: { now?: Date; notifyAdmins?: (a: AlertInput, alertId: string, now: Date) => Promise<void> } = {},
): Promise<MonitorCycleResult> {
  const now = deps.now ?? new Date();
  const checks = await runChecks(db, now);
  let raised = 0;
  let notified = 0;
  let resolved = 0;
  for (const c of checks) {
    for (const a of c.alerts) {
      const r = await raiseAlert(db, a, now);
      raised++;
      if (r.notify) {
        notified++;
        await deps.notifyAdmins?.(a, r.id, now);
      }
    }
    resolved += await resolveAlerts(db, c.kind, c.alerts.map((a) => a.fingerprint), now);
  }
  return { checks: checks.map((c) => ({ kind: c.kind, ok: c.ok })), raised, notified, resolved };
}

export type AlertView = { id: string; kind: string; severity: string; title: string; body: string | null; firstAt: string; lastAt: string; occurrences: number; suppressed: number; notifiedAt: string | null; resolvedAt: string | null };

export async function recentAlerts(db: SqlExecutor, limit = 30): Promise<AlertView[]> {
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return rowsOf(await db.execute(sql`select * from monitoring_alerts order by last_at desc limit ${limit}`)).map((r) => ({
    id: String(r.id),
    kind: String(r.kind),
    severity: String(r.severity),
    title: String(r.title),
    body: (r.body as string | null) ?? null,
    firstAt: iso(r.first_at)!,
    lastAt: iso(r.last_at)!,
    occurrences: Number(r.occurrences),
    suppressed: Number(r.suppressed),
    notifiedAt: iso(r.notified_at),
    resolvedAt: iso(r.resolved_at),
  }));
}
