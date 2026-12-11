/**
 * DEV-ONLY (K1): brauzer sinovidan keyin dev tyutor (faqat `users.login like 'dev:%'` ga bog'langan tyutor) KPI sinov ma'lumotlarini
 * ko'rish va o'chirish — real tyutorlar natijasiga ta'sir qolmasligi uchun.
 *   GET  ?tutor=<id>                                → hisoblar (dalil, flag, natija, fayl)
 *   POST ?cleanup=<id>&since=<ISO>&periods=<id,id>  → `since` dan keyin yaratilgan dalil/flag/fayl, ERP tashriflari va ularning fayllari
 *                                                     (I-QZ04/I-QZ10 sinovi) + shu davrlardagi tyutor natijasi
 *   POST ?d123setup=<devTutorId>                     → D-123 e2e: `dev:D-123` sinov davrlari (2019/2020; biri yopilgan, yakuniy natija)
 *   POST ?d123cleanup=1                              → `dev:D-123` davrlari (kaskad), `dev_*` modellar, ularning fayllari
 *   POST ?d125risk=1                                 → D-125 xavf balini hozir hisoblash (faqat `student_risk_scores`/snapshot; xabarsiz)
 *   POST ?d125cleanup=<devTutorId>&since=<ISO>       → dev foydalanuvchi `since` dan keyin kiritgan yashash joyi yozuvlari va tarixi
 *   GET  ?d129=1                                     → D-129 dalil yozuvlari diagnostikasi (faqat sonlar)
 *   POST ?d129setup=<devTutorId>                     → D-129 e2e: `dev:D-129` sinov davri (2018, ochiq) + dev tyutor qatnashuvchi
 *   POST ?d129cleanup=1                              → `dev:D-129` davri (kaskad: dalil, yozuv, element) va uning fayllari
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
  if (new URL(req.url).searchParams.get("d120")) {
    // DEV (D-120): tashrif normalari/tasdiqlash diagnostikasi — faqat agregatlar, PII yo'q.
    return NextResponse.json({
      accommodation: await rows(sql`select s.accommodation_code c, (select name->>'uz' from classifiers where classifier = 'h_accommodation' and code = s.accommodation_code) nm, count(*)::int n from students s where s.hemis_active group by 1 order by 3 desc`),
      livingCls: await rows(sql`select classifier, code, name->>'uz' nm from classifiers where classifier in ('h_student_living_status','h_accommodation') order by 1,2`),
      housing: await rows(sql`select housing, count(*)::int n from student_profile_ext group by 1`),
      risk: await rows(sql`select level, count(*)::int n from student_risk_scores group by 1`),
      visits: await rows(sql`select v.source, v.kind, (v.deleted_at is null) alive, count(*)::int n, count(v.geo_lat)::int geo, count(*) filter (where v.geo_accuracy_m <= 100)::int acc_ok, count(*) filter (where v.photo_required)::int photo_req, count(*) filter (where coalesce(jsonb_array_length(v.geo_flags),0) > 0)::int flagged, min(v.visited_at) min_at, max(v.visited_at) max_at, count(distinct v.tutor_id)::int tutors, count(*) filter (where u.login like 'dev:%')::int dev from visits v join tutors t on t.id = v.tutor_id left join users u on u.id = t.user_id group by 1,2,3`),
      review: await rows(sql`select v.review_status, v.auto_approved, v.review_flags, (v.deleted_at is null) alive, (u.login like 'dev:%') dev, count(*)::int n from visits v join tutors t on t.id = v.tutor_id left join users u on u.id = t.user_id group by 1,2,3,4,5`),
      norms: await rows(sql`select (select count(*)::int from visit_norm_categories where deleted_at is null) cats, (select count(*)::int from visit_norms) cells, (select count(*)::int from student_zones) zones`),
      studentsGeo: await rows(sql`select count(*)::int n, count(geo_lat)::int geo from students where hemis_active`),
      notifications: await rows(sql`select table_name from information_schema.tables where table_schema = 'public' and table_name ilike '%notif%'`),
      settings: await rows(sql`select key from app_settings order by 1`),
    });
  }
  if (new URL(req.url).searchParams.get("d125")) {
    // DEV (D-125): yashash joyi / xavf modeli diagnostikasi — faqat kodlar va agregatlar, PII yo'q.
    const has = async (t: string) => (await rows<{ ok: boolean }>(sql`select to_regclass(${`public.${t}`}) is not null ok`))[0]?.ok === true;
    return NextResponse.json({
      soatoLen: await rows(sql`select length(code) l, count(*)::int n, min(code) mn, max(code) mx from classifiers where classifier = 'h_soato' group by 1 order by 1`),
      soatoSample: await rows(sql`select code, name->>'uz' nm from classifiers where classifier = 'h_soato' and length(code) <= 4 order by code limit 20`),
      stuProv: await rows(sql`select length(province_code) lp, length(district_code) ld, count(*)::int n, min(province_code) p, min(district_code) d from students where hemis_active group by 1,2`),
      absence: await rows(sql`select education_year y, semester s, count(*)::int n, max(synced_at) at from student_absence group by 1,2 order by 1,2`),
      academic: await rows(sql`select education_year y, count(*)::int n, count(*) filter (where gpa > 0)::int g, count(*) filter (where debt_subjects > 0)::int d from student_academic group by 1 order by 1`),
      living: (await has("student_living")) ? await rows(sql`select count(*)::int n, count(geo_lat)::int geo, count(accommodation_code)::int acc from student_living`) : null,
      livingRows: (await has("student_living"))
        ? await rows(sql`select l.student_id, l.source, l.geo_source, l.created_at, u.login, (select count(*)::int from student_living_history h where h.student_id = l.student_id) hist
            from student_living l left join users u on u.id = l.updated_by order by l.created_at desc limit 20`)
        : null,
      risk: await rows(sql`select level, critical, count(*)::int n, min(score) mn, max(score) mx, max(computed_at) at from student_risk_scores group by 1,2`),
      zones: await rows(sql`select living_status_code c, (set_by is null) auto, count(*)::int n from student_zones group by 1,2`),
      settings: await rows(sql`select key, value from app_settings where key in ('risk.rules')`),
      quarters: await rows(sql`select id, name, starts_on, ends_on, status from kpi_periods where deleted_at is null and kind = 'quarter' order by starts_on`),
    });
  }
  if (new URL(req.url).searchParams.get("d127")) {
    // D-127: akt manzili/raqami diagnostikasi (faqat o'qish; PII yo'q — manzil faqat bor/yo'q).
    return NextResponse.json({
      acts: await rows(sql`select a.number, a.faculty_part, a.visit_id, a.created_at from visit_acts a order by a.created_at`),
      faculties: await rows(sql`select d.id, d.code, d.hemis_id, d.name->>'uz' nm, d.active from departments d where d.kind = 'faculty' order by 4`),
      actVisits: await rows(sql`select v.id, v.review_status, v.geo_lat is not null geo, v.geo_accuracy_m, s.province_code, s.district_code, s.current_district_code, s.current_address_enc is not null hemis_addr,
        (select sl.address_enc is not null from student_living sl where sl.student_id = s.id) living_addr, (select name->>'uz' from classifiers where classifier='h_soato' and code = s.province_code) prov, (select name->>'uz' from classifiers where classifier='h_soato' and code = coalesce(s.current_district_code, s.district_code)) dist
        from visits v join students s on s.id = v.student_id where v.deleted_at is null order by v.visited_at desc limit 10`),
      curDistLen: await rows(sql`select length(current_district_code) l, length(district_code) ld, count(*)::int n from students where hemis_active group by 1, 2`),
      integrations: await rows(sql`select key from integration_secrets order by 1`),
      settings: await rows(sql`select key from app_settings where key like 'reports%' or key like 'visits%' order by 1`),
    });
  }
  if (new URL(req.url).searchParams.get("d129")) {
    // D-129: yozuvlar ko'chirilishi va sanoq (PII yo'q).
    return NextResponse.json({
      entries: await rows(sql`select (deleted_at is null) alive, count(*)::int n from kpi_evidence_entries group by 1`),
      items: await rows(sql`select s.type, i.kind, (i.entry_id is not null) in_entry, count(*)::int n from kpi_evidence_items i join kpi_submissions s on s.id = i.submission_id group by 1,2,3 order by 1,2,3`),
      orphanEvidenceFiles: await rows(sql`select count(*)::int n from kpi_evidence_items i join kpi_submissions s on s.id = i.submission_id where s.type = 'evidence' and i.kind = 'file' and i.entry_id is null`),
      devTutors: await rows(sql`select t.id from tutors t join users u on u.id = t.user_id where u.login like 'dev:%' limit 5`),
    });
  }
  if (new URL(req.url).searchParams.get("d123")) {
    // DEV (D-123): KPI konfiguratsiyasi diagnostikasi — faqat tuzilma/agregatlar, PII yo'q.
    return NextResponse.json({
      models: await rows(sql`select m.id, m.code, m.part, m.name->>'uz' nm, m.is_active, m.legal_basis from kpi_models m where m.deleted_at is null order by m.part, m.code`),
      versions: await rows(sql`select v.id, v.model_id, v.version_no, v.status, v.approval_doc_number, v.approval_doc_date, v.total_max::float from kpi_model_versions v where v.deleted_at is null order by v.model_id, v.version_no`),
      blocks: await rows(sql`select b.version_id, b.code, b.name->>'uz' nm, b.max_score::float mx, (select count(*)::int from kpi_criteria c where c.block_id = b.id) n from kpi_blocks b order by b.version_id, b.sort_order`),
      periods: await rows(sql`select p.id, p.name, p.kind, p.parent_id, p.starts_on, p.ends_on, p.status, p.a_version_id, p.b_version_id, p.weight_set_id, (select count(*)::int from kpi_results r where r.period_id = p.id) results, (select count(*)::int from kpi_results r where r.period_id = p.id and r.status = 'final') finals from kpi_periods p where p.deleted_at is null order by p.starts_on`),
      weightSets: await rows(sql`select id, name, w_a::float, w_b::float, doc_number, doc_date from kpi_weight_sets`),
      subs: await rows(sql`select type, status, count(*)::int n from kpi_submissions group by 1,2`),
      snapshots: await rows(sql`select period_id, seq, reason, n from kpi_rating_snapshots`),
      tables: await rows(sql`select table_name from information_schema.tables where table_schema = 'public' and (table_name like 'kpi_%' or table_name like 'notif%' or table_name like 'app_notif%') order by 1`),
      settings: await rows(sql`select key from app_settings where key like 'kpi%' order by 1`),
      devTutors: await rows(sql`select t.id from tutors t join users u on u.id = t.user_id where u.login like 'dev:%' limit 5`),
      norms: await rows(sql`select p.name, n.part, n.criterion_code from kpi_period_norms n join kpi_periods p on p.id = n.period_id order by 1, 2, 3`),
    });
  }
  const id = new URL(req.url).searchParams.get("tutor") ?? "";
  if (!UUID.test(id)) return NextResponse.json({ error: "tutor" }, { status: 400 });
  return NextResponse.json({ dev: await devTutor(id), ...(await summary(id)) });
}

/** DEV (D-123) e2e: alohida sinov davrlari (2019/2020, nomi `dev:D-123`) — real davr/natijalarga tegmaydi. */
const D123_PREFIX = "dev:D-123";

