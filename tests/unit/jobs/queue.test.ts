import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migratePgliteClient } from "@/db/migrate";
import { backoffMs, claimNext, completeJob, enqueue, failJob, getJob, recoverStaleJobs, rowsOf } from "@/server/jobs/queue";
import { clearRegistry, registerJob } from "@/server/jobs/registry";
import { createSchedulerState, tickScheduler } from "@/server/jobs/scheduler";
import { PermanentJobError, type SqlExecutor } from "@/server/jobs/types";
import { retryPolicy, runOnce, type WorkerOptions } from "@/server/jobs/worker";

let pg: PGlite;
let db: SqlExecutor;
const silent = () => {};

beforeAll(async () => {
  // B1 haqiqiy migratsiyasi (`drizzle/`) — `jobs` sxemasi shartnoma bo'yicha tekshiriladi
  pg = new PGlite({ extensions: { btree_gist } });
  await migratePgliteClient(pg);
  db = drizzle(pg) as unknown as SqlExecutor;
});
afterAll(async () => {
  await pg.close();
});
beforeEach(async () => {
  await pg.exec("DELETE FROM jobs");
  clearRegistry();
});

const noBackoff = { baseMs: 0, maxMs: 0, jitter: 0 };

function opts(extra: Partial<WorkerOptions> = {}): WorkerOptions {
  return { db, workerId: "w1", signal: new AbortController().signal, log: silent, backoff: noBackoff, ...extra };
}

describe("queue", () => {
  it("dedupe: faol ish bitta; tugagach yangi run mumkin, kalit tarixda qoladi", async () => {
    const a = await enqueue(db, { kind: "sync:students", dedupeKey: "sync:students" });
    const b = await enqueue(db, { kind: "sync:students", dedupeKey: "sync:students" });
    expect(a.created).toBe(true);
    expect(b).toEqual({ id: a.id, created: false });

    const job = await claimNext(db, "w1", ["sync:students"]);
    expect(job?.id).toBe(a.id);
    expect(job?.attempts).toBe(1);
    expect((await enqueue(db, { kind: "sync:students", dedupeKey: "sync:students" })).created).toBe(false); // running ham faol

    await completeJob(db, job!, "w1", { upserted: 3 });
    const done = await getJob(db, a.id);
    expect(done).toMatchObject({ status: "done", dedupeKey: "sync:students", result: { upserted: 3 } });
    expect((await enqueue(db, { kind: "sync:students", dedupeKey: "sync:students" })).created).toBe(true);
  });

  it("claim: faqat ma'lum turlar, run_at kelganlar, ikki marta berilmaydi", async () => {
    await enqueue(db, { kind: "cleanup" });
    await enqueue(db, { kind: "sla:tick", runAt: new Date(Date.now() + 3600_000) });
    await enqueue(db, { kind: "report:render" });
    const j1 = await claimNext(db, "w1", ["cleanup", "sla:tick"]);
    expect(j1?.kind).toBe("cleanup");
    expect(await claimNext(db, "w2", ["cleanup", "sla:tick"])).toBeNull();
    expect(await claimNext(db, "w2", [])).toBeNull();
  });

  it("fail: backoff bilan qayta navbat, max_attempts da failed; keyin yangi run qo'yiladi", async () => {
    const { id } = await enqueue(db, { kind: "cleanup", dedupeKey: "cleanup", maxAttempts: 2 });
    let job = (await claimNext(db, "w1", ["cleanup"]))!;
    expect(await failJob(db, job, "w1", new Error("boom token=abc"), { backoff: noBackoff })).toBe("queued");
    let row = (await getJob(db, id))!;
    expect(row.status).toBe("queued");
    expect(row.lastError).toContain("boom");
    expect(row.lastError).not.toContain("abc");
    job = (await claimNext(db, "w1", ["cleanup"]))!;
    expect(job.attempts).toBe(2);
    expect(await failJob(db, job, "w1", new Error("boom2"), { backoff: noBackoff })).toBe("failed");
    row = (await getJob(db, id))!;
    expect(row.status).toBe("failed");
    expect((await enqueue(db, { kind: "cleanup", dedupeKey: "cleanup" })).created).toBe(true);
  });

  it("boshqa worker egallagan ishni yakunlay olmaydi", async () => {
    const { id } = await enqueue(db, { kind: "cleanup" });
    const job = (await claimNext(db, "w1", ["cleanup"]))!;
    await completeJob(db, job, "w-other", {});
    expect((await getJob(db, id))!.status).toBe("running");
  });

  it("eskirgan qulf tiklanadi", async () => {
    const { id } = await enqueue(db, { kind: "cleanup" });
    await claimNext(db, "w1", ["cleanup"]);
    await db.execute(sql`UPDATE jobs SET locked_at = now() - interval '2 hours' WHERE id = ${id}`);
    expect(await recoverStaleJobs(db, 30 * 60_000)).toBe(1);
    expect((await getJob(db, id))!.status).toBe("queued");
  });

  it("backoff eksponensial va cheklangan", () => {
    const o = { baseMs: 1000, maxMs: 8000, jitter: 0 };
    expect([1, 2, 3, 4, 5].map((n) => backoffMs(n, o))).toEqual([1000, 2000, 4000, 8000, 8000]);
    const j = backoffMs(1, { baseMs: 1000, jitter: 0.2, random: () => 1 });
    expect(j).toBe(1200);
  });
});

