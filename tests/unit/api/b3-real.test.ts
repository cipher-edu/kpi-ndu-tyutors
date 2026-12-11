/**
 * B3 — REAL servislar va API (D-62d, SOURCE-MAP §10 B3): dashboard 5 tab, monitoring jonli hisob, tyutorlar/talaba pasporti,
 * `/me`, bildirishnomalar, `GET /sync/status`, `POST /sync/run` (dev in-process + 409 busy). RBAC/scope, zod, IDOR (boshqa fakultet → 404).
 * PGlite + B1 haqiqiy migratsiyasi; ma'lumot sintetik (PII yo'q). HEMIS/fetch chaqirilmasligi tekshiriladi.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_db")).createTestDb());

// Dev in-process sinxron: haqiqiy runSync (HEMIS) o'rniga boshqariladigan va'da
const syncCtl = vi.hoisted(() => ({ resolve: null as null | (() => void), calls: [] as string[] }));
vi.mock("@/server/sync", async (orig) => {
  const real = await orig<typeof import("@/server/sync")>();
  const pending = (name: string) => {
    syncCtl.calls.push(name);
    return new Promise<never[]>((res) => {
      syncCtl.resolve = () => res([]);
    });
  };
  return { ...real, runSync: vi.fn((r: string) => pending(r)), runSyncChain: vi.fn(() => pending("all")), runNightly: vi.fn(() => pending("all")) };
});

import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { configureActorResolver, type HttpActor } from "@/server/http";
import { getDashboardRating, getDashboardRisk, getDashboardSocial, getDashboardTutorKpi, getMonitoringTab, getRealOverview, getSyncStatus, monitoringColumns, monitoringListOptions, nextCronRun, scheduleText } from "@/server/monitoring";
import { getMySummary, getTutor, inprocState, listTutors, tutorsSummary, TUTOR_LIST_OPTIONS } from "@/server/org";
import { listNotifications } from "@/server/notify";
import { getStudentPassport } from "@/server/students";
import { parseListQuery } from "@/server/http";
import * as overviewRoute from "@/app/api/v1/dashboard/overview/route";
import * as ratingRoute from "@/app/api/v1/dashboard/rating/route";
import * as riskRoute from "@/app/api/v1/dashboard/risk/route";
import * as tutorKpiRoute from "@/app/api/v1/dashboard/tutor-kpi/route";
import * as syncStatusRoute from "@/app/api/v1/sync/status/route";
import * as settingsSyncRoute from "@/app/api/v1/settings/sync/route";
import * as syncRunRoute from "@/app/api/v1/sync/run/route";
import * as studentRoute from "@/app/api/v1/students/[id]/route";
import * as tutorRoute from "@/app/api/v1/tutors/[id]/route";
import * as meRoute from "@/app/api/v1/me/route";
import * as notificationsRoute from "@/app/api/v1/notifications/route";
import { actors, ID, seed } from "./_seed";

const ORIGIN = "http://127.0.0.1:3200";
let current: HttpActor | null = null;
const as = (a: unknown) => {
  current = a as HttpActor;
};
const ctx = <P extends Record<string, string>>(params: P = {} as P) => ({ params: Promise.resolve(params) });
const get = (path: string) => new Request(`${ORIGIN}${path}`);
const post = (path: string, body: unknown, origin: string | null = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...(origin ? { origin } : {}) } });
const fetchSpy = vi.fn(async () => {
  throw new Error("HEMIS/tashqi fetch chaqirilmasligi kerak");
});
const NOW = new Date();

beforeAll(async () => {
  vi.stubEnv("APP_ORIGIN", ORIGIN);
  vi.stubGlobal("fetch", fetchSpy);
  await seed();
  // Jonli monitoring sinovi uchun snapshotlar yo'q (metrics:build ishlamagan holat)
  await db.execute(sql`delete from monitoring_snapshots`);
  await db.execute(sql`delete from metric_defs`);
  await db.insert(s.classifiers).values([
    { classifier: "h_gender", code: "11", name: { uz: "Erkak" } },
    { classifier: "h_gender", code: "12", name: { uz: "Ayol" } },
    { classifier: "h_accommodation", code: "11", name: { uz: "O'z uyida" } },
    { classifier: "h_accommodation", code: "12", name: { uz: "Talabalar turar joyida" } },
    { classifier: "h_accommodation", code: "13", name: { uz: "Ijarada" } },
    { classifier: "h_social_category", code: "10", name: { uz: "Yetim" } },
    { classifier: "h_social_category", code: "20", name: { uz: "Boshqa" } },
    { classifier: "h_payment_form", code: "11", name: { uz: "Davlat granti" } },
    { classifier: "h_payment_form", code: "12", name: { uz: "To'lov-shartnoma" } },
    { classifier: "h_course", code: "11", name: { uz: "1-kurs" } },
  ]);
  // S1: ijarada, yetim, kontrakt, 1-kurs; S2: TTJ; S4: GPA 0 (baholanmagan, D-65d)
  await db.execute(sql`update students set accommodation_code = '13', social_category_code = '10', payment_form_code = '12', level_code = '11' where id = ${ID.S1}`);
  await db.execute(sql`update students set accommodation_code = '12', social_category_code = '20', payment_form_code = '11' where id = ${ID.S2}`);
  await db.execute(sql`update students set gpa = 0 where id = ${ID.S4}`);
  await db.insert(s.visits).values({ tutorId: ID.T1, studentId: ID.S1, visitedAt: new Date(NOW.getTime() - 3600_000), kind: "home" });
  await db.insert(s.auditLog).values({ action: "auth.login", entity: "user", actorUserId: ID.U_T1, at: new Date(NOW.getTime() - 3600_000) });
  configureActorResolver(async () => current);
});
afterAll(() => {
  configureActorResolver(null);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("dashboard overview (real)", () => {
  it("yashash joyi = h_accommodation; GPA 0 → baholanmagan; manbasiz bloklar reason bilan", async () => {
    const o = await getRealOverview(actors.admin as never, {});
    expect(o.total).toBe(4);
    expect(o.avgGpa).toBe(2.97); // (3.8 + 2.1 + 3.0) / 3 — 0 kirmaydi
    expect(o.lowGpa).toBe(1);
    expect(o.ungraded).toBe(1);
    expect(o.gpaBands.find((b) => b.key === "none")?.value).toBe(1);
    expect(o.living.map((x) => [x.label, x.value])).toEqual(expect.arrayContaining([["Ijarada", 1], ["Talabalar turar joyida", 1], ["Ko'rsatilmagan", 2]]));
    // living_status_code (Tutor API maydoni) — seed'da 2 talabada bor → qamrov 2/4
    expect(o.livingStatus).toMatchObject({ reason: null, value: { covered: 2, of: 4 } });
    expect(o.expelled).toEqual({ value: null, reason: "not_synced" });
    expect(o.contract).toEqual({ value: null, reason: "not_synced" });
    expect(o.lowAttendance).toEqual({ value: null, reason: "not_synced" });
    expect(o.load).toMatchObject({ reason: null, value: { tutors: 2, avg: 1.5, median: 1.5 } });
    expect(o.visitCoverage).toMatchObject({ reason: null, value: { visited: 1, assigned: 3, notVisited: 2 } });
    expect(o.risk).toMatchObject({ reason: null, value: { high: 1, critical: 1 } });
    expect(o.coverage).toMatchObject({ linkedTutors: 2, totalTutors: 2 });
    expect(o.sources.map((x) => x.key)).toEqual(["students", "tutor_links", "status_events", "contracts", "attendance"]);
    expect(o.courses).toEqual(expect.arrayContaining([{ course: "1-kurs", grant: 0, contract: 1 }]));
  });

  it("dekan — faqat o'z fakulteti; boshqa fakultet filtri bo'sh natija beradi (scope ustun)", async () => {
    const d = await getRealOverview(actors.dean as never, {});
    expect(d.total).toBe(3);
    const other = await getRealOverview(actors.dean as never, { facultyId: ID.F2 });
    expect(other.total).toBe(0);
  });

  it("route: zod (faculty uuid), 401/403, tyutor 403", async () => {
    as(actors.admin);
    const r = await overviewRoute.GET(get(`/api/v1/dashboard/overview?faculty=${ID.F1}`), ctx());
    expect(r.status).toBe(200);
    expect((await r.json()).data.total).toBe(3);
    expect((await overviewRoute.GET(get("/api/v1/dashboard/overview?faculty=abc"), ctx())).status).toBe(400);
    as(actors.tutor);
    expect((await overviewRoute.GET(get("/api/v1/dashboard/overview"), ctx())).status).toBe(403);
    current = null;
    expect((await overviewRoute.GET(get("/api/v1/dashboard/overview"), ctx())).status).toBe(401);
  });
});

describe("dashboard rating / risk / social / tutor-kpi", () => {
  it("rating: toifalar (a'lo ≥ 4.5, yaxshi ≥ 3.5, qoniqarli ≥ 3.0, past), o'rin, baholanmagan alohida", async () => {
    const r = await getDashboardRating(actors.admin as never, {});
    expect(r.cards).toMatchObject({ total: 4, graded: 3, avgGpa: 2.97, ungraded: 1, excellent: { count: 0 }, good: { count: 1 }, satisfactory: { count: 1 }, low: { count: 1 } });
    expect(r.items.map((x) => [x.fullName, x.rank, x.band])).toEqual([
      ["Talaba Bir", 1, "good"],
      ["Talaba Uch", 2, "satisfactory"],
      ["Talaba Ikki", 3, "low"],
      ["Talaba To'rt", null, "ungraded"],
    ]);
    const low = await getDashboardRating(actors.admin as never, { band: "low" });
    expect(low.items.map((x) => [x.fullName, x.rank])).toEqual([["Talaba Ikki", 3]]);
    expect(r.universityAvg).toBe(2.97);
    const d = await getDashboardRating(actors.dean as never, {});
    expect(d.cards.total).toBe(3);
    expect(d.universityAvg).toBeNull();
    as(actors.admin);
    expect((await ratingRoute.GET(get("/api/v1/dashboard/rating?band=zzz"), ctx())).status).toBe(400);
    expect((await ratingRoute.GET(get("/api/v1/dashboard/rating?size=1000"), ctx())).status).toBe(400);
  });

  it("risk: student_risk_scores; dekan scope; tyutor nomi", async () => {
    const r = await getDashboardRisk(actors.admin as never, {});
    expect(r.cards).toEqual({ value: { high: 1, medium: 0, stable: 0, critical: 1 }, reason: null });
    expect(r.items[0]).toMatchObject({ fullName: "Talaba Ikki", tutorName: "Aliyev Tyutor", score: 70, critical: true });
    const d = await getDashboardRisk(actors.dean as never, { faculty: ID.F2 });
    expect(d.total).toBe(0);
    as(actors.leadership);
    expect((await riskRoute.GET(get("/api/v1/dashboard/risk?level=high"), ctx())).status).toBe(200);
  });

  it("social: ijtimoiy himoya real (klassifikator nomi bo'yicha), faollik — Tutor API sababi", async () => {
    const r = await getDashboardSocial(actors.admin as never, {});
    expect(r.protection).toMatchObject({ reason: null, value: { orphan: 1, disabled: 0 } });
    expect(r.activity).toEqual({ value: null, reason: "tutor_api_not_connected" });
  });

  it("tutor-kpi: KPI moduli yo'q → module_not_configured, ishtirokchilar real", async () => {
    const r = await getDashboardTutorKpi(actors.admin as never, {});
    expect(r).toMatchObject({ tutors: 2, participants: 2, results: { value: null, reason: "module_not_configured" } });
    as(actors.dean);
    const res = await tutorKpiRoute.GET(get("/api/v1/dashboard/tutor-kpi"), ctx());
    expect((await res.json()).data.tutors).toBe(1);
  });
});

describe("monitoring — jonli hisob (snapshot yo'q)", () => {
  const run = async (actor: unknown, tab: string) => {
    const cols = await monitoringColumns(tab as never);
    return getMonitoringTab(actor as never, tab, parseListQuery(new URLSearchParams(), monitoringListOptions(cols)), cols);
  };
  const row = (r: Awaited<ReturnType<typeof run>>, id: string) => r.items.find((x) => x.tutorId === id)!.metrics;

  it("students: jins, turar joy (mapping), grant/kontrakt — tyutor kesimida", async () => {
    const r = await run(actors.admin, "students");
    expect(r.source).toBe("live");
    const t1 = row(r, ID.T1);
    expect([t1["students.total"].value, t1["students.male"].value, t1["students.female"].value]).toEqual([2, 1, 1]);
    expect([t1["students.rent"].value, t1["students.dorm"].value, t1["students.at_home"].value]).toEqual([1, 1, 0]);
    expect([t1["students.contract"].value, t1["students.grant"].value]).toEqual([1, 1]);
    expect(r.totals["students.total"].value).toBe(3);
    expect(r.coverage).toMatchObject({ linkedTutors: 2, totalTutors: 2 });
  });

  it("logins: audit `auth.login`; ERP akkaunti yo'q tyutor → no_erp_account", async () => {
    const r = await run(actors.admin, "logins");
    expect(row(r, ID.T1)["logins.month"].value).toBeGreaterThanOrEqual(1);
    expect(row(r, ID.T1)["logins.last_days_ago"].value).toBe(0);
    expect(row(r, ID.T2)["logins.month"]).toMatchObject({ value: null, reason: "no_erp_account" });
  });

  it("visits: oylik tashrif, qamrov (DQ-09), etilmaganlar", async () => {
    const r = await run(actors.admin, "visits");
    const t1 = row(r, ID.T1);
    expect(t1["visits.month"].value).toBe(1);
    expect(t1["visits.coverage_pct"]).toMatchObject({ value: 50, numerator: 1, denominator: 2 });
    expect(t1["visits.not_visited"].value).toBe(1);
    expect(r.totals["visits.coverage_pct"]).toMatchObject({ numerator: 1, denominator: 3, value: 33.3 });
  });

  it("academic: GPA o'rtacha (0 kirmaydi), past GPA < 3.0; qarz — sinxronlanmagan", async () => {
    const r = await run(actors.admin, "academic");
    expect(row(r, ID.T1)["academic.gpa_avg"].value).toBe(2.95);
    expect(row(r, ID.T1)["academic.gpa_low"].value).toBe(1);
    expect(row(r, ID.T1)["academic.debt"]).toMatchObject({ value: null, reason: "not_synced" });
  });

  it("tasks/attendance/status/contract — ustun sababi; social — real", async () => {
    expect((await run(actors.admin, "tasks")).columns.every((c) => c.reason === "tutor_api_not_connected")).toBe(true);
    expect((await run(actors.admin, "attendance")).columns.every((c) => c.reason === "not_synced")).toBe(true);
    const st = await run(actors.admin, "status");
    expect(st.columns.find((c) => c.key === "status.disciplinary")?.reason).toBe("hemis_field_absent");
    expect((await run(actors.admin, "contract")).columns.every((c) => c.reason === "not_synced")).toBe(true);
    // contract-list sinxronlangach: S1 — 25% to'langan, S2 — 100%
    await db.execute(sql`insert into student_contracts (hemis_id, student_hemis_id, student_id, education_year, amount, paid, synced_at)
      select 9001, hemis_id, id, '2026', 1000, 250, now() from students where id = ${ID.S1}
      union all select 9002, hemis_id, id, '2026', 800, 800, now() from students where id = ${ID.S2}`);
    const ct = row(await run(actors.admin, "contract"), ID.T1);
    expect([ct["contract.total"].value, ct["contract.paid_25"].value, ct["contract.paid_100"].value]).toEqual([2, 1, 1]);
    expect(ct["contract.paid_pct"]).toMatchObject({ numerator: 1050, denominator: 1800 });
    await db.execute(sql`delete from student_contracts`);
    expect(row(await run(actors.admin, "social"), ID.T1)["social.orphan"].value).toBe(1);
  });

  it("dekan: faqat o'z fakulteti tyutorlari, jamisiz; tyutor 403", async () => {
    const d = await run(actors.dean, "students");
    expect(d.items.map((x) => x.tutorId)).toEqual([ID.T1]);
    expect(d.totals).toEqual({});
    await expect(run(actors.tutor, "students")).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("tyutorlar, talaba pasporti, /me — IDOR", () => {
  it("ro'yxat qo'shimchalari real: risk, qamrov, token, KPI sababi; summary", async () => {
    const { items } = await listTutors(actors.admin as never, parseListQuery(new URLSearchParams("sort=fullName"), TUTOR_LIST_OPTIONS));
    const t1 = items.find((t) => t.id === ID.T1)!;
    expect(t1).toMatchObject({ studentCount: 2, visitedCount: 1, coverage: 50, risk: { high: 1, medium: 0, stable: 0 }, hasHemisToken: false, kpi: null });
    expect(t1.reasons).toMatchObject({ kpi: "module_not_configured" });
    expect(items.find((t) => t.id === ID.T2)!.reasons).toMatchObject({ risk: "not_computed", lastLoginAt: "no_erp_account" });
    const sum = await tutorsSummary(actors.admin as never);
    expect(sum).toMatchObject({ tutors: 2, faculties: 2, linkedTutors: 2, students: 3, avgLoad: 1.5, redGroups: 1 });
    const filtered = await listTutors(actors.admin as never, parseListQuery(new URLSearchParams("filter[token]=true"), TUTOR_LIST_OPTIONS));
    expect(filtered.total).toBe(0);
  });

  it("IDOR: dekan boshqa fakultet tyutori/talabasi → 404; tyutor begona talaba → 404", async () => {
    as(actors.dean);
    expect((await tutorRoute.GET(get(`/api/v1/tutors/${ID.T2}`), ctx({ id: ID.T2 }))).status).toBe(404);
    expect((await studentRoute.GET(get(`/api/v1/students/${ID.S3}`), ctx({ id: ID.S3 }))).status).toBe(404);
    expect((await studentRoute.GET(get(`/api/v1/students/${ID.S1}`), ctx({ id: ID.S1 }))).status).toBe(200);
    as(actors.tutor);
    expect((await studentRoute.GET(get(`/api/v1/students/${ID.S3}`), ctx({ id: ID.S3 }))).status).toBe(404);
    expect((await studentRoute.GET(get(`/api/v1/students/not-a-uuid`), ctx({ id: "not-a-uuid" }))).status).toBe(404);
    await expect(getTutor(actors.dean as never, ID.T2)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("talaba pasporti: nomlar (D-66d), GPA 0 → null, manbasiz bloklar reason", async () => {
    const p = await getStudentPassport(actors.admin as never, ID.S1);
    expect(p.labels).toMatchObject({ accommodation: "Ijarada", socialCategory: "Yetim", paymentForm: "To'lov-shartnoma", gender: "Erkak", course: "1-kurs" });
    expect(p.attendance).toEqual({ value: null, reason: "not_synced" });
    expect(p.reasons).toMatchObject({ attendance: "not_synced", contract: "not_synced", roommates: "tutor_api_not_connected" });
    const s4 = await getStudentPassport(actors.admin as never, ID.S4);
    expect(s4.gpa).toBeNull();
    expect(s4.reasons).toMatchObject({ tutor: "no_tutor_links", livingStatus: "tutor_api_not_connected", gpa: "not_synced" });
  });

  it("/me: tyutor kabineti real; tyutor bo'lmagan → 404", async () => {
    const m = await getMySummary(actors.tutor as never);
    expect(m.students).toEqual({ value: 2, reason: null });
    expect(m.visits.coverage).toMatchObject({ value: { visited: 1, assigned: 2, pct: 50 } });
    expect(m.kpi).toEqual({ value: null, reason: "module_not_configured" });
    expect(m.tasks).toEqual({ value: null, reason: "tutor_api_not_connected" });
    as(actors.admin);
    expect((await meRoute.GET(get("/api/v1/me"), ctx())).status).toBe(404);
    as(actors.tutor);
    expect((await meRoute.GET(get("/api/v1/me"), ctx())).status).toBe(200);
  });
});

describe("sinxron holati va bildirishnomalar", () => {
  beforeAll(async () => {
    const t = (min: number) => new Date(NOW.getTime() - min * 60_000);
    await db.insert(s.syncRuns).values([
      { resource: "departments", mode: "full", trigger: "manual", status: "success", startedAt: t(30), finishedAt: t(29), itemsSeen: 106, itemsUpserted: 106, createdAt: t(30) },
      { resource: "tutor_links", mode: "full", trigger: "manual", status: "success", error: "no_tutor_pin", startedAt: t(20), finishedAt: t(19), createdAt: t(20) },
    ]);
    const [failed] = await db
      .insert(s.syncRuns)
      .values({ resource: "students", mode: "incremental", trigger: "cron", status: "failed", error: "RATE_LIMITED", startedAt: t(10), finishedAt: t(9), errorsCount: 1, createdAt: t(10) })
      .returning();
    await db.insert(s.syncErrors).values({ runId: failed!.id, page: 3, hemisId: 1001, code: "VALIDATION", message: "student.group: required" });
  });

  it("admin: to'liq holat — har resurs, keyingi reja, xatolar, HEMIS yuklamasi; fetch yo'q", async () => {
    const r = await getSyncStatus(actors.admin as never, { now: NOW });
    if (r.scope !== "full") throw new Error("full kutilgan");
    const dep = r.resources.find((x) => x.key === "departments")!;
    expect(dep).toMatchObject({ state: "ok", lastRun: { status: "success", itemsSeen: 106, durationMs: 60_000 } });
    expect(dep.nextRunAt).not.toBeNull();
    expect(r.resources.find((x) => x.key === "tutor_links")!.lastRun?.note).toBe("no_tutor_pin");
    expect(r.resources.find((x) => x.key === "students")!.state).toBe("failed");
    expect(r.resources.find((x) => x.key === "contracts")!.state).toBe("not_synced");
    expect(r.errors[0]).toMatchObject({ resource: "students", code: "VALIDATION", page: 3, hemisId: 1001 });
    expect(r.hemis).toMatchObject({ limitRps: 2, circuit: "closed" });
    expect(r.executor).toBe("queue");
    expect(r.lastSyncAt).not.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("boshqa rollar — faqat xulosa (xato matni/counterlar yo'q); 401", async () => {
    as(actors.dean);
    const res = await syncStatusRoute.GET(get("/api/v1/sync/status"), ctx());
    expect(res.status).toBe(200);
    const body = (await res.json()).data;
    expect(body.scope).toBe("summary");
    expect(body).not.toHaveProperty("errors");
    expect(body).not.toHaveProperty("hemis");
    expect(body.resources[0]).toEqual({ key: expect.any(String), label: expect.any(String), lastSuccessAt: expect.toSatisfy((v) => v === null || typeof v === "string"), state: expect.any(String) });
    as(actors.admin);
    expect((await (await settingsSyncRoute.GET(get("/api/v1/settings/sync"), ctx())).json()).data.scope).toBe("full");
    current = null;
    expect((await syncStatusRoute.GET(get("/api/v1/sync/status"), ctx())).status).toBe(401);
  });

  it("jadval: keyingi ishga tushish (Toshkent) va matn", () => {
    // 2026-12-11 00:00 Toshkent = 2026-12-10T19:00Z → "0 2 * * *" → 02:00 Toshkent = 21:00Z
    expect(nextCronRun("0 2 * * *", new Date("2026-12-10T19:00:00Z"))?.toISOString()).toBe("2026-12-10T21:00:00.000Z");
    expect(nextCronRun("0 7-21/2 * * *", new Date("2026-12-11T03:30:00Z"))?.toISOString()).toBe("2026-12-11T04:00:00.000Z");
    expect(scheduleText("0 4 * * 0", "full")).toBe("yakshanba 04:00 (to'liq)");
    expect(scheduleText("0 7-21/2 * * *", "incremental")).toBe("har kuni 07:00–21:00 har 2 soatda (inkremental)");
  });

  it("bildirishnomalar: real hodisalar (rol, sinxron xatosi), rolga qarab", async () => {
    const a = await listNotifications(actors.admin as never);
    expect(a.items.some((n) => n.kind === "sync_error" && n.title.includes("Talabalar") && n.body?.includes("RATE_LIMITED"))).toBe(true);
    expect(a.readTracking).toBe(true); // D-121: notification_reads
    const d = await listNotifications(actors.dean as never);
    expect(d.items.some((n) => n.kind === "sync_error")).toBe(false);
    expect(d.items.some((n) => n.kind === "role")).toBe(true);
    as(actors.tutor);
    const res = await notificationsRoute.GET(get("/api/v1/notifications?kind=role"), ctx());
    const body = await res.json();
    expect(body.data.every((n: { kind: string }) => n.kind === "role")).toBe(true);
    expect(body.meta).toMatchObject({ readTracking: true });
    expect((await notificationsRoute.GET(get("/api/v1/notifications?kind=xyz"), ctx())).status).toBe(400);
  });
});

describe("POST /sync/run — development: server ichida fon vazifasi, busy → 409", () => {
  beforeEach(async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEV_INPROC_SYNC", "true");
    await db.insert(s.featureFlags).values({ key: "integration.hemis", enabled: true }).onConflictDoUpdate({ target: s.featureFlags.key, set: { enabled: true } });
    const { clearSettingsCache } = await import("@/server/settings");
    clearSettingsCache();
  });

  it("202 inproc → ikkinchisi 409 SYNC_BUSY → tugagach yana 202; navbatga yozilmaydi; audit", async () => {
    as(actors.admin);
    const r1 = await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "students", mode: "incremental" }), ctx());
    expect(r1.status).toBe(202);
    expect((await r1.json()).data).toMatchObject({ jobId: null, executor: "inproc", resource: "students" });
    expect(syncCtl.calls).toEqual(["students"]);
    expect(inprocState().running).toBe(true);
    const r2 = await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "all" }), ctx());
    expect(r2.status).toBe(409);
    expect((await r2.json()).error).toMatchObject({ code: "CONFLICT", reason: "SYNC_BUSY" });
    const st = await getSyncStatus(actors.admin as never);
    expect(st).toMatchObject({ running: true, executor: "inproc" });
    syncCtl.resolve?.();
    await new Promise((r) => setTimeout(r, 10));
    expect(inprocState().running).toBe(false);
    const r3 = await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "all" }), ctx());
    expect(r3.status).toBe(202);
    syncCtl.resolve?.();
    await new Promise((r) => setTimeout(r, 10));
    expect(await db.select().from(s.jobs)).toHaveLength(0);
    const audits = await db.execute(sql`select after from audit_log where action = 'sync.run.manual'`);
    expect(JSON.stringify(audits)).toContain("inproc");
  });

  it("boshqa jarayonda `running` run (heartbeat yangi) → 409; Origin yo'q → 403; dekan → 403", async () => {
    as(actors.admin);
    await db.insert(s.syncRuns).values({ resource: "groups", mode: "full", trigger: "cron", status: "running", startedAt: new Date(), heartbeatAt: new Date() });
    const r = await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "groups" }), ctx());
    expect(r.status).toBe(409);
    expect(inprocState().running).toBe(false);
    await db.execute(sql`update sync_runs set status = 'failed' where status = 'running'`);
    expect((await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "groups" }, null), ctx())).status).toBe(403);
    as(actors.dean);
    expect((await syncRunRoute.POST(post("/api/v1/sync/run", { resource: "groups" }), ctx())).status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
