/**
 * D-121 · Rejalashtirilgan bildirishnomalar (faqat lokal DB o'qiladi; HEMIS'ga so'rov yo'q). Har biri `notify()` orqali —
 * ilova ichida + (yoqilgan bo'lsa) Telegram navbati; dedupe kaliti kun/hafta/davr bo'yicha (takror ishga tushsa ham bir marta).
 *
 *  - tyutor, kunlik (tungi sinxrondan keyin): `attendance_group_daily` — tyutor guruhlarining oxirgi kuni (≤ 3 kun eski)
 *    darsga kelmaslik soni (sababli = absent_on, sababsiz = absent_off). 0 bo'lsa yuborilmaydi.
 *  - tyutor, haftalik (dushanba): joriy chorak (`kpi_periods`, kind=quarter) — tashrif normalari bo'lsa norma bajarilmagan
 *    talabalar (D-120, `studentNormRows` — faqat o'qish), bo'lmasa ≥ 1 tashrifsiz talabalar.
 *  - tyutor, KPI muddati: ochiq davr `submit_deadline` gacha ≤ 3 kun → topshirilmagan/qaytarilgan dalillar soni (faqat o'qish:
 *    `kpi_periods`, `kpi_participants`, `kpi_submissions`).
 *  - dekan, kunlik: fakultet bo'yicha davomat, kechagi tashriflar, tasdiq kutayotgan tashriflar va KPI dalillari.
 *  - rahbariyat (leadership), haftalik (dushanba).
 */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "../../db/client";
import { rowsOf } from "../jobs";
import { notify, usersWithRole } from "./notify";

