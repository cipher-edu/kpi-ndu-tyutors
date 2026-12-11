/**
 * D-129 — KPI dalil yozuvlari: sof qoidalar (2 MB, 5 fayl, sarlavha, chegaralar, quantity hisobi), yozuv CRUD va holat qoidalari
 * (draft/returned — tahrir; yuborilgan — yo'q; tasdiqlangan — o'chirish 409), fayl yuklash yozuvga, topshirish (har yozuvda ≥ 1 fayl),
 * komissiya yozuvlar bo'yicha "hisoblanadi" → tasdiqlangan miqdor, migratsiya 0018 (eski fayl elementlari → yozuvlar).
 * Xotiradagi PGlite + haqiqiy migratsiyalar; sintetik ma'lumot (PII yo'q). Fayllar — vaqtinchalik papkada.
 */
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../api/_db")).createTestDb());
process.env.UPLOAD_DIR = mkdtempSync(path.join(tmpdir(), "d129-up-"));

import { eq } from "drizzle-orm";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { migratePgliteClient } from "@/db/migrate";
import {
  checkEntryInput,
  checkFile,
  countedQuantity,
  DEFAULT_MAX_ENTRIES,
  entriesSubmitProblem,
  entryLockReason,
  EVIDENCE_MAX_BYTES,
  fileTitle,
  MAX_FILES_PER_ENTRY,
  maxEntriesFor,
} from "@/server/kpi/evidence-rules";
import { createEntry, deleteEntry, maxEntriesForCriterion, updateEntry } from "@/server/kpi/entries";
import { deleteEvidenceFile, uploadEvidenceFile } from "@/server/kpi/files";
import { getSubmission, reviewQueue, saveDraft, transitionSubmission } from "@/server/kpi/submissions";
import { listTrash, restoreTrashItem } from "@/server/trash/service";
import { actors, seed } from "../api/_seed";

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const pdf = (name = "hujjat.pdf", size?: number) => {
  const b = size ? Buffer.concat([PDF, Buffer.alloc(size - PDF.length, 0x20)]) : PDF;
  return new File([new Uint8Array(b)], name, { type: "application/pdf" });
};
const U_COMM = "d0000000-0000-4000-8000-000000000019";
const commission = { userId: U_COMM, tutorId: null, grants: [{ role: "commission" as const, scopeKind: "global" as const, facultyId: null }], user: { name: "Komissiya" } };

