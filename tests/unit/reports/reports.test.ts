/**
 * Hisobotlar (`/reports`, D-85/D-92): servis scope (admin / dekan / tyutor), PII yo'qligi, CSV (BOM, CRLF, formula-injection),
 * oqimli XLSX (ZIP tuzilmasi, CRC, XML), eksport auditi (fail-closed), flag va route. PGlite + haqiqiy migratsiya, sintetik seed.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../api/_db")).createTestDb());

import { inflateRawSync, crc32 } from "node:zlib";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { configureActorResolver, type HttpActor } from "@/server/http";
import { clearSettingsCache } from "@/server/settings";
import { exportReport, parseReportParams, previewReport, REPORTS, REPORT_TYPES, reportAllowed } from "@/server/reports";
import { PII_FORBIDDEN_KEYS } from "@/server/reports/catalog";
import { csvCell, csvLine } from "@/server/reports/csv";
import { colName, xlsxStream, xmlEscape } from "@/server/reports/xlsx";
import * as exportRoute from "@/app/api/v1/reports/[type]/export/route";
import * as previewRoute from "@/app/api/v1/reports/[type]/route";
import { actors, ID, seed } from "../api/_seed";

const ORIGIN = "http://127.0.0.1:3200";
const P = parseReportParams({}, new Date("2026-12-11T10:00:00Z"));
let current: HttpActor | null = null;

async function setFlag(enabled: boolean) {
  await db.insert(s.featureFlags).values({ key: "export.excel", enabled }).onConflictDoUpdate({ target: s.featureFlags.key, set: { enabled } });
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

/** Minimal ZIP o'quvchi (markaziy katalog orqali) — yozuvchini mustaqil tekshirish uchun. */
function unzip(buf: Buffer): Map<string, string> {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(eocd).toBeGreaterThan(0);
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString("utf8");
    expect(buf.readUInt32LE(off)).toBe(0x04034b50);
    const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    const data = inflateRawSync(buf.subarray(start, start + csize));
    expect(data.length).toBe(usize);
    expect(crc32(data) >>> 0).toBe(crc);
    out.set(name, data.toString("utf8"));
    p += 46 + nlen;
  }
  return out;
}

beforeAll(async () => {
  vi.stubEnv("APP_ORIGIN", ORIGIN);
  configureActorResolver(async () => current);
  await seed();
  await db.insert(s.classifiers).values([{ classifier: "h_course", code: "11", name: { uz: "1-kurs" } }]).onConflictDoNothing();
  await db.execute(sql`update students set level_code = '11', student_id_number = '=HYPERLINK("x")' where id = ${ID.S1}`);
  await setFlag(true);
});

afterAll(() => {
  configureActorResolver(null);
  vi.unstubAllEnvs();
});

describe("csv / xlsx yozuvchilari", () => {
  it("CSV: RFC 4180, formula-injection, sonlar o'zgarmaydi", () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell("+998")).toBe("'+998");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell(3.5)).toBe("3.5");
    expect(csvLine(["x", null, 1])).toBe("x,,1\r\n");
  });

  it("XLSX: ustun nomlari, XML escape", () => {
    expect([colName(0), colName(25), colName(26), colName(701)]).toEqual(["A", "Z", "AA", "ZZ"]);
    expect(xmlEscape('<a & "b">\u0001')).toBe("&lt;a &amp; &quot;b&quot;&gt;");
  });

  it("XLSX oqimi: haqiqiy ZIP (CRC, o'lcham), varaqlar, inlineStr, formula yo'q", async () => {
    async function* rows() {
      yield [["Ali", 1, 3.456], ["=1+1", null, 2]];
      yield [["Vali", 2, 4]];
    }
    const parts: Uint8Array[] = [];
    for await (const c of xlsxStream([
      { name: "Talabalar", columns: [{ header: "F.I.O.", kind: "text" }, { header: "№", kind: "int" }, { header: "GPA", kind: "num2" }], rows: rows() },
      { name: "Ma'lumot", columns: [{ header: "Maydon", kind: "text" }], rows: [[["x"]]] },
    ]))
      parts.push(c);
    const files = unzip(Buffer.concat(parts));
    expect([...files.keys()]).toEqual(expect.arrayContaining(["[Content_Types].xml", "xl/workbook.xml", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]));
    const sh = files.get("xl/worksheets/sheet1.xml")!;
    expect(sh).toContain('<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">F.I.O.</t>');
    expect(sh).toContain('<c r="C2" s="4"><v>3.456</v></c>');
    expect(sh).toContain('<row r="4">');
    expect(sh).not.toContain("<f>");
    expect(sh).toContain("=1+1</t>");
    expect(files.get("xl/workbook.xml")).toContain(`name="Ma'lumot"`);
  });
});