async function d123Files(): Promise<{ id: string; storage_key: string }[]> {
  return rows(sql`select f.id, f.storage_key from files f join kpi_evidence_items i on i.file_id = f.id join kpi_submissions s on s.id = i.submission_id join kpi_periods p on p.id = s.period_id where p.name like ${`${D123_PREFIX}%`}
    union select f.id, f.storage_key from files f join kpi_model_versions v on v.approval_doc_file_id = f.id join kpi_models m on m.id = v.model_id where m.code like 'dev_%'`);
}

async function d123Setup(tutorId: string) {
  const [a] = await rows<{ id: string }>(sql`select v.id from kpi_model_versions v join kpi_models m on m.id = v.model_id where m.part = 'A' and m.is_active and v.status = 'published' order by v.version_no desc limit 1`);
  if (!a) return { error: "no_a" };
  const [y] = await rows<{ id: string }>(sql`insert into kpi_periods (name, kind, starts_on, ends_on, a_version_id, status) values (${`${D123_PREFIX} 2019/2020`}, 'year', '2019-09-01', '2020-08-31', ${a.id}, 'draft') returning id`);
  const [q1] = await rows<{ id: string }>(sql`insert into kpi_periods (name, kind, parent_id, starts_on, ends_on, submit_deadline, a_version_id, status) values (${`${D123_PREFIX} 1-chorak`}, 'quarter', ${y.id}, '2019-09-01', '2019-11-30', '2019-12-05', ${a.id}, 'review') returning id`);
  const [q2] = await rows<{ id: string }>(sql`insert into kpi_periods (name, kind, parent_id, starts_on, ends_on, submit_deadline, a_version_id, status) values (${`${D123_PREFIX} 2-chorak`}, 'quarter', ${y.id}, '2019-12-01', '2020-02-29', '2020-03-05', ${a.id}, 'open') returning id`);
  for (const q of [q1.id, q2.id]) await db.execute(sql`insert into kpi_participants (period_id, tutor_id, student_count) values (${q}, ${tutorId}, 25)`);
  const crit = await rows<{ id: string; code: string; kind: string; max: number }>(sql`select c.id, c.code, c.kind, c.max_score::float max from kpi_criteria c join kpi_blocks b on b.id = c.block_id where b.version_id = ${a.id} order by b.sort_order, c.sort_order`);
  const manual = crit.filter((c) => c.kind === "manual_scale").slice(0, 3);
  for (const c of manual) await db.execute(sql`insert into kpi_submissions (period_id, tutor_id, criterion_id, status, approved_score, note) values (${q1.id}, ${tutorId}, ${c.id}, 'approved', ${Math.floor(c.max / 2)}, 'dev:D-123 e2e')`);
  const qty = crit.find((c) => c.kind === "quantity_capped");
  if (qty) await db.execute(sql`insert into kpi_submissions (period_id, tutor_id, criterion_id, status, approved_quantity, note) values (${q1.id}, ${tutorId}, ${qty.id}, 'approved', 1, 'dev:D-123 e2e')`);
  const { recalcTutors } = await import("@/server/kpi/results");
  const { snapshotRating } = await import("@/server/kpi/snapshots");
  await recalcTutors(q1.id, [tutorId]);
  await db.execute(sql`update kpi_results set status = 'final', finalized_at = now() where period_id = ${q1.id}`);
  await db.execute(sql`update kpi_periods set status = 'closed', closed_at = now() where id = ${q1.id}`);
  const snap = await snapshotRating(q1.id, null, "close");
  return { year: y.id, closed: q1.id, open: q2.id, criteria: manual.map((c) => c.code).concat(qty ? [qty.code] : []), snapshot: snap?.seq ?? null };
}

