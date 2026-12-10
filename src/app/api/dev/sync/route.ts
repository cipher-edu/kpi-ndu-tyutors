/**
 * DEV-ONLY (direktor, D-61): local PGlite'ni faqat bitta jarayon ochadi — alohida worker ishlamaydi.
 * Shu sabab local'da HEMIS sinxroni dev server ichida ishga tushiriladi.
 * Himoya: NODE_ENV=development + DEV_INPROC_SYNC=true + `x-dev-token` (DEV_SYNC_TOKEN, timing-safe). Prod'da 404.
 * Rate-limit: runSync → hemisFetch → yagona limitator (BRIEF qoidalari) — bu route ularni chetlab o'tmaydi.
 */
import "server-only";
import { timingSafeEqual } from "node:crypto";
import { count, desc, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, dbDriver, getDb } from "@/db/client";
import { MIGRATIONS_FOLDER } from "@/db/migrate";
import { syncRuns } from "@/db/schema/hemis";
import { classifiers, departments, groups } from "@/db/schema/org";
import { employees, tutors } from "@/db/schema/people";
import { students } from "@/db/schema/students";
import { getRealOverview } from "@/server/monitoring";
import { getStudentRegistry } from "@/server/students/registry";
import { runSync, runSyncChain, SYNC_RESOURCES, type SyncResource } from "@/server/sync";

export const dynamic = "force-dynamic";