describe("hisobot servisi — scope, PII, holatlar", () => {
  it("katalog: PII ustunlari yo'q; tyutorga fakultet kesimi yopiq", () => {
    for (const t of REPORT_TYPES) for (const c of REPORTS[t].columns) expect(PII_FORBIDDEN_KEYS as readonly string[]).not.toContain(c.key);
    expect(reportAllowed(actors.tutor, "faculties")).toBe(false);
    expect(reportAllowed(actors.admin, "faculties")).toBe(true);
  });

  it("parametrlar: noto'g'ri uuid/sana → VALIDATION; standart davr — o'quv yili boshi", () => {
    expect(P.from).toBe("2026-09-01");
    expect(() => parseReportParams({ faculty: "x" })).toThrow();
    expect(() => parseReportParams({ from: "2026-12-10", to: "2026-12-01" })).toThrow();
  });

  it("admin: barcha talabalar; dekan: faqat o'z fakulteti; tyutor: faqat o'z talabalari (tutor filtri majburiy)", async () => {
    const a = await previewReport(actors.admin, "students", P);
    expect(a.availability).toBeNull();
    expect(a.total).toBe(4);
    expect(a.rows.map((r) => r.fullName).sort()).toEqual(["Talaba Bir", "Talaba Ikki", "Talaba To'rt", "Talaba Uch"]);
    const d = await previewReport(actors.dean, "students", P);
    expect(d.rows.every((r) => r.faculty === "Fizika fakulteti")).toBe(true);
    expect(d.total).toBe(3);
    const t = await previewReport(actors.tutor, "students", { ...P, tutorId: ID.T2 });
    expect(t.rows.map((r) => r.fullName).sort()).toEqual(["Talaba Bir", "Talaba Ikki"]);
    const tt = await previewReport(actors.tutor, "tutors", P);
    expect(tt.rows).toHaveLength(1);
    expect(tt.rows[0]).toMatchObject({ tutor: "Aliyev Tyutor", students: 2, groups: 1 });
    for (const r of a.rows) for (const k of PII_FORBIDDEN_KEYS) expect(r).not.toHaveProperty(k);
  });

  it("fakultet kesimi: nomlar (ID emas), scope bo'yicha", async () => {
    const f = await previewReport(actors.admin, "faculties", P);
    expect(f.rows.map((r) => r.faculty).sort()).toEqual(["Fizika fakulteti", "Tarix fakulteti"]);
    const fiz = f.rows.find((r) => r.faculty === "Fizika fakulteti")!;
    expect(fiz).toMatchObject({ students: 3, groups: 1, tutors: 1 });
    const d = await previewReport(actors.dean, "faculties", P);
    expect(d.rows.map((r) => r.faculty)).toEqual(["Fizika fakulteti"]);
  });

  it("manba sinxronlanmagan → aniq holat (soxta 0 emas)", async () => {
    for (const t of ["contract_debtors", "academic_debtors", "attendance_zones"] as const) {
      const r = await previewReport(actors.admin, t, P);
      expect(r.availability?.reason).toMatch(/^Sinxronlanmagan: /);
      expect(r.rows).toEqual([]);
    }
  });
});

describe("eksport — oqim, audit, flag, route", () => {
  it("CSV: BOM + sarlavha + qatorlar, formula-injection, audit `export.report` yoziladi", async () => {
    const r = await exportReport(actors.dean, "students", P, "csv", { requestId: "req-test-1" });
    expect(r.filename).toMatch(/^talabalar_reyestri_\d{4}-\d{2}-\d{2}\.csv$/);
    const txt = (await collect(r.body)).toString("utf8");
    expect(txt.startsWith("﻿№,F.I.O.,")).toBe(true);
    const lines = txt.split("\r\n").filter(Boolean);
    expect(lines).toHaveLength(1 + 3);
    expect(txt).toContain(`"'=HYPERLINK(""x"")"`);
    expect(txt).not.toContain("Talaba Uch");
    const [a] = await db.select().from(s.auditLog).where(sql`${s.auditLog.action} = 'export.report' and ${s.auditLog.requestId} = 'req-test-1'`);
    expect(a).toBeTruthy();
    expect(a.entityId).toBe("students");
    expect(a.after).toMatchObject({ type: "students", format: "csv", rows: 3, scope: "limited" });
  });

  it("XLSX: tyutorlar kesimi — 2 varaq, ma'lumot varag'ida davr", async () => {
    const r = await exportReport(actors.admin, "tutors", P, "xlsx");
    const files = unzip(await collect(r.body));
    expect(files.get("xl/worksheets/sheet1.xml")).toContain("Aliyev Tyutor");
    expect(files.get("xl/worksheets/sheet2.xml")).toContain("01.09.2026");
  });

  it("flag o'chiq → FORBIDDEN (feature_disabled)", async () => {
    await setFlag(false);
    await expect(exportReport(actors.admin, "students", P, "csv")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await setFlag(true);
  });

  it("route: 200 + Content-Disposition; noma'lum tur → 404; noto'g'ri format → 400", async () => {
    current = actors.admin as unknown as HttpActor;
    const ctx = (type: string) => ({ params: Promise.resolve({ type }) });
    const res = await exportRoute.GET(new Request(`${ORIGIN}/api/v1/reports/faculties/export?format=csv`), ctx("faculties"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/attachment; filename="fakultetlar_kesimi_/);
    expect(res.headers.get("content-type")).toMatch(/text\/csv/);
    expect((await res.text()).split("\r\n").filter(Boolean)).toHaveLength(3);
    expect((await exportRoute.GET(new Request(`${ORIGIN}/api/v1/reports/nope/export`), ctx("nope"))).status).toBe(404);
    expect((await exportRoute.GET(new Request(`${ORIGIN}/api/v1/reports/students/export?format=pdf`), ctx("students"))).status).toBe(400);
    const pv = await previewRoute.GET(new Request(`${ORIGIN}/api/v1/reports/students?faculty=${ID.F2}`), ctx("students"));
    expect(pv.status).toBe(200);
    expect((await pv.json()).data.total).toBe(1);
  });
});