const DAY = 86_400_000;
const tDate = (d: Date) => new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
const addDays = (ymd: string, n: number) => new Date(new Date(`${ymd}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
/** ISO hafta kaliti (`2026-W50`), Toshkent sanasi bo'yicha. */
export function isoWeek(d: Date): string {
  const t = new Date(`${tDate(d)}T00:00:00Z`);
  const day = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((t.getTime() - firstThu.getTime()) / DAY - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export type DigestRun = { kind: string; recipients: number; sent: number };

export async function tutorAbsentDaily(now = new Date()): Promise<DigestRun> {
  const today = tDate(now);
  const rows = rowsOf(
    await db.execute(sql`
      with tg as (
        select distinct t.user_id, g.hemis_id from tutors t
          join tutor_groups x on x.tutor_id = t.id and x.valid_to is null
          join groups g on g.id = x.group_id
          join users u on u.id = t.user_id and u.status = 'active'
         where t.active and t.user_id is not null
      ), last as (select max(day) d from attendance_group_daily where day <= ${today}::date and day >= ${addDays(today, -3)}::date)
      select tg.user_id, to_char(last.d, 'YYYY-MM-DD') as day, sum(coalesce(a.absent_on, 0))::int exc, sum(coalesce(a.absent_off, 0))::int unexc
        from tg cross join last join attendance_group_daily a on a.group_hemis_id = tg.hemis_id and a.day = last.d
       group by 1, 2`),
  );
  let sent = 0;
  for (const r of rows) {
    const exc = Number(r.exc);
    const unexc = Number(r.unexc);
    if (exc + unexc <= 0) continue;
    const res = await notify(String(r.user_id), "tutor.absent_daily", { count: exc + unexc, excused: exc, unexcused: unexc, day: r.day }, { now });
    if (res.inApp || res.telegram === "queued") sent++;
  }
  return { kind: "tutor.absent_daily", recipients: rows.length, sent };
}

type Quarter = { id: string | null; name: string; startsOn: string; endsOn: string };

async function currentQuarter(today: string): Promise<Quarter> {
  const [q] = rowsOf(
    await db.execute(sql`select id, name, starts_on::text s, ends_on::text e from kpi_periods
      where kind = 'quarter' and deleted_at is null and starts_on <= ${today}::date and ends_on >= ${today}::date order by starts_on desc limit 1`),
  );
  if (q) return { id: String(q.id), name: String(q.name), startsOn: String(q.s), endsOn: String(q.e) };
  const [y, m] = today.split("-").map(Number);
  const qs = Math.floor((m - 1) / 3) * 3 + 1;
  const start = `${y}-${String(qs).padStart(2, "0")}-01`;
  const end = addDays(qs + 3 > 12 ? `${y + 1}-01-01` : `${y}-${String(qs + 3).padStart(2, "0")}-01`, -1);
  return { id: null, name: `${y}-yil ${Math.floor((m - 1) / 3) + 1}-chorak`, startsOn: start, endsOn: end };
}

export async function tutorVisitsWeekly(now = new Date()): Promise<DigestRun> {
  const today = tDate(now);
  const week = isoWeek(now);
  const q = await currentQuarter(today);
  const tutors = rowsOf(
    await db.execute(sql`select t.id, t.user_id from tutors t join users u on u.id = t.user_id and u.status = 'active' where t.active and t.user_id is not null`),
  );
  if (!tutors.length) return { kind: "tutor.visits_weekly", recipients: 0, sent: 0 };
  const per = new Map<string, { total: number; missing: number; basis: "norm" | "min1" }>();

  let usedNorms = false;
  if (q.id) {
    try {
      // D-120 (tashriflar moduli) — faqat O'QISH funksiyasi; norma bo'lmasa `norm=0` qaytadi.
      const { studentNormRows } = await import("../visits/norms");
      const { rows } = await studentNormRows(
        tutors.map((t) => String(t.id)),
        [{ id: q.id, name: q.name, startsOn: q.startsOn, endsOn: q.endsOn }],
      );
      usedNorms = rows.some((r) => r.norm > 0);
      for (const r of rows) {
        const cur = per.get(r.tutorId) ?? { total: 0, missing: 0, basis: usedNorms ? "norm" : "min1" };
        cur.total++;
        if (usedNorms ? r.norm > 0 && r.counted < r.norm : r.approved + r.pending === 0) cur.missing++;
        per.set(r.tutorId, cur);
      }
    } catch {
      per.clear();
    }
  }
  if (!per.size) {
    const rows = rowsOf(
      await db.execute(sql`
        select ts.tutor_id, count(*)::int total,
               count(*) filter (where not exists (
                 select 1 from visits v where v.student_id = ts.student_id and v.tutor_id = ts.tutor_id and v.deleted_at is null
                   and coalesce(v.review_status, 'pending') <> 'rejected'
                   and v.visited_at >= (${q.startsOn}::date)::timestamp - interval '5 hours' and v.visited_at < (${q.endsOn}::date + 1)::timestamp - interval '5 hours'))::int missing
          from tutor_students ts where ts.valid_to is null group by 1`),
    );
    for (const r of rows) per.set(String(r.tutor_id), { total: Number(r.total), missing: Number(r.missing), basis: "min1" });
  }
  let sent = 0;
  for (const t of tutors) {
    const p = per.get(String(t.id));
    if (!p || p.missing <= 0) continue;
    const res = await notify(String(t.user_id), "tutor.visits_weekly", { count: p.missing, total: p.total, basis: p.basis, period: q.name, week }, { now });
    if (res.inApp || res.telegram === "queued") sent++;
  }
  return { kind: "tutor.visits_weekly", recipients: per.size, sent };
}

export async function tutorKpiDeadline(now = new Date()): Promise<DigestRun> {
  const periods = rowsOf(
    await db.execute(sql`select id, name, submit_deadline from kpi_periods
      where status = 'open' and deleted_at is null and submit_deadline > ${now.toISOString()}::timestamptz
        and submit_deadline <= ${new Date(now.getTime() + 3 * DAY).toISOString()}::timestamptz`),
  );
  let recipients = 0;
  let sent = 0;
  for (const p of periods) {
    const rows = rowsOf(
      await db.execute(sql`
        select t.user_id, (select count(*)::int from kpi_submissions s where s.period_id = kp.period_id and s.tutor_id = kp.tutor_id
                             and s.deleted_at is null and s.status in ('draft', 'returned')) open_n
          from kpi_participants kp join tutors t on t.id = kp.tutor_id join users u on u.id = t.user_id and u.status = 'active'
         where kp.period_id = ${String(p.id)}::uuid and kp.included and t.user_id is not null`),
    );
    recipients += rows.length;
    const left = Math.max(1, Math.ceil((new Date(p.submit_deadline as string).getTime() - now.getTime()) / DAY));
    for (const r of rows) {
      const res = await notify(String(r.user_id), "tutor.kpi_deadline", { periodId: String(p.id), period: String(p.name), deadline: new Date(p.submit_deadline as string).toISOString(), days: left, count: Number(r.open_n) }, { now });
      if (res.inApp || res.telegram === "queued") sent++;
    }
  }
  return { kind: "tutor.kpi_deadline", recipients, sent };
}

export async function deanDailyDigest(now = new Date()): Promise<DigestRun> {
  const today = tDate(now);
  const deans = await usersWithRole("dean");
  let sent = 0;
  for (const d of deans) {
    if (!d.facultyId) continue;
    const f = d.facultyId;
    const [r] = rowsOf(
      await db.execute(sql`
        with last as (select max(day) d from attendance_group_daily where day <= ${today}::date and day >= ${addDays(today, -3)}::date)
        select (select coalesce(dp.name ->> 'uz', '') from departments dp where dp.id = ${f}::uuid) faculty,
               (select to_char(last.d, 'YYYY-MM-DD') from last) day,
               (select coalesce(sum(coalesce(a.absent_on, 0) + coalesce(a.absent_off, 0)), 0)::int from attendance_group_daily a
                  join groups g on g.hemis_id = a.group_hemis_id, last where a.day = last.d and g.faculty_id = ${f}::uuid) absent,
               (select count(*)::int from visits v join students s on s.id = v.student_id where s.faculty_id = ${f}::uuid and v.deleted_at is null
                  and v.visited_at >= (${addDays(today, -1)}::date)::timestamp - interval '5 hours' and v.visited_at < (${today}::date)::timestamp - interval '5 hours') visits,
               (select count(*)::int from visits v join students s on s.id = v.student_id where s.faculty_id = ${f}::uuid and v.deleted_at is null and v.review_status = 'pending') pending_visits,
               (select count(*)::int from kpi_submissions k join tutors t on t.id = k.tutor_id where t.faculty_id = ${f}::uuid and k.deleted_at is null and k.status in ('submitted', 'in_review')) pending_kpi`),
    );
    const res = await notify(
      d.userId,
      "dean.daily_digest",
      { facultyId: f, faculty: r?.faculty ?? "", day: r?.day ?? today, absent: Number(r?.absent ?? 0), visits: Number(r?.visits ?? 0), pendingVisits: Number(r?.pending_visits ?? 0), pendingKpi: Number(r?.pending_kpi ?? 0), dedupeKey: `dean_daily:${f}:${today}` },
      { now },
    );
    if (res.inApp || res.telegram === "queued") sent++;
  }
  return { kind: "dean.daily_digest", recipients: deans.length, sent };
}

export async function leadershipWeeklyDigest(now = new Date()): Promise<DigestRun> {
  const week = isoWeek(now);
  const today = tDate(now);
  const [r] = rowsOf(
    await db.execute(sql`select
      (select count(*)::int from students where hemis_active) students,
      (select count(*)::int from tutors where active) tutors,
      (select count(*)::int from visits where deleted_at is null and visited_at >= (${addDays(today, -7)}::date)::timestamp - interval '5 hours') visits,
      (select count(*)::int from visits where deleted_at is null and review_status = 'approved' and visited_at >= (${addDays(today, -7)}::date)::timestamp - interval '5 hours') approved,
      (select count(*)::int from visits where deleted_at is null and review_status = 'rejected' and visited_at >= (${addDays(today, -7)}::date)::timestamp - interval '5 hours') rejected,
      (select count(*)::int from students s where s.hemis_active and not exists (select 1 from tutor_students ts where ts.student_id = s.id and ts.valid_to is null)) unassigned,
      (select count(*)::int from kpi_submissions where deleted_at is null and status in ('submitted', 'in_review')) pending_kpi`),
  );
  const users = await usersWithRole("leadership");
  const uniq = [...new Set(users.map((u) => u.userId))];
  let sent = 0;
  for (const u of uniq) {
    const res = await notify(
      u,
      "leadership.weekly_digest",
      { week, students: Number(r?.students ?? 0), tutors: Number(r?.tutors ?? 0), visits: Number(r?.visits ?? 0), approved: Number(r?.approved ?? 0), rejected: Number(r?.rejected ?? 0), unassigned: Number(r?.unassigned ?? 0), pendingKpi: Number(r?.pending_kpi ?? 0) },
      { now },
    );
    if (res.inApp || res.telegram === "queued") sent++;
  }
  return { kind: "leadership.weekly_digest", recipients: uniq.length, sent };
}

/** Kunlik (va dushanba — haftalik) rejalashtirilgan bildirishnomalar. Takror chaqiruv xavfsiz (dedupe). */
export async function runScheduledDigests(now = new Date()): Promise<DigestRun[]> {
  const out: DigestRun[] = [];
  const steps: (() => Promise<DigestRun>)[] = [() => tutorAbsentDaily(now), () => tutorKpiDeadline(now), () => deanDailyDigest(now)];
  const isMonday = new Date(now.getTime() + 5 * 3600_000).getUTCDay() === 1;
  if (isMonday) steps.push(() => tutorVisitsWeekly(now), () => leadershipWeeklyDigest(now));
  for (const s of steps) {
    try {
      out.push(await s());
    } catch (e) {
      console.warn(JSON.stringify({ level: "warn", event: "notify.digest_failed", code: e instanceof Error ? e.name : "error" }));
    }
  }
  return out;
}

/**
 * Hodisa skanerlari (fallback): KPI dalili qaytarilganda va tashrif QO'LDA qabul/rad qilinganda — modul egalari `notify()` ni
 * chaqirmagan bo'lsa ham xabar ketadi. Dedupe kaliti `notify()` chaqiruvi bilan bir xil → takror yo'q. Faqat o'qish so'rovlari.
 */
export async function scanEvents(now = new Date(), lookbackMs = 2 * DAY): Promise<{ kpiReturned: number; visits: number }> {
  const since = new Date(now.getTime() - lookbackMs).toISOString();
  let kpiReturned = 0;
  let visits = 0;
  const ret = rowsOf(
    await db.execute(sql`select s.id, s.attempt, t.user_id, coalesce(c.name ->> 'uz', '') crit,
        (select r.comment from kpi_reviews r where r.submission_id = s.id order by r.decided_at desc limit 1) note
      from kpi_submissions s join tutors t on t.id = s.tutor_id left join kpi_criteria c on c.id = s.criterion_id
     where s.status = 'returned' and s.deleted_at is null and s.updated_at >= ${since}::timestamptz and t.user_id is not null limit 500`),
  );
  for (const r of ret) {
    const res = await notify(String(r.user_id), "kpi.returned", { submissionId: String(r.id), attempt: Number(r.attempt), criterion: r.crit, note: r.note }, { now });
    if (res.inApp) kpiReturned++;
  }
  const vis = rowsOf(
    await db.execute(sql`select v.id, v.review_status, v.review_note, v.visited_at, t.user_id, s.full_name
      from visits v join tutors t on t.id = v.tutor_id join students s on s.id = v.student_id
     where v.deleted_at is null and v.review_status in ('approved', 'rejected') and v.reviewed_by is not null
       and v.reviewed_at >= ${since}::timestamptz and t.user_id is not null limit 1000`),
  );
  for (const r of vis) {
    const type = r.review_status === "approved" ? "visit.approved" : "visit.rejected";
    const res = await notify(String(r.user_id), type, { visitId: String(r.id), studentName: r.full_name, visitedAt: new Date(r.visited_at as string).toISOString(), reason: r.review_note }, { now });
    if (res.inApp) visits++;
  }
  return { kpiReturned, visits };
}