describe("D-129 · sof qoidalar", () => {
  it("fayl: ≤ 2 MB, bo'sh, tur; katta rasm — siqish taklifi, katta PDF — aniq xato", () => {
    expect(EVIDENCE_MAX_BYTES).toBe(2 * 1024 * 1024);
    expect(checkFile({ name: "a.pdf", size: EVIDENCE_MAX_BYTES })).toEqual({ ok: true });
    const big = checkFile({ name: "a.pdf", size: EVIDENCE_MAX_BYTES + 1 });
    expect(big.ok).toBe(false);
    if (!big.ok) {
      expect(big.code).toBe("too_large");
      expect(big.compressible).toBe(false);
      expect(big.message).toMatch(/2 MB/);
    }
    const img = checkFile({ name: "foto.JPG", size: 5_000_000, type: "image/jpeg" });
    expect(!img.ok && img.compressible).toBe(true);
    expect(checkFile({ name: "a.pdf", size: 0 })).toMatchObject({ ok: false, code: "empty" });
    expect(checkFile({ name: "a.exe", size: 10 })).toMatchObject({ ok: false, code: "type" });
    expect(MAX_FILES_PER_ENTRY).toBe(5);
  });

  it("sarlavha 3–150 (majburiy), izoh, sana davr ichida; fayl sarlavhasi standart — asl nom", () => {
    const r = { from: "2026-10-01", to: "2026-12-31" };
    expect(checkEntryInput({ title: "ab" }, r).ok).toBe(false);
    expect(checkEntryInput({ title: "  abc  " }, r)).toEqual({ ok: true, value: { title: "abc", note: null, eventDate: null } });
    expect(checkEntryInput({ title: "x".repeat(150) }, r).ok).toBe(true);
    expect(checkEntryInput({ title: "x".repeat(151) }, r).ok).toBe(false);
    const d = checkEntryInput({ title: "Tadbir", eventDate: "2026-09-30" }, r);
    expect(!d.ok && d.fields.eventDate).toMatch(/davrdan tashqarida/);
    expect(checkEntryInput({ title: "Tadbir", eventDate: "2026-11-05", note: "izoh" }, r)).toEqual({ ok: true, value: { title: "Tadbir", note: "izoh", eventDate: "2026-11-05" } });
    expect(fileTitle("", "bayonnoma.pdf")).toBe("bayonnoma.pdf");
    expect(fileTitle("  Bayonnoma   1 ", "x.pdf")).toBe("Bayonnoma 1");
  });

  it("yozuvlar chegarasi: standart 10, mezon config, sozlama; quantity_capped — kamida cap/perUnit; mutlaq 50", () => {
    expect(maxEntriesFor("manual_scale", {})).toBe(DEFAULT_MAX_ENTRIES);
    expect(maxEntriesFor("manual_scale", {}, 4)).toBe(4);
    expect(maxEntriesFor("manual_scale", { maxEntries: 3 }, 7)).toBe(3);
    expect(maxEntriesFor("quantity_capped", { cap: 10, perUnit: 0.5 })).toBe(20);
    expect(maxEntriesFor("quantity_capped", { cap: 3, perUnit: 1 }, 2)).toBe(3);
    expect(maxEntriesFor("quantity_capped", { cap: 100, perUnit: 1 })).toBe(50);
  });

  it("quantity hisobi va topshirish sharti", () => {
    expect(countedQuantity(["a", "b", "c"], ["a", "c", "a"])).toEqual({ ok: true, quantity: 2, ids: ["a", "c"] });
    expect(countedQuantity(["a"], ["z"]).ok).toBe(false);
    expect(entriesSubmitProblem([{ title: "A", fileCount: 1 }, { title: "B", fileCount: 0 }])).toMatch(/“B”/);
    expect(entriesSubmitProblem([{ title: "A", fileCount: 5 }])).toBeNull();
    expect(entryLockReason("approved")).toMatch(/o'chirib bo'lmaydi/);
    expect(entryLockReason("draft")).toBeNull();
  });
});

