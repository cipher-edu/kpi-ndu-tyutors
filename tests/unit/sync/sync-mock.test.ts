/**
 * B1 sync ↔ B2 HEMIS mock (:0) — barcha so'rovlar `hemisFetch` (limitator + jurnal) orqali.
 * departments → groups → employees/tutors → students (full, incremental), deaktivatsiya, qulf, 429, 401, vaqt oynasi.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_syncdb")).createSyncTestDb());

import { and, count, eq, gt, isNotNull, lt, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { hemisRequestLog } from "@/db/schema/auth";
import { syncCursors, syncErrors, syncRuns } from "@/db/schema/hemis";
import { departments, groups } from "@/db/schema/org";
import { employees, tutors } from "@/db/schema/people";
import { students } from "@/db/schema/students";
import { createHemisLimiter } from "@/server/hemis/limiter";
import { createHemisDataSource, runSync, runSyncChain, SyncBusyError } from "@/server/sync";
import { startRun } from "@/server/sync/run";
import { MOCK, startHemisMock, type HemisMock } from "../../mocks/hemis/server";

let mock: HemisMock;
let n = 0;
const noSleep = async () => undefined;
/** Mock 10 rps/IP — 8 rps bilan hech qachon oshmaymiz; har test alohida limitator kaliti. */
const lim = (o: Parameters<typeof createHemisLimiter>[0] = {}) => createHemisLimiter({ key: `sync-${++n}`, maxRps: 8, maxConcurrency: 1, minPauseMs: 50, ...o });
const source = (o: { token?: string; limiter?: ReturnType<typeof lim> } = {}) =>
  createHemisDataSource({ baseUrl: `${mock.url}/rest`, token: o.token ?? MOCK.apiToken, deps: { limiter: o.limiter ?? lim(), sleep: noSleep } });
const manual = { trigger: "manual" as const };
const cnt = async (t: PgTable, where?: SQL) => (await db.select({ c: count() }).from(t).where(where))[0].c;

beforeAll(async () => {
  vi.stubEnv("HEMIS_ALLOW_HTTP", "1");
  vi.stubEnv("PII_HASH_KEY", "test-only-fake-pii-hash-key-0123456789abcdef");
  mock = await startHemisMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
  vi.unstubAllEnvs();
});
beforeEach(async () => {
  mock.reset();
  // har test toza qulf holati
  await db.update(syncRuns).set({ status: "failed" }).where(eq(syncRuns.status, "running"));
});
afterEach(() => mock.reset());

