/**
 * D-122: vazirlik shaklidagi hisobotlar (choraklik, yillik 501, turar joy va tashriflar, tyutorsiz) va rahbariyat paneli agregatlari —
 * PGlite + haqiqiy migratsiya, sintetik seed. Scope (admin / rahbariyat / dekan / tyutor), XLSX sarlavha va imzo joylari,
 * rekvizitlar sozlamasi (audit, ruxsat), chop etish (flag, audit).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../api/_db")).createTestDb());

import { inflateRawSync } from "node:zlib";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { clearSettingsCache } from "@/server/settings";
import { exportReport, isOfficialReport, parseReportParams, previewReport, printableReport, REPORT_TYPES, reportAllowed } from "@/server/reports";
import { getOfficialSettings, normalizeOfficialSettings, OFFICIAL_DEFAULTS, saveOfficialSettings } from "@/server/reports/official-settings";
import { clearLeadershipCache, getLeadershipDashboard } from "@/server/leadership/service";
import { actors, ID, seed } from "../api/_seed";

const Q1 = "e0000000-0000-4000-8000-0000000000a1";
const Q2 = "e0000000-0000-4000-8000-0000000000a2";
const P = { ...parseReportParams({}, new Date("2026-12-11T10:00:00Z")), quarterId: Q2 };

async function setFlag(key: "export.excel" | "export.pdf", enabled: boolean) {
  await db.insert(s.featureFlags).values({ key, enabled }).onConflictDoUpdate({ target: s.featureFlags.key, set: { enabled } });
  clearSettingsCache();
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const parts: Buffer[] = [];
  const r = stream.getReader();
  for (;;) {
    const { value, done } = await r.read();
    if (done) break;
    parts.push(Buffer.from(value));
  }
  return Buffer.concat(parts);
}

/** Minimal ZIP o'quvchi — faqat birinchi varaq matni. */
function sheet1(buf: Buffer): string {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString("utf8");
    if (name === "xl/worksheets/sheet1.xml") {
      const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
      return inflateRawSync(buf.subarray(start, start + csize)).toString("utf8");
    }
    p += 46 + nlen;
  }
  throw new Error("sheet1 yo'q");
}

beforeAll(async () => {
  await seed();
  await db.insert(s.kpiPeriods).values([
    { id: Q1, name: "2026/2027 · 1-chorak", kind: "quarter", startsOn: "2026-09-01", endsOn: "2026-11-30", status: "open" },
    { id: Q2, name: "2026/2027 · 2-chorak", kind: "quarter", startsOn: "2026-12-01", endsOn: "2027-02-28", status: "open" },
  ]);
  // Tashrif normasi: "Noma'lum" (fallback) kategoriyasi — 2-chorakda talabaga 2 ta tashrif.
  const [unknown] = await db.select().from(s.visitNormCategories).where(eq(s.visitNormCategories.code, "unknown"));
  await db.insert(s.visitNorms).values({ categoryId: unknown!.id, periodId: Q2, requiredCount: 2, offlineRequired: true });
  await db.insert(s.visits).values([
    { tutorId: ID.T1, studentId: ID.S1, visitedAt: new Date("2026-12-05T08:00:00Z"), kind: "home", reviewStatus: "approved" },
    { tutorId: ID.T2, studentId: ID.S3, visitedAt: new Date("2026-12-06T08:00:00Z"), kind: "dorm", reviewStatus: "pending" },
    // 1-chorak tashrifi 2-chorak hisobotiga kirmaydi
    { tutorId: ID.T1, studentId: ID.S2, visitedAt: new Date("2026-10-06T08:00:00Z"), kind: "home", reviewStatus: "approved" },
  ]);
  await setFlag("export.excel", true);
  await setFlag("export.pdf", true);
});

afterAll(() => vi.unstubAllEnvs());

