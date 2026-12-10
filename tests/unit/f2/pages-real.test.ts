/**
 * F2 — sahifa loader'lari FAQAT real servislar ustida (D-62d): dashboard 5 tab, monitoring 9 tab, tashriflar, tyutor kabineti.
 * Xotiradagi PGlite + B1 migratsiyasi + B3 test seed'i (sintetik, PII yo'q — faqat tests/**). `.data/pglite` ochilmaydi (D-64d).
 * Tekshiriladi: manbasiz blok → `{ value: null, reason }` (soxta 0 emas), biriktirish yo'q → `no_tutor_links`, noto'g'ri URL → 400 emas,
 * `src/**` F2 kodida mock/fixture/demo qoldig'i yo'q.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-request-id": "test-req" }) }));
vi.mock("@/db/client", async () => (await import("../api/_db")).createTestDb());

import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { courseOptions, dashboardFrame, fetchOverview, fetchRating, fetchRisk, fetchSocial, fetchTutorKpi } from "@/components/dashboard/data.server";
import { fetchMonitoring } from "@/components/monitoring/data.server";
import { fetchMySummary, fetchMyStudents } from "@/components/tutors/me.server";
import { fetchTutorStudentVisits, fetchVisits } from "@/components/visits/data.server";
import { actors, ID, seed } from "../api/_seed";

const A = actors.admin as never;
const T = actors.tutor as never;
const D = actors.dean as never;
const NOW = new Date();
const fetchSpy = vi.fn(async () => {
  throw new Error("HEMIS/tashqi fetch chaqirilmasligi kerak");
});

beforeAll(async () => {
  vi.stubGlobal("fetch", fetchSpy);
  await seed();
  await db.insert(s.classifiers).values([
    { classifier: "h_gender", code: "11", name: { uz: "Erkak" } },
    { classifier: "h_gender", code: "12", name: { uz: "Ayol" } },
    { classifier: "h_course", code: "11", name: { uz: "1-kurs" } },
    { classifier: "h_course", code: "12", name: { uz: "2-kurs" } },
  ]);
  await db.insert(s.visits).values({ tutorId: ID.T1, studentId: ID.S1, visitedAt: new Date(NOW.getTime() - 3600_000), kind: "home" });
});
afterAll(() => vi.unstubAllGlobals());

const okData = <T>(r: { ok: true; data: T } | { ok: false }): T => {
  expect(r.ok).toBe(true);
  return (r as { ok: true; data: T }).data;
};

describe("dashboard (real)", () => {
  it("Umumiy: real sonlar; manbasiz bloklar sabab bilan; demo bayrog'i yo'q", async () => {
    const r = await fetchOverview(A, {});
    expect(r).not.toHaveProperty("demo");
    const o = okData(r)!;
    expect(o.students.total).toBe(4);
    expect(o.expelled).toEqual({ value: null, reason: "not_synced" });
    expect(o.contract).toEqual({ value: null, reason: "not_synced" });
    expect(o.attendance.value).toBeNull();
    expect(o.lowAttendance.value).toBeNull();
    expect(o.visits).toMatchObject({ reason: null, value: { visited: 1, assigned: 3 } });
    expect(o.risk).toMatchObject({ reason: null, value: { high: 1, critical: 1 } });
    expect(o.gpaBands.every((b) => b.href?.startsWith("/students?gpa="))).toBe(true);
  });

  it("dekan — fakultet qulflangan; noto'g'ri URL filtrlari 400 emas, e'tiborsiz", async () => {
    const f = await dashboardFrame(D, { faculty: ID.F2 });
    expect(f.lockedFacultyId).toBe(ID.F1);
    expect(f.filters.faculty).toBe(ID.F1);
    const o = okData(await fetchOverview(A, { faculty: "x' or 1=1", course: "abc" }))!;
    expect(o.students.total).toBe(4);
    expect(await courseOptions()).toEqual([
      { value: "11", label: "1-kurs" },
      { value: "12", label: "2-kurs" },
    ]);
  });

  it("Reyting / Risk / Ijtimoiy / Tyutor KPI — B3 servislari, real", async () => {
    const rating = okData(await fetchRating(A, { sort: "evil", band: "nope", size: "999" }));
    expect(rating.cards.total).toBe(4);
    expect(rating.size).toBe(50);
    const risk = okData(await fetchRisk(A, { level: "critical" }));
    expect(risk.cards.value).toMatchObject({ high: 1, critical: 1 });
    expect(risk.items.map((x) => x.id)).toEqual([ID.S2]);
    const social = okData(await fetchSocial(A, {}));
    expect(social.students).toBe(4);
    expect(social.activity.reason).toBe("tutor_api_not_connected");
    const kpi = okData(await fetchTutorKpi(A, {}));
    expect(kpi?.results.value).toBeNull();
  });
});

describe("monitoring (real)", () => {
  it("9 tab: tyutor qatorlari, manbasiz ustunlar sababi bilan", async () => {
    for (const tab of ["students", "visits", "tasks", "attendance"] as const) {
      const m = okData(await fetchMonitoring(A, tab, { sort: "-nonexistent", faculty: "bad" }));
      expect(m.total).toBe(2);
      expect(m.items.map((x) => x.fullName).sort()).toEqual(["Aliyev Tyutor", "Valiyeva Tyutor"]);
    }
    const tasks = okData(await fetchMonitoring(A, "tasks", {}));
    // Tutor API vazifalari — tokenli tyutor yo'q → har katak manbasiz (soxta 0 emas)
    expect(tasks.items.every((r) => Object.values(r.metrics).every((c) => c.value === null && !!c.reason))).toBe(true);
    const dean = okData(await fetchMonitoring(D, "students", {}));
    expect(dean.items.map((x) => x.tutorId)).toEqual([ID.T1]);
    expect(dean.lockedFacultyId).toBe(ID.F1);
  });
});

describe("tashriflar va kabinet (real)", () => {
  it("tyutorlar kesimi: qamrov = Σ etilgan / Σ biriktirilgan; drawer etilmaganlar", async () => {
    const v = okData(await fetchVisits(A, {}));
    expect(v.summary.visits).toBe(1);
    expect(v.summary.coverage).toMatchObject({ reason: null, value: { visited: 1, assigned: 3, notVisited: 2 } });
    expect(v.byTutor?.total).toBe(2);
    const all = okData(await fetchVisits(A, { view: "all", sort: "drop table" }));
    expect(all.all?.items.map((x) => x.studentName)).toEqual(["Talaba Bir"]);
    // Drawer filtrlari: har biri FAQAT o'z yozuvlari (oldin "tanlangan" bosilsa ham etilmaganlar/hammasi chiqardi).
    const allSt = okData(await fetchTutorStudentVisits(A, ID.T1, {}))!;
    expect(allSt.show).toBe("all");
    expect(allSt.counts).toEqual({ all: 2, visited: 1, notVisited: 1 });
    expect(allSt.rows.map((x) => [x.fullName, x.visited])).toEqual([["Talaba Bir", true], ["Talaba Ikki", false]]);
    const vis = okData(await fetchTutorStudentVisits(A, ID.T1, { show: "visited" }))!;
    expect(vis.rows.map((x) => x.fullName)).toEqual(["Talaba Bir"]);
    expect(vis.rows[0]).toMatchObject({ visited: true, windowVisits: 1, daysSinceLast: 0, lastVisit: { kind: "home", tutorName: "Aliyev Tyutor", hasGeo: false, source: "erp" } });
    const nv = okData(await fetchTutorStudentVisits(A, ID.T1, { show: "not_visited" }))!;
    expect(nv.rows.map((x) => [x.fullName, x.visited, x.lastVisit, x.daysSinceLast])).toEqual([["Talaba Ikki", false, null, null]]);
    expect(okData(await fetchTutorStudentVisits(A, ID.T1, { show: "bogus" }))!.show).toBe("all");
    expect(okData(await fetchTutorStudentVisits(A, "not-a-uuid", {}))).toBeNull();
    // Dekan (F1) — F2 tyutori scope tashqarisi → drawer ochilmaydi
    expect(okData(await fetchTutorStudentVisits(D, ID.T2, {}))).toBeNull();
    const tutorView = okData(await fetchVisits(T, { view: "students" }, { view: "students" }));
    expect(tutorView.view).toBe("students");
    expect(tutorView.all).toBeNull();
  });

  it("tyutor kabineti: o'z talabalari va guruhi", async () => {
    const me = okData(await fetchMySummary(T))!;
    expect(me.students).toEqual({ value: 2, reason: null });
    expect(me.groups.map((g) => g.name)).toEqual(["FZ-101"]);
    const st = okData(await fetchMyStudents(T, ID.T1, { sort: "gpa_asc", group: "bad" }));
    expect(st.summary.total).toBe(2);
    expect(okData(await fetchMySummary(A))).toBeNull();
  });

  it("biriktirish yo'q → qamrov 'no_tutor_links' (0% emas)", async () => {
    await db.execute(sql`delete from tutor_students`);
    const v = okData(await fetchVisits(A, {}));
    expect(v.summary.coverage).toEqual({ value: null, reason: "no_tutor_links" });
    expect(v.summary.redTutors).toBeNull();
    const o = okData(await fetchOverview(A, {}))!;
    expect(o.visits.reason).toBe("no_tutor_links");
    expect(o.load.reason).toBe("no_tutor_links");
    const me = okData(await fetchMySummary(T))!;
    expect(me.students.reason).toBe("no_tutor_links");
  });
});

describe("D-62d: F2 kodida mock/fixture/demo yo'q", () => {
  const roots = ["src/components/dashboard", "src/components/monitoring", "src/components/tutors", "src/components/visits", "src/app/(app)/dashboard", "src/app/(app)/monitoring", "src/app/(app)/me", "src/app/(app)/visits", "src/app/(app)/tutors", "src/app/(app)/students"];
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(p) ? [p] : [];
    });
  it("synthetic / __fixtures__ / DATA_SOURCE / demo belgisi yo'q", () => {
    const bad = roots.flatMap(files).filter((p) => /__fixtures__|synthetic|DATA_SOURCE|Demo ma&apos;lumot|Demo ma'lumot|\bdemo=\{/.test(readFileSync(p, "utf8")));
    expect(bad).toEqual([]);
  });
});