async function d123Cleanup() {
  const fileRows = await d123Files();
  const periods = await rows<{ id: string }>(sql`delete from kpi_periods where name like ${`${D123_PREFIX}%`} returning id`);
  const models = await rows<{ id: string }>(sql`delete from kpi_models m where m.code like 'dev_%' and not exists (select 1 from kpi_periods p join kpi_model_versions v on v.id in (p.a_version_id, p.b_version_id) where v.model_id = m.id) returning id`);
  const ws = await rows<{ id: string }>(sql`delete from kpi_weight_sets w where w.name like ${`${D123_PREFIX}%`} and not exists (select 1 from kpi_periods p where p.weight_set_id = w.id) returning id`);
  let removedFiles = 0;
  const dir = path.resolve(process.cwd(), process.env.UPLOAD_DIR?.trim() || ".data/uploads");
  for (const f of fileRows) {
    const still = await rows(sql`select 1 from kpi_evidence_items where file_id = ${f.id} union all select 1 from kpi_model_versions where approval_doc_file_id = ${f.id} limit 1`);
    if (still.length) continue;
    await db.execute(sql`delete from files where id = ${f.id}`);
    const full = path.join(dir, f.storage_key);
    if (full.startsWith(dir + path.sep)) await unlink(full).catch(() => undefined);
    removedFiles++;
  }
  const settings = await rows<{ key: string }>(sql`delete from app_settings where key in ('kpi.norms', 'kpi.appeals') and updated_by in (select id from users where login like 'dev:%') returning key`);
  return { periods: periods.length, models: models.length, weightSets: ws.length, files: removedFiles, settings: settings.map((x) => x.key) };
}

