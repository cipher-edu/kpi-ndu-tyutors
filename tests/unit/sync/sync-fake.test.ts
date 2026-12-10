/**
 * B1 sync — mock'da yo'q endpointlar (classifier-list, student-list?tutor_pin) va chekka holatlar soxta `fetchImpl` bilan,
 * lekin baribir B2 `hemisFetch` + limitator + jurnal orqali.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_syncdb")).createSyncTestDb());

import { and, count, eq, isNull, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { hemisRequestLog } from "@/db/schema/auth";
import { syncConflicts, syncErrors, syncRuns } from "@/db/schema/hemis";
import { classifiers, departments, groups } from "@/db/schema/org";
import { employees, tutors } from "@/db/schema/people";
import { appSettings } from "@/db/schema/settings";
import { students, tutorGroups, tutorStudents } from "@/db/schema/students";
import { createHemisLimiter } from "@/server/hemis/limiter";
import { getJobDefinition } from "@/server/jobs/registry";
import { PermanentJobError } from "@/server/jobs";
import {
  createHemisDataSource,
  DEFAULT_SYNC_SCHEDULE,
  registerSyncJobs,
  runSync,
  syncScheduleSource,
  toScheduleEntries,
} from "@/server/sync";
import { departmentKind } from "@/server/sync/resources/departments";
import { tashkentDate } from "@/server/sync/util";
import { backendPage, jsonResponse } from "./_syncdb";

const PIN_A = "31234567890123"; // soxta
const PIN_B = "41234567890124"; // soxta
let n = 0;
const cnt = async (t: PgTable, where?: SQL) => (await db.select({ c: count() }).from(t).where(where))[0].c;

type Route = (u: URL) => unknown;
function fakeSource(routes: Record<string, Route>, calls: string[] = []) {
  const fetchImpl = (async (input: URL | RequestInfo) => {
    const u = new URL(String(input));
    calls.push(u.pathname + u.search);
    const name = u.pathname.split("/").pop()!;
    if (name === "version-info") return jsonResponse({ success: true, error: null, data: { version: "fake" } });
    const r = routes[name];
    if (!r) return jsonResponse({ success: false, error: "nf", data: null }, 404);
    return jsonResponse(r(u));
  }) as typeof fetch;
  return createHemisDataSource({
    baseUrl: "https://hemis.example.test/rest",
    token: "fake-token",
    deps: { fetchImpl, limiter: createHemisLimiter({ key: `fake-${++n}`, maxRps: 50, maxConcurrency: 1 }), sleep: async () => undefined },
  });
}
const manual = { trigger: "manual" as const };

const DEPTS = [
  { id: 1, name: "Universitet", structureType: { code: "11", name: "Universitet" }, parent: null },
  { id: 10, name: "Tarix fakulteti", structureType: { code: "11", name: "Fakultet" }, parent: 1 },
  { id: 11, name: "Tarix kafedrasi", structureType: { code: "12", name: "Kafedra" }, parent: 10 },
];
const GROUPS = [
  { id: 501, name: "T-11", department: { id: 10 } },
  { id: 502, name: "T-12", department: { id: 11 } }, // kafedra → fakultet topiladi
];
const EMPS = [
  { id: 7001, full_name: "Tyutor A Sintetik", department: { id: 10 }, staffPosition: { code: "40", name: "Tyutor" }, passport_pin: PIN_A },
  { id: 7002, full_name: "Tyutor B Sintetik", department: { id: 11 }, staffPosition: { code: "41", name: "Katta tyutor" }, passport_pin: PIN_B },
  { id: 7003, full_name: "Dotsent Sintetik", department: { id: 11 }, staffPosition: { code: "20", name: "Dotsent" } },
  // bir xodim — ikki lavozim (bir xil id): tyutor lavozimi ustun
  { id: 7004, full_name: "Ikki lavozim Sintetik", department: { id: 11 }, staffPosition: { code: "20", name: "Dotsent" } },
  { id: 7004, full_name: "Ikki lavozim Sintetik", department: { id: 11 }, staffPosition: { code: "40", name: "Tyutor" } },
];
const STUDENTS = Array.from({ length: 6 }, (_, i) => ({
  id: 9000 + i,
  full_name: `Talaba ${i} Sintetik`,
  group: { id: i < 3 ? 501 : 502 },
  department: { id: i < 3 ? 10 : 11 },
  accommodation: { code: "12", name: "Yotoqxona" },
  birth_date: Date.UTC(2005, 4, 1) / 1000,
  geo_location: "40.1033, 65.3792",
  passport_pin: `5000000000000${i}`,
  passport_number: "AA0000000",
  phone: "+998000000000",
}));
const BY_PIN: Record<string, number[]> = { [PIN_A]: [9000, 9001, 9002], [PIN_B]: [9003, 9004, 9005] };

const routes = (over: Partial<Record<string, Route>> = {}): Record<string, Route> => ({
  "department-list": () => backendPage(DEPTS),
  "group-list": () => backendPage(GROUPS),
  "employee-list": () => backendPage(EMPS),
  "student-list": (u) => {
    const pin = u.searchParams.get("tutor_pin");
    return backendPage(pin ? STUDENTS.filter((s) => (BY_PIN[pin] ?? []).includes(s.id)) : STUDENTS);
  },
  "classifier-list": () =>
    backendPage([
      { classifier: "h_accommodation", name: "Turar joy", options: [{ code: "11", name: "O'z uyida" }, { code: "12", name: "Yotoqxona" }] },
      { classifier: "h_gender", name: "Jins", options: [{ code: "11", name: "Erkak" }, { code: "12", name: "Ayol" }] },
      { classifier: "broken" }, // yaroqsiz → sync_errors
    ]),
  ...over,
} as Record<string, Route>);

beforeAll(() => {
  vi.stubEnv("PII_HASH_KEY", "test-only-fake-pii-hash-key-0123456789abcdef");
});
afterAll(() => vi.unstubAllEnvs());
beforeEach(async () => {
  await db.update(syncRuns).set({ status: "failed" }).where(eq(syncRuns.status, "running"));
});

describe("sync (fake HEMIS via hemisFetch)", () => {
  it("department kinds by structure type name/code", () => {
    expect(departmentKind({ structureType: { code: "11", name: "Universitet" }, parent: null })).toBe("university");
    expect(departmentKind({ structureType: { code: "11", name: "Fakultet" }, parent: 1 })).toBe("faculty");
    expect(departmentKind({ structureType: { code: "12", name: "Kafedra" }, parent: 10 })).toBe("chair");
    expect(departmentKind({ structureType: { code: "12", name: "" }, parent: 10 })).toBe("chair");
  });

  it("classifiers: options upserted, invalid item → sync_errors (no values), run partial", async () => {
    const r = await runSync("classifiers", { ...manual, source: fakeSource(routes()) });
    expect(r).toMatchObject({ status: "partial", errorsCount: 1, itemsUpserted: 4 });
    expect(await cnt(classifiers)).toBe(4);
    const [e] = await db.select().from(syncErrors).where(eq(syncErrors.runId, r.runId!));
    expect(e.code).toBe("VALIDATION");
    expect(JSON.stringify(e.payloadExcerpt)).toContain("options");
    await runSync("classifiers", { ...manual, source: fakeSource(routes()) });
    expect(await cnt(classifiers)).toBe(4);
  });

  it("reference + employees: chair → faculty, duplicate positions merged, PINFL only as HMAC", async () => {
    const src = fakeSource(routes());
    await runSync("departments", { ...manual, source: src });
    await runSync("groups", { ...manual, source: src });
    const e = await runSync("employees", { ...manual, source: src });
    expect(e.status).toBe("success");
    const fac = (await db.select().from(departments).where(eq(departments.hemisId, 10)))[0];
    const [g2] = await db.select().from(groups).where(eq(groups.hemisId, 502));
    expect(g2.facultyId).toBe(fac.id);
    const ts = await db.select({ h: employees.hemisId, f: tutors.facultyId }).from(tutors).innerJoin(employees, eq(employees.id, tutors.employeeId));
    expect(ts.map((t) => t.h).sort()).toEqual([7001, 7002, 7004]);
    expect(ts.every((t) => t.f === fac.id)).toBe(true);
    const [a] = await db.select().from(employees).where(eq(employees.hemisId, 7001));
    expect(a.pinflHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(await db.select().from(employees))).not.toContain(PIN_A);
  });

  it("students: PII-minimal (no passport/phone), birth year from birth_date; geo NOT taken from student-list (Tutor API T2)", async () => {
    await runSync("students", { ...manual, mode: "full", source: fakeSource(routes()) });
    const [s] = await db.select().from(students).where(eq(students.hemisId, 9000));
    // SOURCE-MAP §1(2): `student-list` geo/yashash holatini bermaydi — bu ustunlarni faqat Tutor API yozadi
    expect(s).toMatchObject({ birthYear: 2005, accommodationCode: "12", geoLat: null, geoLng: null, phoneEnc: null });
    expect(s.pinflHash).toMatch(/^[0-9a-f]{64}$/);
    const dump = JSON.stringify(await db.select().from(students));
    expect(dump).not.toContain("AA0000000");
    expect(dump).not.toContain("+998000000000");
    expect(dump).not.toContain("50000000000000");
  });

  it("tutor_links: student-list?tutor_pin → tutor_students + tutor_groups; PIN never stored/logged", async () => {
    const calls: string[] = [];
    const r = await runSync("tutor_links", { ...manual, source: fakeSource(routes(), calls) });
    expect(r).toMatchObject({ status: "success", itemsUpserted: 6 });
    expect(calls.some((c) => c.includes("tutor_pin="))).toBe(true);
    const links = await db.select().from(tutorStudents).where(isNull(tutorStudents.validTo));
    expect(links).toHaveLength(6);
    expect(links.every((l) => l.source === "hemis_tutor_pin")).toBe(true);
    const tg = await db.select().from(tutorGroups).where(isNull(tutorGroups.validTo));
    expect(tg).toHaveLength(2);
    // PINFL hech qayerda yo'q
    const logs = JSON.stringify(await db.select().from(hemisRequestLog));
    expect(logs).not.toContain(PIN_A);
    expect(logs).not.toContain(PIN_B);
    for (const t of [syncRuns, syncErrors, syncConflicts, tutorStudents, tutorGroups] as PgTable[]) {
      expect(JSON.stringify(await db.select().from(t))).not.toMatch(/31234567890123|41234567890124/);
    }
    // idempotent
    await runSync("tutor_links", { ...manual, source: fakeSource(routes()) });
    expect(await cnt(tutorStudents, isNull(tutorStudents.validTo))).toBe(6);
  });

  it("tutor_links: reassignment closes old link (history kept); manual link is kept → conflict", async () => {
    const [s0] = await db.select().from(students).where(eq(students.hemisId, 9000));
    const [s3] = await db.select().from(students).where(eq(students.hemisId, 9003));
    // 9003 — qo'lda boshqa tyutorga biriktirilgan (7004)
    const [t4] = await db.select({ id: tutors.id }).from(tutors).innerJoin(employees, eq(employees.id, tutors.employeeId)).where(eq(employees.hemisId, 7004));
    // kod `tashkentDate()` ishlatadi; DB `current_date` (UTC) 00:00–05:00 Toshkentda bir kun orqada → CHECK buziladi
    await db.update(tutorStudents).set({ validTo: tashkentDate() }).where(and(eq(tutorStudents.studentId, s3.id), isNull(tutorStudents.validTo)));
    await db.insert(tutorStudents).values({ tutorId: t4.id, studentId: s3.id, source: "manual", validFrom: "2026-09-01" });
    // 9000 endi B tyutorda
    const moved: Record<string, number[]> = { [PIN_A]: [9001, 9002], [PIN_B]: [9000, 9003, 9004, 9005] };
    const r = await runSync("tutor_links", {
      ...manual,
      source: fakeSource(routes({ "student-list": (u) => backendPage(STUDENTS.filter((s) => (moved[u.searchParams.get("tutor_pin")!] ?? []).includes(s.id))) })),
    });
    expect(r.status).toBe("success");
    const hist = await db.select().from(tutorStudents).where(eq(tutorStudents.studentId, s0.id));
    expect(hist.filter((h) => h.validTo === null)).toHaveLength(1);
    expect(hist.filter((h) => h.validTo !== null).length).toBeGreaterThanOrEqual(1);
    const [active3] = await db.select().from(tutorStudents).where(and(eq(tutorStudents.studentId, s3.id), isNull(tutorStudents.validTo)));
    expect(active3).toMatchObject({ source: "manual", tutorId: t4.id });
    expect(await cnt(syncConflicts, and(eq(syncConflicts.hemisId, 9003), eq(syncConflicts.kind, "multiple_match")))).toBe(1);
  });

  it("tutor_links without PINFL in employee-list → success, note no_tutor_pin, links untouched", async () => {
    const before = await cnt(tutorStudents, isNull(tutorStudents.validTo));
    const r = await runSync("tutor_links", {
      ...manual,
      source: fakeSource(routes({ "employee-list": () => backendPage(EMPS.map(({ ...e }) => ({ ...e, passport_pin: undefined }))) })),
    });
    expect(r.status).toBe("success");
    expect(r.note).toContain("no_tutor_pin");
    expect(await cnt(tutorStudents, isNull(tutorStudents.validTo))).toBe(before);
  });

  it("tutor_links without PINFL: active tutor_groups → students linked (source=group), closed when group removed", async () => {
    const [fac] = await db.select().from(departments).where(eq(departments.hemisId, 10));
    const [emp] = await db.insert(employees).values({ hemisId: -900, fullName: "Qo'lda Tyutor Sintetik", departmentId: fac.id }).returning();
    const [t] = await db.insert(tutors).values({ employeeId: emp.id, facultyId: fac.id }).returning();
    const [g] = await db.insert(groups).values({ hemisId: -901, name: "G-901", facultyId: fac.id }).returning();
    const st = await db
      .insert(students)
      .values([1, 2, 3].map((i) => ({ hemisId: -910 - i, fullName: `G Talaba ${i} Sintetik`, groupId: g.id, facultyId: fac.id })))
      .returning();
    const { educationYear } = await import("@/server/sync/util");
    const [tg] = await db.insert(tutorGroups).values({ tutorId: t.id, groupId: g.id, educationYear: educationYear(), source: "manual", validFrom: "2026-09-01" }).returning();
    const noPin = fakeSource(routes({ "employee-list": () => backendPage(EMPS.map((e) => ({ ...e, passport_pin: undefined }))) }));
    await runSync("tutor_links", { ...manual, source: noPin });
    const links = await db.select().from(tutorStudents).where(and(eq(tutorStudents.tutorId, t.id), isNull(tutorStudents.validTo)));
    expect(links.map((l) => l.studentId).sort()).toEqual(st.map((x) => x.id).sort());
    expect(links.every((l) => l.source === "group")).toBe(true);
    // guruh olib qo'yildi → biriktirishlar yopiladi (tarix qoladi)
    await db.update(tutorGroups).set({ validTo: "2026-12-01" }).where(eq(tutorGroups.id, tg.id));
    await runSync("tutor_links", { ...manual, source: noPin });
    expect(await cnt(tutorStudents, and(eq(tutorStudents.tutorId, t.id), isNull(tutorStudents.validTo)))).toBe(0);
    expect(await cnt(tutorStudents, eq(tutorStudents.tutorId, t.id))).toBe(3);
  });

  it("full run with item errors → partial, NO deactivation (guard)", async () => {
    const r = await runSync("students", {
      ...manual,
      mode: "full",
      source: fakeSource(routes({ "student-list": () => backendPage([STUDENTS[0], { id: 9001 }]) })), // 9001: full_name yo'q
    });
    expect(r).toMatchObject({ status: "partial", errorsCount: 1, itemsDeactivated: 0 });
    expect(await cnt(students, eq(students.hemisActive, false))).toBe(0);
  });

  it("batch DB error → per-item fallback, bad row → sync_errors, rest written", async () => {
    // 9100 va 9101 bir xil employee_id_number (UNIQUE) → ikkinchisi rad etiladi
    const dup = [
      { id: 7101, full_name: "Dup A Sintetik", employee_id_number: "X1", staffPosition: { code: "20", name: "Dotsent" } },
      { id: 7102, full_name: "Dup B Sintetik", employee_id_number: "X1", staffPosition: { code: "20", name: "Dotsent" } },
    ];
    const r = await runSync("employees", { ...manual, source: fakeSource(routes({ "employee-list": () => backendPage([...EMPS, ...dup]) })) });
    expect(r.status).toBe("partial");
    expect(r.errorsCount).toBe(1);
    const errs = await db.select().from(syncErrors).where(eq(syncErrors.runId, r.runId!));
    expect(errs[0].code).toBe("DB_23505");
    expect(await cnt(employees, eq(employees.employeeIdNumber, "X1"))).toBe(1);
  });
});

describe("rate limit across pages", () => {
  it("multi-page sync is sequential and paced by the shared limiter (2 rps default budget)", async () => {
    const times: number[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchImpl = (async (input: URL | RequestInfo) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      times.push(Date.now());
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      const u = new URL(String(input));
      if (u.pathname.endsWith("version-info")) return jsonResponse({ success: true, error: null, data: {} });
      const page = Number(u.searchParams.get("page"));
      expect(u.searchParams.get("limit")).toBe("200");
      return jsonResponse(backendPage([GROUPS[(page - 1) % 2]], page, 3));
    }) as typeof fetch;
    const src = createHemisDataSource({
      baseUrl: "https://hemis.example.test/rest",
      token: "fake-token",
      deps: { fetchImpl, limiter: createHemisLimiter({ key: `pace-${++n}`, maxRps: 2, maxConcurrency: 1 }), sleep: async () => undefined },
    });
    const r = await runSync("groups", { ...manual, source: src });
    expect(r).toMatchObject({ pagesDone: 3, itemsSeen: 3 });
    expect(times).toHaveLength(4); // version-info + 3 sahifa
    expect(maxInFlight).toBe(1);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(480);
  });
});

describe("jobs + schedule", () => {
  it("registerSyncJobs: sync:<resource> + sync:all, flag integration.hemis; 401 → PermanentJobError", async () => {
    registerSyncJobs();
    registerSyncJobs(); // takroriy — xavfsiz
    for (const k of ["sync:departments", "sync:groups", "sync:classifiers", "sync:employees", "sync:students", "sync:tutor_links", "sync:all"]) {
      expect(getJobDefinition(k)).toMatchObject({ owner: "B1", flag: "integration.hemis" });
    }
    const def = getJobDefinition("sync:groups")!;
    expect(() => def.parse!({ mode: "weird" })).toThrow();
    vi.stubEnv("HEMIS_API_BASE_URL", "https://hemis.example.test/rest");
    vi.stubEnv("HEMIS_API_TOKEN", "fake-token");
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => jsonResponse({ success: false, error: "Unauthorized", data: null }, 401)) as typeof fetch;
    try {
      const ctx = { job: { id: crypto.randomUUID() }, signal: new AbortController().signal } as never;
      await expect(def.handler(def.parse!({ trigger: "manual" }), ctx)).rejects.toBeInstanceOf(PermanentJobError);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("schedule: defaults (§10.2), app_settings override, invalid → defaults", async () => {
    const def = toScheduleEntries(DEFAULT_SYNC_SCHEDULE);
    expect(def.find((e) => e.kind === "sync:departments")).toMatchObject({ cron: "0 2 * * *", dedupeKey: "sync:departments" });
    expect(def.filter((e) => e.kind === "sync:students").map((e) => (e.payload as { mode: string }).mode).sort()).toEqual(["full", "incremental"]);
    expect(await syncScheduleSource(db)).toEqual(def);
    await db.insert(appSettings).values({ key: "sync.schedule", value: { entries: [{ resource: "students", cron: "*/30 8-18 * * *", mode: "incremental" }, { resource: "groups", cron: "bad cron x y", enabled: true }, { resource: "employees", cron: "0 2 * * *", enabled: false }] } });
    expect(await syncScheduleSource(db)).toEqual([{ kind: "sync:students", cron: "*/30 8-18 * * *", payload: { trigger: "cron", mode: "incremental" }, dedupeKey: "sync:students" }]);
    await db.update(appSettings).set({ value: { entries: "nope" } }).where(eq(appSettings.key, "sync.schedule"));
    expect(await syncScheduleSource(db)).toEqual(def);
  });
});
