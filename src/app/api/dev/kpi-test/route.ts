/**
 * DEV-ONLY (K1): brauzer sinovidan keyin dev tyutor (faqat `users.login like 'dev:%'` ga bog'langan tyutor) KPI sinov ma'lumotlarini
 * ko'rish va o'chirish — real tyutorlar natijasiga ta'sir qolmasligi uchun.
 *   GET  ?tutor=<id>                                → hisoblar (dalil, flag, natija, fayl)
 *   POST ?cleanup=<id>&since=<ISO>&periods=<id,id>  → `since` dan keyin yaratilgan dalil/flag/fayl, ERP tashriflari va ularning fayllari
 *                                                     (I-QZ04/I-QZ10 sinovi) + shu davrlardagi tyutor natijasi
 * Himoya: NODE_ENV=development + DEV_INPROC_SYNC=true + `x-dev-token` (timing-safe). Prod'da 404.
 */
import "server-only";
import { timingSafeEqual } from "node:crypto";
import { unlink } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db/client";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function allowed(req: Request): boolean {
  if (process.env.NODE_ENV !== "development" || process.env.DEV_INPROC_SYNC !== "true") return false;
  const want = process.env.DEV_SYNC_TOKEN ?? "";
  const got = req.headers.get("x-dev-token") ?? "";
  if (want.length < 24 || got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

const rows = async <T,>(q: ReturnType<typeof sql>) => (((await db.execute(q)) as unknown as { rows?: T[] }).rows ?? []) as T[];

async function devTutor(id: string): Promise<boolean> {
  const r = await rows<{ login: string }>(sql`select u.login from tutors t join users u on u.id = t.user_id where t.id = ${id}`);
  return !!r[0]?.login?.startsWith("dev:");
}

async function summary(tutorId: string) {
  return {
    submissions: await rows(sql`select p.name period, s.type, s.status, count(*)::int n from kpi_submissions s join kpi_periods p on p.id = s.period_id where s.tutor_id = ${tutorId} group by 1,2,3 order by 1`),
    flags: await rows(sql`select p.name period, f.flag, f.status, count(*)::int n from kpi_flags f join kpi_periods p on p.id = f.period_id where f.tutor_id = ${tutorId} group by 1,2,3 order by 1`),
    results: await rows(sql`select p.name period, r.score_a::float a, r.category_code from kpi_results r join kpi_periods p on p.id = r.period_id where r.tutor_id = ${tutorId}`),
    scores: await rows(sql`select count(*)::int n from kpi_scores where tutor_id = ${tutorId}`),
    visits: await rows(sql`select count(*)::int n, count(*) filter (where deleted_at is null)::int active from visits where tutor_id = ${tutorId} and source = 'erp'`),
    visitFiles: await rows(sql`select count(*)::int n from visit_files vf join visits v on v.id = vf.visit_id where v.tutor_id = ${tutorId}`),
    periodResults: await rows(sql`select p.name period, count(r.*)::int n from kpi_periods p left join kpi_results r on r.period_id = p.id where p.deleted_at is null group by p.name, p.starts_on order by p.starts_on`),
  };
}

export async function GET(req: Request) {
  if (!allowed(req)) return new NextResponse(null, { status: 404 });
  const id = new URL(req.url).searchParams.get("tutor") ?? "";
  if (!UUID.test(id)) return NextResponse.json({ error: "tutor" }, { status: 400 });
  return NextResponse.json({ dev: await devTutor(id), ...(await summary(id)) });
}

export async function POST(req: Request) {
  if (!allowed(req)) return new NextResponse(null, { status: 404 });
  const u = new URL(req.url);
  const id = u.searchParams.get("cleanup") ?? "";
  const since = u.searchParams.get("since") ?? "";
  const periods = (u.searchParams.get("periods") ?? "").split(",").filter((x) => UUID.test(x));
  if (!UUID.test(id) || Number.isNaN(Date.parse(since))) return NextResponse.json({ error: "params" }, { status: 400 });
  if (!(await devTutor(id))) return NextResponse.json({ error: "not_dev_tutor" }, { status: 403 });
  const fileRows = await rows<{ id: string; storage_key: string }>(
    sql`select f.id, f.storage_key from files f join kpi_evidence_items i on i.file_id = f.id join kpi_submissions s on s.id = i.submission_id
        where s.tutor_id = ${id} and s.created_at >= ${since}::timestamptz
        union
        select f.id, f.storage_key from files f join visit_files vf on vf.file_id = f.id join visits v on v.id = vf.visit_id
        where v.tutor_id = ${id} and v.source = 'erp' and v.created_at >= ${since}::timestamptz
        union
        select f.id, f.storage_key from files f where f.storage_key like 'visits/%' and f.deleted_at is not null and f.created_at >= ${since}::timestamptz
          and f.uploaded_by = (select user_id from tutors where id = ${id})`,
  );
  const subs = await rows<{ id: string }>(sql`delete from kpi_submissions where tutor_id = ${id} and created_at >= ${since}::timestamptz returning id`);
  const flags = await rows<{ id: string }>(sql`delete from kpi_flags where tutor_id = ${id} and created_at >= ${since}::timestamptz returning id`);
  const visits = await rows<{ id: string }>(sql`delete from visits where tutor_id = ${id} and source = 'erp' and created_at >= ${since}::timestamptz returning id`);
  let removedFiles = 0;
  const dir = path.resolve(process.cwd(), process.env.UPLOAD_DIR?.trim() || ".data/uploads");
  for (const f of fileRows) {
    const still = await rows(sql`select 1 from kpi_evidence_items where file_id = ${f.id} union all select 1 from visit_files where file_id = ${f.id} limit 1`);
    if (still.length) continue;
    await db.execute(sql`delete from files where id = ${f.id}`);
    const full = path.join(dir, f.storage_key);
    if (full.startsWith(dir + path.sep)) await unlink(full).catch(() => undefined);
    removedFiles++;
  }
  let results = 0;
  for (const p of periods) {
    await db.execute(sql`delete from kpi_scores where period_id = ${p} and tutor_id = ${id}`);
    await db.execute(sql`delete from kpi_result_diffs where period_id = ${p} and tutor_id = ${id}`);
    results += (await rows(sql`delete from kpi_results where period_id = ${p} and tutor_id = ${id} returning tutor_id`)).length;
  }
  return NextResponse.json({ ok: true, submissions: subs.length, flags: flags.length, visits: visits.length, files: removedFiles, results, after: await summary(id) });
}