/** DEV (D-129) e2e: alohida sinov davri (2018, `dev:D-129`) — real davr/natijalarga tegmaydi. */
const D129_PREFIX = "dev:D-129";

async function d129Setup(tutorId: string) {
  const [a] = await rows<{ id: string }>(sql`select v.id from kpi_model_versions v join kpi_models m on m.id = v.model_id where m.part = 'A' and m.is_active and v.status = 'published' order by v.version_no desc limit 1`);
  if (!a) return { error: "no_a" };
  const [q] = await rows<{ id: string }>(sql`insert into kpi_periods (name, kind, starts_on, ends_on, submit_deadline, a_version_id, status) values (${`${D129_PREFIX} chorak`}, 'quarter', '2018-09-01', '2018-11-30', '2030-12-31', ${a.id}, 'open') returning id`);
  await db.execute(sql`insert into kpi_participants (period_id, tutor_id, student_count) values (${q.id}, ${tutorId}, 25)`);
  const crit = await rows<{ id: string; code: string; kind: string }>(sql`select c.id, c.code, c.kind from kpi_criteria c join kpi_blocks b on b.id = c.block_id where b.version_id = ${a.id} order by b.sort_order, c.sort_order`);
  const qty = crit.find((c) => c.kind === "quantity_capped");
  return { period: q.id, qtyCriterion: qty?.id ?? null, qtyCode: qty?.code ?? null };
}