describe("D-129 · yozuvlar oqimi (servis)", () => {
  let periodId = "";
  let critQty = "";
  let critManual = "";

  beforeAll(async () => {
    await seed();
    await db.insert(s.users).values({ id: U_COMM, login: "comm129", name: "Komissiya", status: "active" });
    await db.insert(s.featureFlags).values([{ key: "kpi.tutor_upload", enabled: true }, { key: "kpi.allow_return", enabled: true }, { key: "kpi.dean_precheck", enabled: false }]).onConflictDoNothing();
    const [m] = await db.insert(s.kpiModels).values({ code: "t129", part: "A", name: { uz: "Test A" }, isActive: true }).returning();
    const [v] = await db.insert(s.kpiModelVersions).values({ modelId: m.id, versionNo: 1, status: "published", loadNorm: { min: 1, max: 100 } }).returning();
    const [b] = await db.insert(s.kpiBlocks).values({ versionId: v.id, code: "I", name: { uz: "Blok I" }, maxScore: 100, evaluatorRole: "commission", sortOrder: 1 }).returning();
    const [c1, c2] = await db
      .insert(s.kpiCriteria)
      .values([
        { blockId: b.id, code: "I.q", name: { uz: "Tadbirlar soni" }, maxScore: 3, kind: "quantity_capped", config: { perUnit: 1, cap: 3 }, sortOrder: 1 },
        { blockId: b.id, code: "I.m", name: { uz: "Qo'lda" }, maxScore: 97, kind: "manual_scale", config: { step: 0.5 }, sortOrder: 2 },
      ])
      .returning();
    critQty = c1.id;
    critManual = c2.id;
    await db.insert(s.kpiScales).values([{ versionId: v.id, code: "unsatisfactory", name: { uz: "Qoniqarsiz" }, minScore: 0, bonusCapPct: 0, sortOrder: 1 }]);
    const [p] = await db.insert(s.kpiPeriods).values({ name: "2026 IV chorak", kind: "quarter", startsOn: "2026-10-01", endsOn: "2026-12-31", aVersionId: v.id, status: "open" }).returning();
    periodId = p.id;
  });

  it("yozuv qo'shish → fayllar (≤ 5, ≤ 2 MB, yozuv majburiy) → tahrir; bo'sh yozuv bilan topshirib bo'lmaydi", async () => {
    const d = await saveDraft(actors.tutor, { periodId, criterionId: critQty });
    await expect(createEntry(actors.tutor, d.id, { title: "ab" })).rejects.toThrow(/noto'g'ri/);
    let sub = await createEntry(actors.tutor, d.id, { title: "Ota-onalar yig'ilishi", eventDate: "2026-11-05", note: "1-kurs" });
    sub = await createEntry(actors.tutor, d.id, { title: "Ma'naviyat soati" });
    expect(sub.entries.map((e) => e.title)).toEqual(["Ota-onalar yig'ilishi", "Ma'naviyat soati"]);
    const [e1, e2] = sub.entries;
    await expect(uploadEvidenceFile(actors.tutor, d.id, pdf(), {}, null, null)).rejects.toThrow(/Yozuv tanlanmagan/);
    await expect(uploadEvidenceFile(actors.tutor, d.id, pdf("katta.pdf", EVIDENCE_MAX_BYTES + 10), {}, null, e1.id)).rejects.toThrow(/2 MB/);
    for (let i = 1; i <= 5; i++) await uploadEvidenceFile(actors.tutor, d.id, pdf(`f${i}.pdf`), {}, i === 1 ? "Bayonnoma" : "", e1.id);
    await expect(uploadEvidenceFile(actors.tutor, d.id, pdf("f6.pdf"), {}, null, e1.id)).rejects.toThrow(/5 ta fayl/);
    sub = await getSubmission(actors.tutor, d.id);
    expect(sub.entries[0].files.map((f) => f.text)).toEqual(["Bayonnoma", "f2.pdf", "f3.pdf", "f4.pdf", "f5.pdf"]);
    sub = await updateEntry(actors.tutor, d.id, e2.id, { title: "Ma'naviyat soati (tahrir)", eventDate: "2026-12-01" });
    expect(sub.entries[1]).toMatchObject({ title: "Ma'naviyat soati (tahrir)", eventDate: "2026-12-01" });
    await expect(transitionSubmission(actors.tutor, d.id, { action: "submit", version: sub.version, confirm: true })).rejects.toThrow(/kamida bitta fayl/);
    await uploadEvidenceFile(actors.tutor, d.id, pdf("m.pdf"), {}, null, e2.id);
  });

  it("yozuvni o'chirish (qoralama) → savat (`kpi_entry`), fayllari yashirinadi; tiklash — fayllari bilan; chegara", async () => {
    const d = await saveDraft(actors.tutor, { periodId, criterionId: critQty });
    expect(await maxEntriesForCriterion({ kind: "quantity_capped", config: { perUnit: 1, cap: 3 } })).toBe(10);
    const sub = await createEntry(actors.tutor, d.id, { title: "Vaqtinchalik yozuv" });
    const tmp = sub.entries[2];
    const up = await uploadEvidenceFile(actors.tutor, d.id, pdf("t.pdf"), {}, null, tmp.id);
    await deleteEntry(actors.tutor, d.id, tmp.id, "xato yozuv");
    let after = await getSubmission(actors.tutor, d.id);
    expect(after.entries).toHaveLength(2);
    expect(after.items.some((i) => i.fileId === up.id)).toBe(false); // fayl yozuv bilan yashirin
    const [f] = await db.select().from(s.files).where(eq(s.files.id, up.id));
    expect(f.deletedAt).toBeNull(); // fayl o'zi savatga tushmaydi — yozuv bilan birga
    const tr = await listTrash(actors.tutor, { kind: "kpi_entry" });
    const row = tr.items.find((x) => x.id === tmp.id)!;
    expect(row).toMatchObject({ kindLabel: "KPI dalil yozuvi", title: "Vaqtinchalik yozuv", reason: "xato yozuv", canRestore: true });
    await restoreTrashItem(actors.tutor, "kpi_entry", tmp.id);
    after = await getSubmission(actors.tutor, d.id);
    expect(after.entries.find((e) => e.id === tmp.id)?.files.map((x) => x.fileId)).toEqual([up.id]);
    await deleteEntry(actors.tutor, d.id, tmp.id, "sinov");
    // sozlama: manual mezonda 1 ta yozuv
    await db.insert(s.appSettings).values({ key: "kpi.evidence", value: { maxEntries: 1 } });
    const m = await saveDraft(actors.tutor, { periodId, criterionId: critManual });
    await createEntry(actors.tutor, m.id, { title: "Birinchi" });
    await expect(createEntry(actors.tutor, m.id, { title: "Ikkinchi" })).rejects.toThrow(/1 ta yozuv/);
    await db.delete(s.appSettings).where(eq(s.appSettings.key, "kpi.evidence"));
  });

  it("topshirish → miqdor = yozuvlar soni; yuborilgan dalilda yozuv qo'shib/o'chirib bo'lmaydi", async () => {
    const [row] = await db.select().from(s.kpiSubmissions).where(eq(s.kpiSubmissions.criterionId, critQty));
    const r = await transitionSubmission(actors.tutor, row.id, { action: "submit", version: row.version, confirm: true });
    expect(r.submission.status).toBe("submitted");
    expect(r.submission.quantity).toBe(2);
    await expect(createEntry(actors.tutor, row.id, { title: "Kech qo'shilgan" })).rejects.toThrow(/qaytarib oling/);
    await expect(deleteEntry(actors.tutor, row.id, r.submission.entries[0].id)).rejects.toThrow();
  });

  it("komissiya: yozuvlar bo'yicha 'hisoblanadi' → tasdiqlangan miqdor; mos kelmasa xato; tasdiqlangandan keyin o'chirish 409", async () => {
    const q = await reviewQueue(commission, { periodId });
    if (q.state !== "ok") throw new Error(q.state);
    const it0 = q.items.find((i) => i.criterionCode === "I.q")!;
    expect(it0.entryCount).toBe(2);
    expect(it0.fileCount).toBe(6);
    const t = await transitionSubmission(commission, it0.id, { action: "take", version: it0.version });
    const [e1, e2] = t.submission.entries;
    await expect(transitionSubmission(commission, it0.id, { action: "approve", version: t.submission.version, countedEntryIds: [e1.id], approvedQuantity: 2 })).rejects.toThrow(/mos emas/);
    await expect(transitionSubmission(commission, it0.id, { action: "approve", version: t.submission.version, countedEntryIds: ["00000000-0000-4000-8000-000000000000"] })).rejects.toThrow(/tegishli emas/);
    const a = await transitionSubmission(commission, it0.id, { action: "approve", version: t.submission.version, countedEntryIds: [e1.id] });
    expect(a.submission.status).toBe("approved");
    expect(a.submission.approvedQuantity).toBe(1);
    expect(a.submission.entries.find((e) => e.id === e1.id)?.counted).toBe(true);
    expect(a.submission.entries.find((e) => e.id === e2.id)?.counted).toBe(false);
    // D-128/D-129: tasdiqlangan dalil yozuvi va fayli o'chirilmaydi
    await expect(deleteEntry(actors.tutor, it0.id, e1.id)).rejects.toThrow(/Tasdiqlangan\/rad etilgan/);
    // savatdagi (avvalroq o'chirilgan) yozuvni tasdiqlangan dalilga tiklab bo'lmaydi
    const [dead] = await db.select().from(s.kpiEvidenceEntries).where(eq(s.kpiEvidenceEntries.submissionId, it0.id)).then((r) => r.filter((x) => x.deletedAt));
    await expect(restoreTrashItem(actors.tutor, "kpi_entry", dead.id)).rejects.toThrow(/Tasdiqlangan\/rad etilgan/);
    await expect(deleteEvidenceFile(actors.tutor, it0.id, e1.files[0].fileId!)).rejects.toThrow(/Tasdiqlangan\/rad etilgan/);
    await expect(updateEntry(actors.tutor, it0.id, e1.id, { title: "O'zgartirish" })).rejects.toThrow(/Tasdiqlangan\/rad etilgan/);
    await expect(uploadEvidenceFile(actors.tutor, it0.id, pdf(), {}, null, e1.id)).rejects.toThrow(/Tasdiqlangan\/rad etilgan/);
  });
});