describe("worker.runOnce", () => {
  it("handler natijasi saqlanadi", async () => {
    registerJob({ kind: "cleanup", handler: async (p: unknown) => ({ got: p }) });
    const { id } = await enqueue(db, { kind: "cleanup", payload: { days: 30 } });
    const r = await runOnce(opts());
    expect(r?.outcome).toBe("done");
    expect((await getJob(db, id))!.result).toEqual({ got: { days: 30 } });
    expect(await runOnce(opts())).toBeNull();
  });

  it("flag o'chiq yoki resolver yo'q → skipped", async () => {
    registerJob({ kind: "ai:summary", flag: "ai.summary", handler: () => ({}) });
    await enqueue(db, { kind: "ai:summary" });
    expect((await runOnce(opts()))?.outcome).toBe("skipped");
    await enqueue(db, { kind: "ai:summary" });
    expect((await runOnce(opts({ isFlagEnabled: async () => true })))?.outcome).toBe("done");
  });

  it("noto'g'ri payload / PermanentJobError → darhol failed", async () => {
    registerJob({
      kind: "report:render",
      parse: (p) => {
        if (!p || typeof p !== "object" || !("type" in p)) throw new Error("type required");
        return p;
      },
      handler: () => ({}),
    });
    await enqueue(db, { kind: "report:render", payload: {} });
    expect((await runOnce(opts()))?.outcome).toBe("failed");

    registerJob({ kind: "cleanup", handler: () => { throw new PermanentJobError("nope"); } });
    await enqueue(db, { kind: "cleanup" });
    expect((await runOnce(opts()))?.outcome).toBe("failed");
  });

  it("HEMIS 429 → kamida 60 s kutish; retryable:false → failed", async () => {
    expect(retryPolicy({ name: "HemisError", code: "RATE_LIMITED", retryable: true })).toEqual({ permanent: false, minDelayMs: 60_000 });
    expect(retryPolicy({ name: "HemisError", code: "RATE_LIMITED", retryAfterMs: 120_000 }).minDelayMs).toBe(120_000);
    expect(retryPolicy({ name: "HemisError", code: "FORBIDDEN", status: 403, retryable: false }).permanent).toBe(true);

    registerJob({ kind: "sync:students", handler: () => { throw Object.assign(new Error("429"), { name: "HemisError", code: "RATE_LIMITED" }); } });
    const { id } = await enqueue(db, { kind: "sync:students" });
    expect((await runOnce(opts()))?.outcome).toBe("queued");
    const rows = rowsOf(await db.execute(sql`SELECT extract(epoch from (run_at - now())) AS s FROM jobs WHERE id = ${id}`));
    expect(Number(rows[0].s)).toBeGreaterThanOrEqual(59);
  });
});

describe("scheduler", () => {
  it("daqiqada bir marta, dedupe bilan", async () => {
    const st = createSchedulerState();
    const at = new Date("2027-01-12T04:00:10+05:00");
    const entries = [{ kind: "kpi:nightly-recalc" as const, cron: "0 4 * * *" }];
    const r1 = await tickScheduler(db, at, entries, st);
    expect(r1.enqueued).toEqual(["kpi:nightly-recalc"]);
    const r2 = await tickScheduler(db, new Date("2027-01-12T04:00:40+05:00"), entries, st);
    expect(r2.skipped).toBe(true);
    const r3 = await tickScheduler(db, at, entries, createSchedulerState()); // worker qayta ishga tushdi
    expect(r3.deduped).toEqual(["kpi:nightly-recalc"]);
    const cnt = rowsOf(await db.execute(sql`SELECT count(*)::int AS n FROM jobs`));
    expect(cnt[0].n).toBe(1);
  });
});