async function d129Cleanup() {
  const fileRows = await rows<{ id: string; storage_key: string }>(
    sql`select f.id, f.storage_key from files f join kpi_evidence_items i on i.file_id = f.id join kpi_submissions s on s.id = i.submission_id join kpi_periods p on p.id = s.period_id where p.name like ${`${D129_PREFIX}%`}`,
  );
  const periods = await rows<{ id: string }>(sql`delete from kpi_periods where name like ${`${D129_PREFIX}%`} returning id`);
  let removedFiles = 0;
  const dir = path.resolve(process.cwd(), process.env.UPLOAD_DIR?.trim() || ".data/uploads");
  for (const f of fileRows) {
    const still = await rows(sql`select 1 from kpi_evidence_items where file_id = ${f.id} limit 1`);
    if (still.length) continue;
    await db.execute(sql`delete from files where id = ${f.id}`);
    const full = path.join(dir, f.storage_key);
    if (full.startsWith(dir + path.sep)) await unlink(full).catch(() => undefined);
    removedFiles++;
  }
  return { periods: periods.length, files: removedFiles };
}

/** D-125: dev foydalanuvchi `since` dan keyin yozgan yashash tarixi va u YARATGAN yozuvlar (boshqalar tarixi bo'lsa — tegilmaydi). */
async function d125Cleanup(tutorId: string, since: string) {
  const has = (await rows<{ ok: boolean }>(sql`select to_regclass('public.student_living') is not null ok`))[0]?.ok === true;
  if (!has) return { living: 0, history: 0 };
  const uid = sql`(select user_id from tutors where id = ${tutorId})`;
  const hist = await rows(sql`delete from student_living_history where changed_by = ${uid} and created_at >= ${since}::timestamptz returning id`);
  const living = await rows(sql`delete from student_living where updated_by = ${uid} and created_at >= ${since}::timestamptz
    and not exists (select 1 from student_living_history h where h.student_id = student_living.student_id) returning student_id`);
  return { living: living.length, history: hist.length };
}