describe("sync ↔ HEMIS mock", () => {
  it("reference chain: departments → groups → employees/tutors → students (full)", async () => {
    const res = await runSyncChain({ ...manual, mode: "full", source: source() });
    expect(res.map((r) => [r.resource, r.status])).toEqual([
      ["departments", "success"],
      ["groups", "success"],
      ["employees", "success"],
      ["students", "success"],
      ["student_status", "success"],
      ["tutor_links", "success"], // mock PINFL bermaydi → note no_tutor_pin
      // B2 mock'da E7–E13 endpointlari yo'q (404) → zanjir to'xtamaydi, run partial + note
      ["status_events", "partial"],
      ["student_gpa", "partial"],
      ["attendance", "partial"],
      ["contracts", "partial"],
    ]);
    // employee-tutor-group (mock'da bo'sh) + tutor-pin yo'q → ikkala note
    expect(res.find((r) => r.resource === "tutor_links")!.note).toBe("employee_tutor_groups:0,no_tutor_pin");
    expect(res.find((r) => r.resource === "contracts")!.note).toBe("endpoint_unavailable");

    const depts = await db.select().from(departments).where(gt(departments.hemisId, 0));
    expect(depts).toHaveLength(4);
    const uni = depts.find((d) => d.hemisId === 1)!;
    expect(uni.kind).toBe("university");
    const facs = depts.filter((d) => d.kind === "faculty");
    expect(facs).toHaveLength(3);
    expect(facs.every((f) => f.parentId === uni.id)).toBe(true);
    expect(facs[0].name).toMatchObject({ uz: expect.stringContaining("fakulteti") });

    const gs = await db.select().from(groups);
    expect(gs).toHaveLength(6);
    expect(gs.every((g) => facs.some((f) => f.id === g.facultyId))).toBe(true);

    expect(await cnt(employees)).toBe(5);
    const ts = await db.select().from(tutors);
    expect(ts).toHaveLength(4); // "Prorektor" tyutor emas
    expect(ts.every((t) => t.facultyId && t.active)).toBe(true);

    const ss = await db.select().from(students);
    expect(ss).toHaveLength(60);
    const s = ss.find((x) => x.hemisId === 10000)!;
    expect(s.groupId).toBe(gs.find((g) => g.hemisId === 101)!.id);
    expect(s.facultyId).toBe(facs.find((f) => f.hemisId === 10)!.id);
    // living_status_code — student-list'dan YOZILMAYDI (SOURCE-MAP §1(2): faqat Tutor API T2)
    expect(s).toMatchObject({ birthYear: 2006, gpa: 2, livingStatusCode: null, accommodationCode: "11", paymentFormCode: "11", hemisActive: true });
    expect(s.hemisUpdatedAt).toBeInstanceOf(Date);

    // runlar va kursorlar
    const runs = await db.select().from(syncRuns).where(eq(syncRuns.status, "success"));
    expect(runs.length).toBeGreaterThanOrEqual(5);
    expect(runs.find((r) => r.resource === "students")).toMatchObject({ mode: "full", itemsSeen: 60, itemsUpserted: 60, pagesDone: 1, errorsCount: 0 });
    const [cur] = await db.select().from(syncCursors).where(eq(syncCursors.resource, "students"));
    expect(cur.lastSuccessCursor).toBeInstanceOf(Date);
    expect(cur.lastFullAt).toBeInstanceOf(Date);

    // HAR so'rov B2 hemisFetch jurnalida (token yo'q)
    const logs = await db.select().from(hemisRequestLog).where(eq(hemisRequestLog.bucket, "backend"));
    expect(logs.length).toBeGreaterThanOrEqual(6);
    expect(logs.length).toBe(mock.state.stats.total);
    expect(JSON.stringify(logs)).not.toContain(MOCK.apiToken);
    expect(mock.state.stats.status429).toBe(0);
  });

  it("idempotent: repeated full run creates no duplicates", async () => {
    await runSync("students", { ...manual, mode: "full", source: source() });
    await runSync("students", { ...manual, mode: "full", source: source() });
    expect(await cnt(students)).toBe(60);
  });

  it("incremental: updated_at_from = cursor − 10 min (unix s)", async () => {
    const T0 = Date.UTC(2026, 8, 1); // mock: updated_at = T0 + gi·3600 + i·60
    await db
      .insert(syncCursors)
      .values({ resource: "students", lastSuccessCursor: new Date(T0 + 3 * 3600_000 + 10 * 60_000) })
      .onConflictDoUpdate({ target: syncCursors.resource, set: { lastSuccessCursor: new Date(T0 + 3 * 3600_000 + 10 * 60_000) } });
    const r = await runSync("students", { trigger: "cron", source: source(), now: () => new Date("2026-12-10T10:00:00+05:00") });
    expect(r).toMatchObject({ mode: "incremental", status: "success", itemsSeen: 30 }); // 3..5-guruhlar
    const [run] = await db.select().from(syncRuns).where(eq(syncRuns.id, r.runId!));
    expect(run.cursorFrom!.getTime()).toBe(T0 + 3 * 3600_000);
    const [cur] = await db.select().from(syncCursors).where(eq(syncCursors.resource, "students"));
    expect(cur.lastSuccessCursor!.getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it("full: unseen → hemis_active=false; demo (negative hemis_id) untouched; incremental never deactivates", async () => {
    await runSync("students", { ...manual, mode: "full", source: source() });
    const [g] = await db.select().from(groups).limit(1);
    await db.insert(students).values([
      { hemisId: 99999, fullName: "Gone Sintetik", groupId: g.id },
      { hemisId: -5, fullName: "Demo Sintetik", groupId: g.id },
    ]);
    const inc = await runSync("students", { ...manual, mode: "incremental", source: source() });
    expect(inc.itemsDeactivated).toBe(0);
    const full = await runSync("students", { ...manual, mode: "full", source: source() });
    expect(full).toMatchObject({ status: "success", itemsDeactivated: 1 });
    const rows = await db.select({ h: students.hemisId, a: students.hemisActive }).from(students).where(lt(students.hemisId, 0));
    expect(rows).toEqual([{ h: -5, a: true }]);
    const [gone] = await db.select().from(students).where(eq(students.hemisId, 99999));
    expect(gone.hemisActive).toBe(false);
  });

  it("one sync at a time: second start → SyncBusyError; stale run is recovered", async () => {
    const r1 = await startRun(db, { resource: "groups", mode: "full", trigger: "manual" });
    await expect(startRun(db, { resource: "students", mode: "full", trigger: "manual" })).rejects.toBeInstanceOf(SyncBusyError);
    await expect(runSync("departments", { ...manual, source: source() })).rejects.toMatchObject({ code: "SYNC_BUSY", retryable: true, retryAfterMs: 60_000 });
    expect(mock.state.stats.total).toBe(0); // qulf band — HEMIS'ga so'rov yo'q
    // jarayon o'lgan: heartbeat eski → keyingi start qulfni bo'shatadi
    await db.update(syncRuns).set({ heartbeatAt: new Date(Date.now() - 16 * 60_000), startedAt: new Date(Date.now() - 16 * 60_000) }).where(eq(syncRuns.id, r1.id));
    const r = await runSync("departments", { ...manual, source: source() });
    expect(r.status).toBe("success");
    const [old] = await db.select().from(syncRuns).where(eq(syncRuns.id, r1.id));
    expect(old).toMatchObject({ status: "failed", error: "stale" });
  });

  it("429 → circuit breaker paused, run failed, no further HEMIS calls", async () => {
    mock.setScenario("rate_limit", { retryAfter: 0 });
    const l = lim({ minPauseMs: 50 });
    await expect(runSync("departments", { ...manual, source: source({ limiter: l }) })).rejects.toMatchObject({ code: "RATE_LIMITED" });
    const s = await l.status();
    expect(s.pausedUntil).not.toBeNull();
    const [run] = await db.select().from(syncRuns).orderBy(sql`${syncRuns.createdAt} desc`).limit(1);
    expect(run).toMatchObject({ resource: "departments", status: "failed", error: "RATE_LIMITED" });
    // 5 urinish (backoff) — undan ko'p emas
    expect(mock.state.stats.total).toBeLessThanOrEqual(5);
    // qulf bo'shagan
    expect(await cnt(syncRuns, eq(syncRuns.status, "running"))).toBe(0);
  });

  it("401 → UNAUTHORIZED, not retried, run failed", async () => {
    await expect(runSync("groups", { ...manual, source: source({ token: "wrong-fake-token" }) })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(mock.state.stats.total).toBe(1);
  });

  it("time window: cron full outside 02:00–05:00 → departments skipped, students downgraded", async () => {
    const noon = () => new Date("2026-12-10T12:00:00+05:00");
    const d = await runSync("departments", { trigger: "cron", source: source(), now: noon });
    expect(d).toMatchObject({ status: "skipped", note: "outside_full_window", runId: null });
    await db.insert(syncCursors).values({ resource: "students", lastSuccessCursor: new Date() }).onConflictDoUpdate({ target: syncCursors.resource, set: { lastSuccessCursor: new Date() } });
    const s = await runSync("students", { trigger: "cron", mode: "full", source: source(), now: noon });
    expect(s.mode).toBe("incremental");
    const night = await runSync("departments", { trigger: "cron", source: source(), now: () => new Date("2026-12-10T02:00:00+05:00") });
    expect(night.status).toBe("success");
    expect(mock.state.stats.total).toBeGreaterThan(0);
  });

  it("no PII leaves the sync: no passport/pinfl columns filled from mock, no errors", async () => {
    await runSync("students", { ...manual, mode: "full", source: source() });
    expect(await cnt(students, isNotNull(students.phoneEnc))).toBe(0);
    expect(await cnt(syncErrors)).toBe(0);
    expect(await cnt(students, and(gt(students.hemisId, 0), isNotNull(students.pinflHash)))).toBe(0); // mock PINFL bermaydi
  });
});