function allowed(req: Request): boolean {
  if (process.env.NODE_ENV !== "development" || process.env.DEV_INPROC_SYNC !== "true") return false;
  const want = process.env.DEV_SYNC_TOKEN ?? "";
  const got = req.headers.get("x-dev-token") ?? "";
  if (want.length < 24 || got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

const g = globalThis as unknown as { __devSync?: { running: boolean; startedAt?: string; lastError?: string | null } };
g.__devSync ??= { running: false };

export async function GET(req: Request) {
  if (!allowed(req)) return new NextResponse(null, { status: 404 });
  if (new URL(req.url).searchParams.get("overview")) {
    // DEV tekshiruv: superadmin nomidan real "Umumiy" agregati (faqat raqamlar, PII yo'q).
    const o = await getRealOverview({ userId: "00000000-0000-0000-0000-000000000000", grants: [{ role: "superadmin", scopeKind: "global", facultyId: null }], tutorId: null } as never, {});
    return NextResponse.json(o);
  }
  if (new URL(req.url).searchParams.get("registry")) {
    const r = await getStudentRegistry({ userId: "00000000-0000-0000-0000-000000000000", grants: [{ role: "superadmin", scopeKind: "global", facultyId: null }], tutorId: null } as never, { sort: "gpa_asc", size: 3 });
    return NextResponse.json({ summary: r.summary, sample: r.rows.map((x) => ({ ...x, fullName: "(yashirilgan)", studentIdNumber: null })) });
  }
  if (new URL(req.url).searchParams.get("b3stu")) {
    // DEV (B3, I-QW05): namunaviy talabalar kartochkasining akademik/davomat maydonlari — PII yo'q.
    const { getStudentDetail } = await import("@/server/students/registry");
    const { getStudentPassport } = await import("@/server/students");
    const actor = { userId: "00000000-0000-0000-0000-000000000000", grants: [{ role: "superadmin", scopeKind: "global", facultyId: null }], tutorId: null } as never;
    const pick = async (text: ReturnType<typeof sql>) => (((await db.execute(text)) as unknown as { rows?: { id: string }[] }).rows ?? [])[0]?.id;
    const ids = {
      both: await pick(sql`select s.id from students s where s.hemis_active and exists (select 1 from student_academic a where a.student_id = s.id and a.education_year = '2026') and exists (select 1 from student_academic a where a.student_id = s.id and a.education_year = '2025' and a.debt_subjects > 0) limit 1`),
      noAbsence: await pick(sql`select s.id from students s where s.hemis_active and not exists (select 1 from student_absence a where a.student_id = s.id) limit 1`),
      firstYear: await pick(sql`select s.id from students s where s.hemis_active and not exists (select 1 from student_academic a where a.student_id = s.id and a.education_year < '2026') limit 1`),
    };
    const out: Record<string, unknown> = {};
    for (const [k, id] of Object.entries(ids)) {
      if (!id) continue;
      const d = await getStudentDetail(actor, id);
      const p = await getStudentPassport(actor, id);
      out[k] = { gpa: d?.gpa, passportGpa: p.gpa, debt: d?.debtSubjects, debtYear: d?.debtYear, debtReason: d?.debtReason, exc: d?.absentExcused, unexc: d?.absentUnexcused, absenceReason: d?.absenceReason, history: d?.academicHistory, pAcademic: p.academic, pAttendance: p.attendance };
    }
    return NextResponse.json(out);
  }
  const monTab = new URL(req.url).searchParams.get("b3mon");
  if (monTab) {
    // DEV (B3): monitoring tab jamilari + katak holatlari (qiymat/sabab) taqsimoti — PII yo'q.
    const { getMonitoringTab } = await import("@/server/monitoring");
    const r = await getMonitoringTab({ userId: "00000000-0000-0000-0000-000000000000", grants: [{ role: "superadmin", scopeKind: "global", facultyId: null }], tutorId: null } as never, monTab, { page: 1, size: 500, sort: [], filter: {}, format: "json" } as never);
    const cells: Record<string, Record<string, number>> = {};
    for (const it of r.items) for (const [k, c] of Object.entries(it.metrics)) {
      const b = c.value === null ? `reason:${c.reason ?? "?"}` : c.value === 0 ? "zero" : "value";
      cells[k] = { ...(cells[k] ?? {}), [b]: (cells[k]?.[b] ?? 0) + 1 };
    }
    return NextResponse.json({ source: r.source, educationYear: (r as { educationYear?: string | null }).educationYear ?? null, totals: r.totals, cells, columns: r.columns.map((c) => ({ key: c.key, reason: (c as { reason?: string }).reason ?? null })) });
  }
  if (new URL(req.url).searchParams.get("b3qw")) {
    // DEV (B3, I-QW02/03/05/06): faqat agregatlar, PII yo'q.
    const q = async (text: ReturnType<typeof sql>) => ((await db.execute(text)) as unknown as { rows?: unknown[] }).rows;
    return NextResponse.json({
      statusNames: await q(sql`select code, name from classifiers where classifier = 'h_student_status' order by code`),
      tsByActive: await q(sql`select s.hemis_active a, (ts.valid_to is null) open, count(*)::int n from tutor_students ts join students s on s.id = ts.student_id group by 1,2`),
      eventsViaTs: await q(sql`select e.status_code s, count(distinct e.student_hemis_id)::int n from student_status_events e join tutor_students ts on ts.student_id = e.student_id group by 1`),
      eventsViaGroup: await q(sql`select e.status_code s, count(distinct e.student_hemis_id)::int n from student_status_events e join groups g on g.hemis_id = e.group_hemis_id join tutor_groups tg on tg.group_id = g.id group by 1`),
      eventsGroupNull: await q(sql`select count(*) filter (where group_hemis_id is null)::int nul, count(*)::int n from student_status_events`),
      tutorGroups: await q(sql`select education_year y, (valid_to is null) open, count(*)::int n from tutor_groups group by 1,2`),
      academicActive: await q(sql`select a.education_year y, count(*)::int n, count(*) filter (where a.subjects > 0)::int with_subj, count(*) filter (where a.debt_subjects > 0)::int debt from student_academic a join students s on s.id = a.student_id and s.hemis_active group by 1`),
      gpaCmp: await q(sql`select count(*) filter (where s.gpa > 0)::int students_gpa, count(*) filter (where a.gpa > 0)::int acad_gpa, round(avg(nullif(s.gpa,0))::numeric,3) avg_s, round(avg(nullif(a.gpa,0))::numeric,3) avg_a, count(*) filter (where s.gpa > 0 and a.gpa > 0 and s.gpa <> a.gpa)::int differ from students s left join student_academic a on a.student_id = s.id and a.education_year = '2025' where s.hemis_active`),
    });
  }
  if (new URL(req.url).searchParams.get("gpa")) {
    // DEV: GPA taqsimoti (faqat agregat).
    const rows = await db.execute(sql`select case when gpa is null then 'null' when gpa = 0 then '0' when gpa < 2 then '0-2' when gpa < 3 then '2-3' when gpa < 4 then '3-4' when gpa <= 5 then '4-5' else '>5' end b, level_code, count(*)::int n from students group by 1,2 order by 2,1`);
    return NextResponse.json((rows as unknown as { rows: unknown[] }).rows ?? rows);
  }
  if (new URL(req.url).searchParams.get("keyprobe")) {
    // DEV: istalgan /v1/data endpoint — FAQAT kalit nomlari/turlari (ichki obyektlar 1 daraja), qiymat/PII yo'q. 1 so'rov, limitator orqali.
    const u = new URL(req.url);
    const ep = u.searchParams.get("keyprobe")!;
    const params = Object.fromEntries([...u.searchParams].filter(([k]) => k.startsWith("p_")).map(([k, v]) => [k.slice(2), v]));
    const { createHemisDataSource } = await import("@/server/sync/source");
    const pg = await createHemisDataSource().listPage(ep as never, { ...params, limit: 5 }, 1);
    const shape = (v: unknown): unknown =>
      Array.isArray(v) ? "array" : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, Array.isArray(x) ? "array" : x === null ? "null" : typeof x])) : v === null ? "null" : typeof v;
    const first = (pg.items[0] ?? {}) as Record<string, unknown>;
    return NextResponse.json({ total: pg.totalCount, keys: Object.fromEntries(Object.entries(first).map(([k, v]) => [k, shape(v)])) });
  }
  if (new URL(req.url).searchParams.get("tutordiag")) {
    // DEV: tyutor qamrovi diagnostikasi — faqat sonlar.
    const q = async (text: ReturnType<typeof sql>) => ((await db.execute(text)) as unknown as { rows?: unknown[] }).rows;
    return NextResponse.json({
      activeStudents: await q(sql`select count(*)::int n, count(*) filter (where exists (select 1 from tutor_students ts where ts.student_id = s.id and ts.valid_to is null))::int linked from students s where s.hemis_active`),
      unlinkedByReason: await q(sql`select case
          when s.group_id is null then 'no_group'
          when not exists (select 1 from tutor_groups tg where tg.group_id = s.group_id and tg.valid_to is null) then 'group_has_no_tutor'
          when (select count(distinct tg.tutor_id) from tutor_groups tg where tg.group_id = s.group_id and tg.valid_to is null) > 1 then 'group_shared'
          else 'other' end as reason, count(*)::int n
        from students s where s.hemis_active and not exists (select 1 from tutor_students ts where ts.student_id = s.id and ts.valid_to is null) group by 1 order by 2 desc`),
      groupsActive: await q(sql`select count(distinct s.group_id)::int groups_with_students, count(distinct s.group_id) filter (where exists (select 1 from tutor_groups tg where tg.group_id = s.group_id and tg.valid_to is null))::int with_tutor from students s where s.hemis_active`),
      tgYears: await q(sql`select education_year, source, count(*)::int n from tutor_groups where valid_to is null group by 1,2`),
      tutorsInTable: await q(sql`select count(*)::int n, count(*) filter (where active)::int active from tutors`),
      semLabels: await q(sql`select c.code, c.name->>'uz' as name from classifiers c where c.classifier = 'h_semester' order by 1 limit 4`),
    });
  }
  if (new URL(req.url).searchParams.get("filterprobe")) {
    // DEV: qaysi endpoint bitta talaba bo'yicha filtrlanadi — faqat sonlar.
    const r = (await db.execute(sql`select s.hemis_id, s.student_id_number from students s join student_absence a on a.student_id = s.id join student_contracts c on c.student_id = s.id limit 1`)) as unknown as { rows: { hemis_id: number; student_id_number: string }[] };
    const st = r.rows[0];
    const { createHemisDataSource } = await import("@/server/sync/source");
    const src = createHemisDataSource();
    const tries: [string, Record<string, string | number>][] = [
      ["student-list", { search: st.student_id_number }],
      ["student-list", { _student: st.hemis_id }],
      ["student-absence-count-list", { _student: st.hemis_id, education_year: "2026" }],
      ["student-absence-count-list", { student_id: st.hemis_id, education_year: "2026" }],
      ["student-gpa-list", { _student: st.hemis_id }],
      ["contract-list", { _student: st.hemis_id }],
    ];
    const out: unknown[] = [];
    for (const [ep, prm] of tries) {
      try {
        const pg = await src.listPage(ep as never, { ...prm, limit: 50 }, 1);
        const match = (pg.items as Record<string, unknown>[]).filter((i) => i.id === st.hemis_id || i._student === st.hemis_id || i.student_id === st.hemis_id || (i.student as { id?: number } | undefined)?.id === st.hemis_id).length;
        out.push({ ep, params: Object.keys(prm), total: pg.totalCount, match });
      } catch (e) {
        out.push({ ep, params: Object.keys(prm), error: (e as { code?: string }).code ?? "err" });
      }
    }
    return NextResponse.json(out);
  }
  if (new URL(req.url).searchParams.get("tgprobe")) {
    // DEV: employee-list tutorGroups — faqat sonlar va element kalitlari.
    const { createHemisDataSource } = await import("@/server/sync/source");
    const src = createHemisDataSource();
    const type = new URL(req.url).searchParams.get("tgprobe")!;
    let page = 1, pages = 1, withTg = 0, groupsN = 0, empN = 0;
    let shape: Record<string, string> | null = null;
    do {
      const pg = await src.listPage("employee-list", { type, limit: 200 }, page);
      pages = pg.pageCount;
      for (const it of pg.items as { tutorGroups?: unknown[] }[]) {
        empN++;
        const tg = Array.isArray(it.tutorGroups) ? it.tutorGroups : [];
        if (tg.length) withTg++;
        groupsN += tg.length;
        if (!shape && tg[0] && typeof tg[0] === "object") shape = Object.fromEntries(Object.entries(tg[0] as Record<string, unknown>).map(([k, v]) => [k, v === null ? "null" : Array.isArray(v) ? "array" : typeof v]));
      }
      page++;
    } while (page <= pages && page <= 15);
    return NextResponse.json({ type, empN, withTg, groupsN, shape });
  }
  if (new URL(req.url).searchParams.get("attprobe")) {
    // DEV: attendance-list talaba filtri ishlaydimi — faqat sonlar.
    const r = (await db.execute(sql`select student_hemis_id from student_absence order by total_absences desc limit 1`)) as unknown as { rows: { student_hemis_id: number }[] };
    const sid = r.rows[0]?.student_hemis_id;
    const { createHemisDataSource } = await import("@/server/sync/source");
    const src = createHemisDataSource();
    const out: Record<string, unknown> = {};
    for (const key of ["_student", "student"]) {
      const pg = await src.listPage("attendance-list" as never, { [key]: sid, limit: 200 }, 1);
      out[key] = { total: pg.totalCount, page: pg.items.length, matching: pg.items.filter((i) => (i as { student?: { id?: number } }).student?.id === sid).length };
    }
    return NextResponse.json(out);
  }
  if (new URL(req.url).searchParams.get("absprobe")) {
    // DEV: student-absence-count-list — FAQAT kalit nomlari va qiymat turlari (qiymat/PII qaytmaydi). 1 so'rov, limitator orqali.
    const { createHemisDataSource } = await import("@/server/sync/source");
    const pg = await createHemisDataSource().listPage("student-absence-count-list", { education_year: "2026" }, 1);
    const first = (pg.items[0] ?? {}) as Record<string, unknown>;
    return NextResponse.json({ total: pg.totalCount, keys: Object.fromEntries(Object.entries(first).map(([k, v]) => [k, Array.isArray(v) ? "array" : v === null ? "null" : typeof v])) });
  }
  if (new URL(req.url).searchParams.get("cdiag")) {
    // DEV: kontrakt dublikat diagnostikasi (faqat agregat, PII yo'q)
    const q = async (text: ReturnType<typeof sql>) => ((await db.execute(text)) as unknown as { rows?: unknown[] }).rows;
    return NextResponse.json({
      perStudent: await q(sql`select n, count(*)::int students from (select student_hemis_id, count(*)::int n from student_contracts group by 1) x group by 1 order by 1`),
      types: await q(sql`select contract_type_code t, count(*)::int n, round(avg(amount)) avg_amount from student_contracts group by 1`),
      amounts: await q(sql`select width_bucket(amount, 0, 200000000, 10) b, count(*)::int n from student_contracts group by 1 order by 1`),
      multiSample: await q(sql`select c.student_hemis_id % 1000 as k, c.hemis_id % 1000 as cid, c.amount, c.paid, c.debt, c.hemis_updated_at from student_contracts c where c.student_hemis_id in (select student_hemis_id from student_contracts group by 1 having count(*) > 1 limit 3) order by 1`),
      absence: await q(sql`select count(*)::int n, sum(absent_excused)::int exc, sum(absent_unexcused)::int unexc, sum(total_absences)::int tot from student_absence`),
    });
  }
  if (new URL(req.url).searchParams.get("b1")) {
    // DEV (B1): E6–E13 resurslari natijasi — faqat sonlar/agregatlar (PII yo'q).
    const q = async (text: ReturnType<typeof sql>) => {
      const r = await db.execute(text);
      return (r as unknown as { rows?: unknown[] }).rows ?? r;
    };
    return NextResponse.json({
      studentsByStatus: await q(sql`select student_status_code s, hemis_active a, count(*)::int n from students group by 1,2 order by 3 desc`),
      completeness: await q(sql`select count(*)::int total, count(accommodation_code)::int accommodation, count(poverty_level_code)::int poverty, count(terrain_code)::int terrain, count(gpa)::int gpa, count(living_status_code)::int living from students where hemis_active`),
      statusEvents: await q(sql`select status_code s, education_year y, count(*)::int n, count(student_id)::int linked from student_status_events group by 1,2 order by 3 desc`),
      academic: await q(sql`select education_year y, count(*)::int n, count(gpa)::int gpa, round(avg(gpa)::numeric,2) avg_gpa, count(*) filter (where debt_subjects > 0)::int debtors, count(student_id)::int linked from student_academic group by 1`),
      absence: await q(sql`select education_year y, semester s, count(*)::int n, sum(total_absences)::int hours, count(*) filter (where total_absences >= 36)::int ge36, count(student_id)::int linked from student_absence group by 1,2`),
      attendanceDays: await q(sql`select day::text d, count(*)::int groups, round(avg(total_percent)::numeric,2) avg_total_pct from attendance_group_daily group by 1 order by 1`),
      contracts: await q(sql`select education_year y, contract_type_code t, count(*)::int n, count(amount)::int with_amount, sum(amount)::bigint amount, sum(paid)::bigint paid from student_contracts group by 1,2 order by 3 desc`),
      tutorLinks: await q(sql`select (select count(*)::int from tutor_groups where valid_to is null) groups, (select count(*)::int from tutor_students where valid_to is null) students`),
    });
  }
  if (new URL(req.url).searchParams.get("classifiers")) {
    const rows = await db.select({ c: classifiers.classifier, n: count() }).from(classifiers).groupBy(classifiers.classifier);
    return NextResponse.json(rows);
  }
  const runs = await db
    .select({ resource: syncRuns.resource, mode: syncRuns.mode, status: syncRuns.status, error: syncRuns.error, startedAt: syncRuns.startedAt, finishedAt: syncRuns.finishedAt })
    .from(syncRuns)
    .orderBy(desc(syncRuns.createdAt))
    .limit(12);
  const n = async (t: typeof departments | typeof groups | typeof employees | typeof tutors | typeof students) => (await db.select({ n: count() }).from(t))[0]?.n ?? 0;
  const counts = { departments: await n(departments), groups: await n(groups), employees: await n(employees), tutors: await n(tutors), students: await n(students) };
  return NextResponse.json({ state: g.__devSync, counts, runs });
}