describe("katalog va parametrlar", () => {
  it("4 ta rasmiy hisobot; tyutorga yopiq, dekan/rahbariyatga ochiq", () => {
    const official = REPORT_TYPES.filter(isOfficialReport);
    expect(official).toEqual(["tutor_quarterly", "kpi_annual", "housing_visits", "unassigned"]);
    for (const t of official) {
      expect(reportAllowed(actors.tutor, t)).toBe(false);
      expect(reportAllowed(actors.dean, t)).toBe(true);
      expect(reportAllowed(actors.leadership, t)).toBe(true);
    }
  });
  it("chorak (uuid) va o'quv yili (uuid | ey:YYYY) — whitelist", () => {
    expect(parseReportParams({ quarter: Q2, year: "ey:2026" })).toMatchObject({ quarterId: Q2, yearKey: "ey:2026" });
    expect(() => parseReportParams({ quarter: "x" })).toThrow();
    expect(() => parseReportParams({ year: "2026; drop" })).toThrow();
  });
});

describe("rasmiy hisobotlar — agregatlar va scope", () => {
  it("tyutorsiz talabalar: D-117 ta'rifi, sabab nomi; dekan — o'z fakulteti", async () => {
    const a = await previewReport(actors.admin, "unassigned", P);
    expect(a.total).toBe(1);
    expect(a.rows[0]).toMatchObject({ fullName: "Talaba To'rt", faculty: "Fizika fakulteti", group: "FZ-101" });
    expect(String(a.rows[0]!.reason)).toMatch(/yoyilmagan/);
    const d = await previewReport(actors.dean, "unassigned", { ...P, facultyId: ID.F2 });
    expect(d.total).toBe(0);
  });

  it("turar joy va tashriflar: chorak ichidagi qabul qilingan / kutilayotgan, fakultet kesimi", async () => {
    const a = await previewReport(actors.admin, "housing_visits", P);
    expect(a.period?.quarter?.id).toBe(Q2);
    const fiz = a.rows.filter((r) => r.faculty === "Fizika fakulteti");
    const sum = (rows: typeof fiz, k: string) => rows.reduce((x, r) => x + Number(r[k] ?? 0), 0);
    expect(sum(fiz, "students")).toBe(3);
    expect(sum(fiz, "linked")).toBe(2);
    expect(sum(fiz, "visitedStudents")).toBe(1);
    expect(sum(fiz, "visits")).toBe(1);
    const tar = a.rows.filter((r) => r.faculty === "Tarix fakulteti");
    expect(sum(tar, "pending")).toBe(1);
    expect(sum(tar, "visits")).toBe(0);
    const d = await previewReport(actors.dean, "housing_visits", P);
    expect(new Set(d.rows.map((r) => r.faculty))).toEqual(new Set(["Fizika fakulteti"]));
  });

  it("choraklik tyutorlar hisoboti: norma bajarilishi, tashriflar; dekan — faqat o'z fakulteti tyutorlari", async () => {
    const a = await previewReport(actors.admin, "tutor_quarterly", P);
    expect(a.total).toBe(2);
    const t1 = a.rows.find((r) => r.tutor === "Aliyev Tyutor")!;
    expect(t1).toMatchObject({ students: 2, normDen: 4, normNum: 1, visitPct: 25, visitsApproved: 1, visitsPending: 0 });
    const t2 = a.rows.find((r) => r.tutor === "Valiyeva Tyutor")!;
    expect(t2).toMatchObject({ visitsApproved: 0, visitsPending: 1 });
    expect(a.notes.join(" ")).toContain("2026/2027 · 2-chorak");
    const d = await previewReport(actors.dean, "tutor_quarterly", P);
    expect(d.rows.map((r) => r.tutor)).toEqual(["Aliyev Tyutor"]);
  });

  it("yillik KPI (501): natija yo'q → ballar bo'sh, o'rin yo'q (soxta 0 emas)", async () => {
    const a = await previewReport(actors.admin, "kpi_annual", { ...P, quarterId: undefined, yearKey: "ey:2026" });
    expect(a.total).toBe(2);
    for (const r of a.rows) {
      expect(r.total).toBeNull();
      expect(r.rank).toBeNull();
      expect(r.q1).toBeNull();
    }
  });
});

