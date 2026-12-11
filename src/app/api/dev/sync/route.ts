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
  if (new URL(req.url).searchParams.get("oauthrepair")) {
    // DEV (D-76): OAuth id ≠ xodim id hodisasi — users.employee_id ismga mos kelmaydiganlarni topish; apply=1 → tuzatish (audit bilan).
    const apply = new URL(req.url).searchParams.get("apply") === "1";
    if (apply && req.headers.get("origin") !== "http://127.0.0.1:3200") return new NextResponse(null, { status: 403 });
    const { samePerson, matchEmployee } = await import("@/server/auth/identity");
    const q = async (t: ReturnType<typeof sql>) => ((await db.execute(t)) as unknown as { rows: Record<string, unknown>[] }).rows;
    const rows = await q(sql`select u.id, u.login, u.name, u.employee_id, e.full_name emp_name, e.hemis_id, ui.external_id from users u join user_identities ui on ui.user_id = u.id and ui.provider = 'oauth_employee' left join employees e on e.id = u.employee_id where u.login not like 'dev:%'`);
    const out = [];
    for (const r of rows) {
      if (r.emp_name && samePerson(String(r.name), String(r.emp_name))) continue;
      const right = await db.transaction(async (tx) => matchEmployee(tx as never, { id: Number(r.external_id), name: String(r.name) } as never));
      const rn = right ? ((await db.execute(sql`select full_name, hemis_id from employees where id = ${right}`)) as unknown as { rows: { full_name: string; hemis_id: number }[] }).rows[0] : null;
      const rec: Record<string, unknown> = { login: r.login, userName: r.name, current: r.emp_name ? `${r.emp_name} (${r.hemis_id})` : null, proposed: rn ? `${rn.full_name} (${rn.hemis_id})` : null };
      if (apply) {
        await db.transaction(async (tx) => {
          const now = new Date();
          // noto'g'ri tyutor bog'lanishini uzish
          await tx.execute(sql`update tutors set user_id = null, updated_at = ${now} where user_id = ${r.id}`);
          await tx.execute(sql`update users set employee_id = ${right}, updated_at = ${now} where id = ${r.id}`);
          let tutorLinked = false;
          if (right) {
            const t = (await tx.execute(sql`update tutors set user_id = ${r.id}, updated_at = ${now} where employee_id = ${right} and user_id is null returning id`)) as unknown as { rows: unknown[] };
            tutorLinked = t.rows.length > 0;
          }
          if (!tutorLinked) await tx.execute(sql`update user_roles set valid_to = ${now} where user_id = ${r.id} and role = 'tutor' and source = 'hemis_tutor' and valid_to is null`);
          await tx.execute(sql`delete from sessions where user_id = ${r.id}`);
          await tx.execute(sql`insert into audit_log (actor_label, action, entity, entity_id, after) values ('system:D-76', 'auth.employee_relinked', 'user', ${String(r.id)}, ${JSON.stringify({ fromEmployeeHemis: r.hemis_id, toEmployee: right, tutorLinked })}::jsonb)`);
          rec.tutorLinked = tutorLinked;
        });
      }
      out.push(rec);
    }
    return NextResponse.json({ checked: rows.length, mismatched: out.length, apply, items: out });
  }
  if (new URL(req.url).searchParams.get("userlink")) {
    const login = new URL(req.url).searchParams.get("userlink")!;
    const q = async (t: ReturnType<typeof sql>) => ((await db.execute(t)) as unknown as { rows: Record<string, unknown>[] }).rows;
    return NextResponse.json({
      user: await q(sql`select u.id, u.login, u.employee_id, ue.hemis_id user_emp_hemis, ue.full_name user_emp_name from users u left join employees ue on ue.id = u.employee_id where u.login = ${login}`),
      tutorsByUser: await q(sql`select t.id, t.hemis_tutor_id, e.hemis_id, e.full_name, t.created_at, t.updated_at from tutors t join employees e on e.id = t.employee_id where t.user_id = (select id from users where login = ${login})`),
      identities: await q(sql`select provider, external_id, created_at, last_seen_at from user_identities where user_id = (select id from users where login = ${login})`),
      audit: await q(sql`select action, entity, at, after from audit_log where actor_user_id = (select id from users where login = ${login}) or entity_id = (select id from users where login = ${login})::text order by at desc limit 15`),
    });
  }
  if (new URL(req.url).searchParams.get("empfind")) {
    // DEV: ism bo'laklari bo'yicha xodim(lar) va ularning tyutor/guruh/fakultet bog'lanishi.
    const words = (new URL(req.url).searchParams.get("empfind") ?? "").split(/\s+/).filter((w) => w.length >= 3).slice(0, 3);
    const conds = words.map((w) => sql`lower(e.full_name) like ${"%" + w.toLowerCase() + "%"}`);
    const q = async (t: ReturnType<typeof sql>) => ((await db.execute(t)) as unknown as { rows: Record<string, unknown>[] }).rows;
    const emps = await q(sql`select e.id, e.hemis_id, e.full_name, d.name dept, e.hemis_active, t.id tutor_id, t.user_id, f.name tutor_faculty, (select u.last_login_at from users u where u.id = t.user_id) last_login from employees e left join departments d on d.id = e.department_id left join tutors t on t.employee_id = e.id left join departments f on f.id = t.faculty_id where ${sql.join(conds, sql` and `)}`);
    const out = [];
    for (const e of emps) {
      const gs = e.tutor_id ? await q(sql`select g.name, g.hemis_id, fd.name faculty, tg.source, tg.valid_from from tutor_groups tg join groups g on g.id = tg.group_id left join departments fd on fd.id = g.faculty_id where tg.tutor_id = ${e.tutor_id} and tg.valid_to is null order by g.name`) : [];
      out.push({ ...e, groups: gs });
    }
    const users = await q(sql`select u.id, u.login, u.name, u.employee_id, u.last_login_at, (select string_agg(ur.role, ',') from user_roles ur where ur.user_id = u.id) roles from users u where ${sql.join(words.map((w) => sql`lower(u.name) like ${"%" + w.toLowerCase() + "%"}`), sql` and `)}`);
    return NextResponse.json({ employees: out, users });
  }
  if (new URL(req.url).searchParams.get("tgcheck")) {
    // DEV: HEMIS employee-list (search=F.I.O.) dagi barcha yozuvlar → id, type, tutorGroups nomlari; ismlar chiqmaydi. 1–2 so'rov.
    const emp = Number(new URL(req.url).searchParams.get("tgcheck"));
    const r = (await db.execute(sql`select full_name from employees where hemis_id = ${emp} limit 1`)) as unknown as { rows: { full_name: string }[] };
    const name = r.rows[0]?.full_name;
    if (!name) return NextResponse.json({ error: "yo'q" });
    const { createHemisDataSource } = await import("@/server/sync/source");
    const src = createHemisDataSource();
    const all: Record<string, unknown>[] = [];
    let totalCount = 0;
    for (let page = 1; page <= 12; page++) {
      const p = await src.listPage("employee-list" as never, { type: "tutor", limit: 200 }, page);
      totalCount = p.totalCount;
      all.push(...(p.items as Record<string, unknown>[]));
      if (all.length >= totalCount || !p.items.length) break;
    }
    const norm = (x: unknown) => String(x ?? "").trim().toLocaleLowerCase("uz");
    const pg = { totalCount, items: all.filter((it) => Number(it.id) === emp || norm(it.full_name) === norm(name)) };
    const ours = (await db.execute(sql`select g.hemis_id, g.name from tutor_groups tg join groups g on g.id = tg.group_id join tutors t on t.id = tg.tutor_id join employees e on e.id = t.employee_id where e.hemis_id = ${emp} and tg.valid_to is null`)) as unknown as { rows: unknown[] };
    const gmap = async (id: number) => ((await db.execute(sql`select name from groups where hemis_id = ${id}`)) as unknown as { rows: { name: string }[] }).rows[0]?.name ?? null;
    const items = [];
    for (const it of pg.items as Record<string, unknown>[]) {
      const tg = Array.isArray(it.tutorGroups) ? (it.tutorGroups as { id: number; name: string }[]) : [];
      items.push({
        id: it.id,
        employee_id_number: it.employee_id_number ? "bor" : "yo'q",
        type: (it.employeeType as { name?: string } | undefined)?.name ?? null,
        position: (it.staffPosition as { name?: string } | undefined)?.name ?? null,
        department: (it.department as { name?: string } | undefined)?.name ?? null,
        tutorGroups: await Promise.all(tg.map(async (g) => ({ id: g.id, hemisName: g.name, ourNameForId: await gmap(g.id) }))),
      });
    }
    return NextResponse.json({ total: pg.totalCount, items, ourActive: ours.rows });
  }
  if (new URL(req.url).searchParams.get("tutorlogin")) {
    // DEV: oxirgi kirgan real tyutorning guruh manbalari — ismlarsiz (faqat sonlar/manbalar/guruh nomlari).
    const q = async (t: ReturnType<typeof sql>) => ((await db.execute(t)) as unknown as { rows: Record<string, unknown>[] }).rows;
    const [u] = await q(sql`select u.id, t.id tutor_id, e.hemis_id emp_hemis, t.hemis_tutor_id, u.last_login_at from users u join tutors t on t.user_id = u.id join employees e on e.id = t.employee_id where u.login not like 'dev:%' order by u.last_login_at desc nulls last limit 1`);
    if (!u) return NextResponse.json({ error: "yo'q" });
    const groups = await q(sql`select g.name, g.hemis_id, tg.source, tg.education_year, tg.valid_from, (select count(*)::int from students s where s.group_id = g.id and s.hemis_active) students from tutor_groups tg join groups g on g.id = tg.group_id where tg.tutor_id = ${u.tutor_id} and tg.valid_to is null order by g.name`);
    const closed = await q(sql`select g.name, tg.source, tg.valid_to from tutor_groups tg join groups g on g.id = tg.group_id where tg.tutor_id = ${u.tutor_id} and tg.valid_to is not null order by tg.valid_to desc limit 10`);
    const st = await q(sql`select ts.source, count(*)::int n from tutor_students ts where ts.tutor_id = ${u.tutor_id} and ts.valid_to is null group by 1`);
    const sameName = await q(sql`select count(*)::int n from employees e2 where lower(e2.full_name) = (select lower(e.full_name) from employees e join tutors t on t.employee_id = e.id where t.id = ${u.tutor_id})`);
    return NextResponse.json({ lastLogin: u.last_login_at, empHemis: u.emp_hemis, hemisTutorId: u.hemis_tutor_id, groups, closed, students: st, employeesWithSameName: sameName[0]?.n });
  }
  if (new URL(req.url).searchParams.get("kpidiag")) {
    const r = (await db.execute(sql`select p.name, p.status, count(kp.*)::int participants from kpi_periods p left join kpi_participants kp on kp.period_id = p.id where p.deleted_at is null group by p.name, p.status, p.starts_on order by p.starts_on`)) as unknown as { rows: unknown[] };
    return NextResponse.json(r.rows);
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
  if (new URL(req.url).searchParams.get("finprobe")) {
    // DEV (D-130): kontrakt qarzdorligi — faqat agregatlar (PII yo'q).
    const q = async (text: ReturnType<typeof sql>) => ((await db.execute(text)) as unknown as { rows?: unknown[] }).rows;
    return NextResponse.json({
      years: await q(sql`select education_year y, count(*)::int n, count(student_id)::int linked, sum(amount)::bigint amount, sum(paid)::bigint paid, sum(debt)::bigint debt, sum(greatest(amount - coalesce(paid,0),0))::bigint calc, count(*) filter (where debt <> greatest(amount - coalesce(paid,0),0))::int mismatch, count(*) filter (where paid > amount)::int overpaid from student_contracts group by 1 order by 1`),
      levels: await q(sql`select s.level_code, s.education_type_code, (select name->>'uz' from classifiers c where c.classifier='h_course' and c.code=s.level_code) lvl, (select name->>'uz' from classifiers c where c.classifier='h_education_type' and c.code=s.education_type_code) et, count(*)::int n from students s where s.hemis_active group by 1,2 order by 1,2`),
      inactive: await q(sql`select s.hemis_active a, count(*)::int n from student_contracts c join students s on s.id = c.student_id where c.education_year = (select max(education_year) from student_contracts) group by 1`),
      service: await (async () => {
        const m = await import("@/server/finance/contract-debt");
        m.clearContractDebtCache();
        const actor = { userId: "00000000-0000-0000-0000-000000000000", grants: [{ role: "superadmin", scopeKind: "global", facultyId: null }], tutorId: null } as never;
        const t0 = performance.now();
        const d = await m.getContractDebt(actor, "dashboard.read", {});
        const ms = Math.round(performance.now() - t0);
        const t1 = performance.now();
        await m.getContractDebt(actor, "dashboard.read", {});
        return { ms, cachedMs: Math.round(performance.now() - t1), year: d?.yearLabel, total: d?.total, top: d?.faculties.slice(0, 3).map((f) => ({ id: f.facultyId, name: f.name, debt: f.debt, debtors: f.debtors, share: f.share })), faculties: d?.faculties.length, courses: d?.courses.map((c) => ({ name: c.name, debt: c.debt, debtors: c.debtors })), matrix: d?.matrix.length };
      })(),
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
  const kpiTpl = new URL(req.url).searchParams.get("kpiactivate");
  if (kpiTpl === "otfiv501") {
    // DEV (egasi so'rovi): 501-son buyruq (10.12.2025) 2-ilova A-modeli — yaratish → nashr → faollashtirish, egasi (superadmin) nomidan, audit bilan.
    if (req.headers.get("origin") !== "http://127.0.0.1:3200") return new NextResponse(null, { status: 403 });
    const r = (await db.execute(sql`select ur.user_id from user_roles ur join users u on u.id = ur.user_id where ur.role = 'superadmin' and u.login not like 'dev:%' and u.status = 'active' order by ur.created_at limit 1`)) as unknown as { rows: { user_id: string }[] };
    const uid = r.rows[0]?.user_id;
    if (!uid) return NextResponse.json({ error: "superadmin yo'q" }, { status: 409 });
    const m = await import("@/server/kpi/manage/models");
    const ctx = { userId: uid, tutorId: null, grants: [{ role: "superadmin", scopeKind: "global", facultyId: null }] } as unknown as Parameters<typeof m.createAModel>[0];
    const existing = (await db.execute(sql`select m.id model_id, v.id version_id, v.status from kpi_models m join kpi_model_versions v on v.model_id = m.id where m.code = 'otfiv501' order by v.version_no desc limit 1`)) as unknown as { rows: { model_id: string; version_id: string; status: string }[] };
    const ids = existing.rows[0] ? { modelId: existing.rows[0].model_id, versionId: existing.rows[0].version_id } : await m.createAModel(ctx, "otfiv501");
    if (!existing.rows[0] || existing.rows[0].status === "draft") await m.publishVersion(ctx, ids.versionId, { docNumber: "501", docDate: "2025-12-10" });
    await m.activateModel(ctx, ids.modelId);
    const chk = (await db.execute(sql`select m.is_active, v.status, v.approval_doc_number, v.approval_doc_date, v.total_max, (select count(*)::int from kpi_criteria c join kpi_blocks b on b.id = c.block_id where b.version_id = v.id) criteria, (select sum(b.max_score) from kpi_blocks b where b.version_id = v.id) blocks_sum from kpi_models m join kpi_model_versions v on v.model_id = m.id where m.id = ${ids.modelId} order by v.version_no desc limit 1`)) as unknown as { rows: unknown[] };
    return NextResponse.json(chk.rows[0]);
  }
  if (new URL(req.url).searchParams.get("kpiperiods") === "2026") {
    // DEV (egasi so'rovi): 2026/2027 o'quv yili davrlari — yil + 4 chorak, A = faol 501 versiyasi. Joriy va o'tgan chorak ochiladi.
    if (req.headers.get("origin") !== "http://127.0.0.1:3200") return new NextResponse(null, { status: 403 });
    const r = (await db.execute(sql`select ur.user_id from user_roles ur join users u on u.id = ur.user_id where ur.role = 'superadmin' and u.login not like 'dev:%' and u.status = 'active' order by ur.created_at limit 1`)) as unknown as { rows: { user_id: string }[] };
    const uid = r.rows[0]?.user_id;
    if (!uid) return NextResponse.json({ error: "superadmin yo'q" }, { status: 409 });
    const v = (await db.execute(sql`select v.id from kpi_models m join kpi_model_versions v on v.model_id = m.id where m.part = 'A' and m.is_active and v.status = 'published' limit 1`)) as unknown as { rows: { id: string }[] };
    const aVersionId = v.rows[0]?.id;
    if (!aVersionId) return NextResponse.json({ error: "faol A model yo'q" }, { status: 409 });
    const P = await import("@/server/kpi/manage/periods");
    const ctx = { userId: uid, tutorId: null, grants: [{ role: "superadmin", scopeKind: "global", facultyId: null }] } as unknown as Parameters<typeof P.createPeriod>[0];
    const out: unknown[] = [];
    const ensure = async (name: string, kind: "year" | "quarter", startsOn: string, endsOn: string, submitDeadline: string, parentId?: string) => {
      const ex = (await db.execute(sql`select id, status from kpi_periods where name = ${name} and deleted_at is null limit 1`)) as unknown as { rows: { id: string; status: string }[] };
      if (ex.rows[0]) return ex.rows[0];
      const { id } = await P.createPeriod(ctx, { name, kind, startsOn, endsOn, submitDeadline, aVersionId, parentId });
      return { id, status: "draft" };
    };
    const year = await ensure("2026/2027 o'quv yili", "year", "2026-09-01", "2027-08-31", "2027-09-05");
    out.push({ name: "year", ...year });
    const Q: [string, string, string, string, boolean][] = [
      ["2026/2027 · 1-chorak (sentabr–noyabr)", "2026-09-01", "2026-11-30", "2026-12-20", true],
      ["2026/2027 · 2-chorak (dekabr–fevral)", "2026-12-01", "2027-02-28", "2027-03-05", true],
      ["2026/2027 · 3-chorak (mart–may)", "2027-03-01", "2027-05-31", "2027-06-05", false],
      ["2026/2027 · 4-chorak (iyun–avgust)", "2027-06-01", "2027-08-31", "2027-09-05", false],
    ];
    for (const [name, a, b, d, open] of Q) {
      const q = await ensure(name, "quarter", a, b, d, year.id);
      let status = q.status;
      if (open && status === "draft") {
        try {
          status = (await P.transitionPeriod(ctx, q.id, "open", { confirm: true, comment: "2026/2027 o'quv yili — egasi so'rovi" })).status;
        } catch (e) {
          status = `draft (ochilmadi: ${(e as Error).message})`;
        }
      }
      out.push({ name, status });
    }
    return NextResponse.json(out);
  }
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
