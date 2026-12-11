/** B1 — migratsiya PGlite'da o'tadi va asosiy cheklovlar ishlaydi (ARCHITECTURE §15 DoD 4). Sirlar/haqiqiy ma'lumot yo'q. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { migratePgliteClient } from "@/db/migrate";

let pg: PGlite;

async function rejects(q: string): Promise<string> {
  try {
    await pg.exec(q);
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  throw new Error(`kutilgan xato bo'lmadi: ${q}`);
}

beforeAll(async () => {
  pg = new PGlite({ extensions: { btree_gist } });
  await migratePgliteClient(pg);
});
afterAll(async () => {
  await pg?.close();
});

describe("migratsiya (PGlite)", () => {
  it("barcha core jadvallar yaratiladi", async () => {
    const r = await pg.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public'",
    );
    const names = new Set(r.rows.map((x) => x.table_name));
    for (const t of [
      "departments", "groups", "classifiers", "employees", "tutors", "students", "student_profile_ext",
      "tutor_groups", "tutor_students", "visits", "visit_files", "social_applications", "sync_runs", "sync_cursors",
      "sync_errors", "sync_conflicts", "metric_defs", "monitoring_snapshots", "anomalies",
      "student_risk_scores", "ai_summaries", "feature_flags", "app_settings", "jobs", "report_files",
      "hemis_request_log", "hemis_rate_state", "hemis_rate_leases",
    ]) {
      expect(names.has(t), t).toBe(true);
    }
  });

  it("ikkinchi marta qo'llash — idempotent", async () => {
    await expect(migratePgliteClient(pg)).resolves.toBeUndefined();
  });

  it("CHECK: noto'g'ri enum qiymati rad etiladi", async () => {
    const msg = await rejects(
      `insert into departments (hemis_id, kind, name) values (1, 'planet', '{"uz":"X"}')`,
    );
    expect(msg).toMatch(/departments_kind_chk/);
  });

  it("tutor_students: talabada bitta faol biriktirish (partial unique)", async () => {
    await pg.exec(`
      insert into departments (id, hemis_id, kind, name) values ('00000000-0000-0000-0000-000000000001', 10, 'faculty', '{"uz":"F"}');
      insert into employees (id, hemis_id, full_name) values
        ('00000000-0000-0000-0000-0000000000e1', 101, 'Tyutor A'),
        ('00000000-0000-0000-0000-0000000000e2', 102, 'Tyutor B');
      insert into tutors (id, employee_id) values
        ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000e1'),
        ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000e2');
      insert into students (id, hemis_id, full_name) values ('00000000-0000-0000-0000-0000000000b1', 501, 'Talaba');
      insert into tutor_students (tutor_id, student_id, source, valid_from, valid_to)
        values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'manual', '2026-01-01', '2026-09-01');
      insert into tutor_students (tutor_id, student_id, source, valid_from)
        values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'manual', '2026-09-01');
    `);
    const msg = await rejects(`
      insert into tutor_students (tutor_id, student_id, source, valid_from)
        values ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000b1', 'manual', '2026-10-01')`);
    expect(msg).toMatch(/tutor_students_active_uq/);
  });

  it("monitoring_snapshots: UNIQUE NULLS NOT DISTINCT (university, scope_id NULL)", async () => {
    await pg.exec(`
      insert into metric_defs (key, name) values ('students.total', '{"uz":"Jami talabalar"}');
      insert into monitoring_snapshots (snapshot_date, scope_type, scope_id, metric, value)
        values ('2026-12-10', 'university', null, 'students.total', 100);`);
    const msg = await rejects(`
      insert into monitoring_snapshots (snapshot_date, scope_type, scope_id, metric, value)
        values ('2026-12-10', 'university', null, 'students.total', 101)`);
    expect(msg).toMatch(/monitoring_snapshots_uq/);
    // upsert (sync/metrics builder ishlatadigan shakl)
    await pg.exec(`
      insert into monitoring_snapshots (snapshot_date, scope_type, scope_id, metric, value)
        values ('2026-12-10', 'university', null, 'students.total', 102)
      on conflict (snapshot_date, scope_type, scope_id, metric) do update set value = excluded.value`);
    const r = await pg.query<{ value: string }>(`select value from monitoring_snapshots where metric = 'students.total'`);
    expect(r.rows).toHaveLength(1);
    expect(Number(r.rows[0].value)).toBe(102);
  });

  it("jobs: dedupe_key faqat faol ishlar orasida yagona", async () => {
    await pg.exec(`insert into jobs (kind, dedupe_key, status) values ('sync', 'sync:students', 'done')`);
    await pg.exec(`insert into jobs (kind, dedupe_key) values ('sync', 'sync:students')`);
    const msg = await rejects(`insert into jobs (kind, dedupe_key) values ('sync', 'sync:students')`);
    expect(msg).toMatch(/jobs_dedupe_active_uq/);
  });

  it("PGlite'da btree_gist kengaytmasi va EXCLUDE (kpi_periods ustma-ust taqiqi uchun, Sprint 2)", async () => {
    await pg.exec(`
      create extension if not exists btree_gist;
      create temp table _p (kind text, during daterange, exclude using gist (kind with =, during with &&));
      insert into _p values ('quarter', daterange('2026-01-01', '2026-04-01'));`);
    const msg = await rejects(`insert into _p values ('quarter', daterange('2026-03-01', '2026-06-01'))`);
    expect(msg).toMatch(/exclu/i);
  });
});