describe("eksport, rekvizitlar, chop etish", () => {
  it("rekvizitlar: noto'g'ri qiymat → standart; dekan saqlay olmaydi; admin saqlaydi + audit", async () => {
    expect(normalizeOfficialSettings({ university: 1 })).toEqual(OFFICIAL_DEFAULTS);
    await expect(saveOfficialSettings(actors.dean, { university: "X universiteti", signers: [{ position: "Prorektor", name: "" }] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(saveOfficialSettings(actors.admin, { university: "X universiteti", signers: [] })).rejects.toMatchObject({ code: "VALIDATION" });
    await saveOfficialSettings(actors.admin, {
      university: "Sinov davlat universiteti",
      signers: [
        { position: "Tyutorlar bo'limi boshlig'i", name: "A. Valiyev" },
        { position: "Yoshlar ishlari bo'yicha prorektor", name: "" },
      ],
    });
    expect((await getOfficialSettings()).university).toBe("Sinov davlat universiteti");
    const [a] = await db.select().from(s.auditLog).where(eq(s.auditLog.action, "settings.reports_official.update"));
    expect(a).toBeTruthy();
  });

  it("XLSX: sarlavha (universitet, nom, davr, sana), jadval sarlavhasi 7-qatorda, imzo joylari pastda", async () => {
    const r = await exportReport(actors.dean, "tutor_quarterly", P, "xlsx", { requestId: "req-off-1" });
    const xml = sheet1(await collect(r.body));
    expect(xml).toContain('<c r="A1" t="inlineStr" s="5"><is><t xml:space="preserve">Sinov davlat universiteti</t>');
    expect(xml).toContain("Tyutorlar faoliyati choraklik hisoboti");
    expect(xml).toContain("Hisobot davri: 2026/2027 · 2-chorak (01.12.2026 — 28.02.2027)");
    expect(xml).toContain("Fakultet: Fizika fakulteti");
    expect(xml).toContain('<c r="A7" t="inlineStr" s="1">');
    expect(xml).toContain('ySplit="7"');
    expect(xml).toContain("Yoshlar ishlari bo'yicha prorektor");
    expect(xml).toContain("A. Valiyev");
    expect(xml).not.toContain("Valiyeva Tyutor");
  });

  it("chop etish: audit `print`; flag o'chiq → FORBIDDEN; rasmiy bo'lmagan tur → VALIDATION", async () => {
    const pr = await printableReport(actors.leadership, "unassigned", P, { requestId: "req-print-1" });
    expect(pr.university).toBe("Sinov davlat universiteti");
    expect(pr.signers).toHaveLength(2);
    expect(pr.preview.total).toBe(1);
    const [a] = await db.select().from(s.auditLog).where(sql`${s.auditLog.requestId} = 'req-print-1'`);
    expect(a?.after).toMatchObject({ type: "unassigned", format: "print" });
    await expect(printableReport(actors.admin, "students", P)).rejects.toMatchObject({ code: "VALIDATION" });
    await setFlag("export.pdf", false);
    await expect(printableReport(actors.admin, "unassigned", P)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await setFlag("export.pdf", true);
  });
});

describe("rahbariyat paneli agregatlari", () => {
  it("rahbariyat: universitet; fakultet reytingi, tyutorsiz, tashrif bajarilishi", async () => {
    clearLeadershipCache();
    const d = await getLeadershipDashboard(actors.leadership, { quarter: Q2 });
    expect(d.quarter?.id).toBe(Q2);
    expect(d.facultyRows.map((r) => r.name).sort()).toEqual(["Fizika fakulteti", "Tarix fakulteti"]);
    expect(d.totals).toMatchObject({ students: 4, tutors: 2, unassigned: 1 });
    const fiz = d.facultyRows.find((r) => r.name === "Fizika fakulteti")!;
    expect(fiz).toMatchObject({ students: 3, unassigned: 1, visitPct: 25 });
    expect(d.tutorRows.find((t) => t.name === "Aliyev Tyutor")?.metrics.visitPct).toBe(25);
    expect(d.dynamics.map((p) => p.id)).toEqual([Q1, Q2]);
    expect(d.topBottom.basis).toBe("index");
  });

  it("dekan: begona fakultet so'ralsa ham faqat o'zi; tyutor/admin — ruxsat yo'q", async () => {
    const d = await getLeadershipDashboard(actors.dean, { quarter: Q2, faculty: ID.F2 });
    expect(d.lockedFacultyId).toBe(ID.F1);
    expect(d.facultyRows.map((r) => r.name)).toEqual(["Fizika fakulteti"]);
    expect(d.tutorRows.map((t) => t.name)).toEqual(["Aliyev Tyutor"]);
    await expect(getLeadershipDashboard(actors.tutor, {})).rejects.toThrow();
    await expect(getLeadershipDashboard(actors.admin, {})).rejects.toThrow();
  });
});