export async function POST(req: Request) {
  if (!allowed(req)) return new NextResponse(null, { status: 404 });
  const grantName = new URL(req.url).searchParams.get("grantsuper");
  if (grantName) {
    // DEV (egasi so'rovi, D-71): nomi bo'yicha AYNAN BITTA faol foydalanuvchiga superadmin (global). Bir nechta/0 → rad.
    if (req.headers.get("origin") !== "http://127.0.0.1:3200") return new NextResponse(null, { status: 403 });
    const words = grantName.trim().split(/\s+/).filter((w) => w.length >= 3).slice(0, 4);
    if (!words.length) return NextResponse.json({ error: "name" }, { status: 400 });
    const r = (await db.execute(sql`select id, status from users where ${sql.join(words.map((w) => sql`name ilike ${`%${w}%`}`), sql` and `)} limit 3`)) as unknown as { rows: { id: string; status: string }[] };
    if (r.rows.length !== 1) return NextResponse.json({ error: "match", count: r.rows.length }, { status: 409 });
    const u = r.rows[0];
    await db.execute(sql`update users set status = 'active' where id = ${u.id}`);
    await db.execute(sql`insert into user_roles (user_id, role, scope_kind, source, basis_doc)
      select ${u.id}, 'superadmin', 'global', 'admin', 'owner_request'
      where not exists (select 1 from user_roles where user_id = ${u.id} and role = 'superadmin' and valid_to is null)`);
    await db.execute(sql`delete from sessions where user_id = ${u.id}`);
    return NextResponse.json({ ok: true, previousStatus: u.status });
  }
  const state = g.__devSync!;
  if (state.running) return NextResponse.json({ error: "busy" }, { status: 409 });
  if (new URL(req.url).searchParams.get("migrate")) {
    // DEV (B1): `.data/pglite` ni faqat dev server ochadi (D-64d) — yangi `drizzle/` migratsiyalari shu jarayonda qo'llanadi.
    if (dbDriver() !== "pglite") return NextResponse.json({ error: "pglite_only" }, { status: 400 });
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(getDb() as unknown as Parameters<typeof migrate>[0], { migrationsFolder: MIGRATIONS_FOLDER });
    return NextResponse.json({ migrated: true });
  }
  const resource = new URL(req.url).searchParams.get("resource");
  if (resource && !(SYNC_RESOURCES as readonly string[]).includes(resource)) return NextResponse.json({ error: "resource" }, { status: 400 });
  state.running = true;
  state.startedAt = new Date().toISOString();
  state.lastError = null;
  const mode = new URL(req.url).searchParams.get("mode") === "incremental" ? "incremental" : "full";
  const job = resource ? runSync(resource as SyncResource, { mode, trigger: "manual" }) : runSyncChain({ mode, trigger: "manual" });
  void job
    .catch((e: unknown) => {
      state.lastError = (e as { code?: string })?.code ?? (e instanceof Error ? e.name : "Error");
      console.warn(JSON.stringify({ level: "warn", event: "dev.sync_failed", code: state.lastError }));
    })
    .finally(() => {
      state.running = false;
    });
  return NextResponse.json({ started: resource ?? "all" }, { status: 202 });
}