describe("D-129 · migratsiya 0018: eski fayl elementlari → yozuvlar (ma'lumot yo'qolmaydi)", () => {
  it("har fayl o'z yozuviga (sarlavha = text_value, bo'sh → fayl nomi), savatdagi — savatda; e'tiroz fayllari va havolalar tegilmaydi", async () => {
    const root = path.resolve(__dirname, "../../../drizzle");
    const tmp = mkdtempSync(path.join(tmpdir(), "d129-mig-"));
    cpSync(root, tmp, { recursive: true });
    const jf = path.join(tmp, "meta/_journal.json");
    const j = JSON.parse(readFileSync(jf, "utf8")) as { entries: { tag: string }[] };
    const idx = j.entries.findIndex((e) => e.tag === "0018_d129_evidence_entries");
    expect(idx).toBeGreaterThan(0);
    writeFileSync(jf, JSON.stringify({ ...j, entries: j.entries.slice(0, idx) }));
    const client = new PGlite({ extensions: { btree_gist } });
    await migratePgliteClient(client, tmp);
    await client.exec(`set session_replication_role = replica;
      insert into files (id, storage_key, original_name, mime, size_bytes, sha256, uploaded_by) values
        ('f1000000-0000-4000-8000-000000000001', 'kpi/a', 'bayonnoma.pdf', 'application/pdf', 10, 'x1', 'd0000000-0000-4000-8000-000000000003'),
        ('f1000000-0000-4000-8000-000000000002', 'kpi/b', 'rasm.jpg', 'image/jpeg', 10, 'x2', null),
        ('f1000000-0000-4000-8000-000000000003', 'kpi/c', 'eski.pdf', 'application/pdf', 10, 'x3', null),
        ('f1000000-0000-4000-8000-000000000004', 'kpi/d', 'etiroz.pdf', 'application/pdf', 10, 'x4', null);
      update files set deleted_at = now() where id = 'f1000000-0000-4000-8000-000000000003';
      insert into kpi_submissions (id, period_id, tutor_id, criterion_id, type, status) values
        ('a1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000c', 'evidence', 'approved'),
        ('a1000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'b1000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000c', 'appeal', 'draft');
      insert into kpi_evidence_items (submission_id, kind, file_id, text_value, event_date, created_at) values
        ('a1000000-0000-4000-8000-000000000001', 'file', 'f1000000-0000-4000-8000-000000000001', '12.11 yig''ilish   bayonnomasi', '2026-11-12', now() - interval '2 hours'),
        ('a1000000-0000-4000-8000-000000000001', 'file', 'f1000000-0000-4000-8000-000000000002', null, null, now() - interval '1 hour'),
        ('a1000000-0000-4000-8000-000000000001', 'file', 'f1000000-0000-4000-8000-000000000003', 'O''chirilgan', null, now()),
        ('a1000000-0000-4000-8000-000000000001', 'url', null, null, null, now()),
        ('a1000000-0000-4000-8000-000000000002', 'file', 'f1000000-0000-4000-8000-000000000004', 'E''tiroz fayli', null, now());
      set session_replication_role = origin;`);
    await migratePgliteClient(client, root);
    const ent = (await client.query<{ title: string; event_date: string | null; sort: number; deleted: boolean; created_by: string | null; files: number }>(
      `select e.title, e.event_date::text, e.sort, e.deleted_at is not null deleted, e.created_by::text, (select count(*)::int from kpi_evidence_items i where i.entry_id = e.id) files
       from kpi_evidence_entries e order by e.sort`,
    )).rows;
    expect(ent).toEqual([
      { title: "12.11 yig'ilish bayonnomasi", event_date: "2026-11-12", sort: 1, deleted: false, created_by: "d0000000-0000-4000-8000-000000000003", files: 1 },
      { title: "rasm.jpg", event_date: null, sort: 2, deleted: false, created_by: null, files: 1 },
      { title: "O'chirilgan", event_date: null, sort: 3, deleted: true, created_by: null, files: 1 },
    ]);
    const rest = (await client.query<{ kind: string; entry: boolean; text_value: string | null }>(`select kind, entry_id is not null entry, text_value from kpi_evidence_items where entry_id is null order by kind`)).rows;
    expect(rest).toEqual([
      { kind: "file", entry: false, text_value: "E'tiroz fayli" },
      { kind: "url", entry: false, text_value: null },
    ]);
    const n = (await client.query<{ n: number }>(`select count(*)::int n from kpi_evidence_items`)).rows[0].n;
    expect(n).toBe(5);
    await client.close();
  });
});