export async function POST(req: Request) {
  if (!allowed(req)) return new NextResponse(null, { status: 404 });
  const u = new URL(req.url);
  if (u.searchParams.get("d123setup")) {
    const t = u.searchParams.get("d123setup") ?? "";
    if (!UUID.test(t) || !(await devTutor(t))) return NextResponse.json({ error: "not_dev_tutor" }, { status: 403 });
    const [ex] = await rows(sql`select 1 from kpi_periods where name like ${`${D123_PREFIX}%`} limit 1`);
    if (ex) return NextResponse.json({ error: "exists" }, { status: 409 });
    return NextResponse.json(await d123Setup(t));
  }
  if (u.searchParams.get("d123cleanup")) return NextResponse.json(await d123Cleanup());
  if (u.searchParams.get("d129setup")) {
    const t = u.searchParams.get("d129setup") ?? "";
    if (!UUID.test(t) || !(await devTutor(t))) return NextResponse.json({ error: "not_dev_tutor" }, { status: 403 });
    const [ex] = await rows(sql`select 1 from kpi_periods where name like ${`${D129_PREFIX}%`} limit 1`);
    if (ex) return NextResponse.json({ error: "exists" }, { status: 409 });
    return NextResponse.json(await d129Setup(t));
  }
  if (u.searchParams.get("d129cleanup")) return NextResponse.json(await d129Cleanup());
  if (u.searchParams.get("d125risk")) {
    const { runRiskScoring } = await import("@/server/risk/service");
    try {
      return NextResponse.json(await runRiskScoring({ trigger: "dev", notify: false }));
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? `${e.message}\n${e.stack?.split("\n").slice(0, 6).join("\n")}` : String(e) }, { status: 500 });
    }
  }
  if (u.searchParams.get("d125cleanup")) {
    const t = u.searchParams.get("d125cleanup") ?? "";
    const since = u.searchParams.get("since") ?? "";
    if (!UUID.test(t) || Number.isNaN(Date.parse(since))) return NextResponse.json({ error: "params" }, { status: 400 });
    if (!(await devTutor(t))) return NextResponse.json({ error: "not_dev_tutor" }, { status: 403 });
    return NextResponse.json({ ok: true, ...(await d125Cleanup(t, since)) });
  }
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
  // D-126: ota-ona aloqa jurnali sinov yozuvlari (akt — visits bilan kaskad).
  const parentContacts = await rows<{ id: string }>(sql`delete from parent_contacts where tutor_id = ${id} and created_at >= ${since}::timestamptz returning id`);
  // D-125: birinchi tashrif formasidan ("manzil sifatida saqlash") yaratilgan yashash joyi yozuvlari.
  const living = await d125Cleanup(id, since);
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
  return NextResponse.json({ ok: true, submissions: subs.length, flags: flags.length, visits: visits.length, parentContacts: parentContacts.length, living: living.living, files: removedFiles, results, after: await summary(id) });
}
