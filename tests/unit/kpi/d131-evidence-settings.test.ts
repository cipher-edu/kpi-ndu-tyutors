/**
 * D-131 — KPI dalil qoidalari sozlamasi: tartib (perCriterion → config → umumiy → 10, quantity_capped minimumi, 1…50),
 * chegaralar (yozuvga 1–5 fayl, 0.5–2 MB), xatoga chidamli o'qish, Zod saqlash + ruxsat + audit, kamaytirilganda mavjud yozuv/fayllar
 * saqlanib faqat yangisi bloklanishi. Xotiradagi PGlite + haqiqiy migratsiyalar; sintetik ma'lumot.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../api/_db")).createTestDb());
process.env.UPLOAD_DIR = mkdtempSync(path.join(tmpdir(), "d131-up-"));

import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import {
  checkFile,
  DEFAULT_MAX_ENTRIES,
  entriesOverLimitText,
  fileLimitsOf,
  fileTooLargeMessage,
  maxEntriesFor,
  maxEntriesSource,
  minEntriesFor,
  parseEvidenceSettings,
} from "@/server/kpi/evidence-rules";
import { getEvidenceFileLimits, getEvidenceSettings, getEvidenceSettingsView, maxEntriesForCriterion, saveEvidenceSettings } from "@/server/kpi/evidence-settings";
import { createEntry } from "@/server/kpi/entries";
import { uploadEvidenceFile } from "@/server/kpi/files";
import { getSubmission, saveDraft } from "@/server/kpi/submissions";
import { actors, seed } from "../api/_seed";

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const pdf = (name = "hujjat.pdf", size?: number) => {
  const b = size ? Buffer.concat([PDF, Buffer.alloc(size - PDF.length, 0x20)]) : PDF;
  return new File([new Uint8Array(b)], name, { type: "application/pdf" });
};
const MB = 1024 * 1024;

describe("D-131 · tartib va chegaralar (sof)", () => {
  it("perCriterion → config → umumiy → 10", () => {
    expect(maxEntriesFor("manual_scale", {})).toBe(DEFAULT_MAX_ENTRIES);
    expect(maxEntriesFor("manual_scale", {}, 7)).toBe(7);
    expect(maxEntriesFor("manual_scale", { maxEntries: 3 }, 7)).toBe(3);
    expect(maxEntriesFor("manual_scale", { maxEntries: 3 }, 7, 12)).toBe(12);
    expect(maxEntriesFor("manual_scale", {}, null, 2)).toBe(2);
    expect(maxEntriesSource({ maxEntries: 3 }, 7, 12)).toBe("criterion");
    expect(maxEntriesSource({ maxEntries: 3 }, 7, null)).toBe("model");
    expect(maxEntriesSource({}, 7, null)).toBe("general");
    expect(maxEntriesSource({}, null, null)).toBe("default");
  });

  it("quantity_capped minimumi va mutlaq 50", () => {
    expect(minEntriesFor("quantity_capped", { cap: 10, perUnit: 0.5 })).toBe(20);
    expect(minEntriesFor("manual_scale", { cap: 10, perUnit: 1 })).toBeNull();
    expect(maxEntriesFor("quantity_capped", { cap: 6, perUnit: 1 }, null, 2)).toBe(6); // mezon sozlamasi ham minimumdan past bo'lmaydi
    expect(maxEntriesFor("quantity_capped", { cap: 100, perUnit: 1 }, null, 3)).toBe(50);
    expect(maxEntriesFor("manual_scale", {}, null, 999)).toBe(50);
  });

  it("o'qish xatoga chidamli: chegaradan tashqari → standart, 2 MB dan oshmaydi", () => {
    expect(parseEvidenceSettings(null)).toEqual({ maxEntries: null, filesPerEntry: 5, maxFileMb: 2, perCriterion: {} });
    expect(parseEvidenceSettings({ maxEntries: 0, filesPerEntry: 9, maxFileMb: 5, perCriterion: { a: 3, b: 0, c: "x", d: 51 } })).toEqual({
      maxEntries: null,
      filesPerEntry: 5,
      maxFileMb: 2,
      perCriterion: { a: 3 },
    });
    expect(parseEvidenceSettings({ maxEntries: 50, filesPerEntry: 1, maxFileMb: 0.5 })).toMatchObject({ maxEntries: 50, filesPerEntry: 1, maxFileMb: 0.5 });
    expect(fileLimitsOf({ filesPerEntry: 3, maxFileMb: 1.5 })).toEqual({ filesPerEntry: 3, maxBytes: Math.round(1.5 * MB), maxMb: 1.5 });
    expect(checkFile({ name: "a.pdf", size: Math.round(1.5 * MB) + 1 }, Math.round(1.5 * MB))).toMatchObject({ ok: false, code: "too_large" });
    expect(fileTooLargeMessage(1.5)).toBe("Fayl 1,5 MB dan katta");
    expect(entriesOverLimitText(1, 2)).toBeNull();
    expect(entriesOverLimitText(2, 2)).toMatch(/chegarasi: 2/);
    expect(entriesOverLimitText(3, 2)).toMatch(/saqlanadi/);
  });
});

describe("D-131 · saqlash va qo'llash (servis)", () => {
  let periodId = "";
  let critManual = "";

  beforeAll(async () => {
    await seed();
    await db.insert(s.featureFlags).values([{ key: "kpi.tutor_upload", enabled: true }]).onConflictDoNothing();
    const [m] = await db.insert(s.kpiModels).values({ code: "t131", part: "A", name: { uz: "Test A" }, isActive: true }).returning();
    const [v] = await db.insert(s.kpiModelVersions).values({ modelId: m.id, versionNo: 1, status: "published", loadNorm: { min: 1, max: 100 }, publishedAt: new Date() }).returning();
    const [b] = await db.insert(s.kpiBlocks).values({ versionId: v.id, code: "I", name: { uz: "Blok I" }, maxScore: 100, evaluatorRole: "commission", sortOrder: 1 }).returning();
    const [, c2] = await db
      .insert(s.kpiCriteria)
      .values([
        { blockId: b.id, code: "I.q", name: { uz: "Tadbirlar soni" }, maxScore: 3, kind: "quantity_capped", config: { perUnit: 1, cap: 3 }, sortOrder: 1 },
        { blockId: b.id, code: "I.m", name: { uz: "Qo'lda" }, maxScore: 90, kind: "manual_scale", config: { step: 0.5, maxEntries: 4 }, sortOrder: 2 },
        { blockId: b.id, code: "I.a", name: { uz: "Avto" }, maxScore: 7, kind: "auto_metric", config: {}, evidenceRequired: false, sortOrder: 3 },
      ])
      .returning();
    critManual = c2.id;
    await db.insert(s.kpiScales).values([{ versionId: v.id, code: "unsatisfactory", name: { uz: "Qoniqarsiz" }, minScore: 0, bonusCapPct: 0, sortOrder: 1 }]);
    const [p] = await db.insert(s.kpiPeriods).values({ name: "2026 IV chorak", kind: "quarter", startsOn: "2026-10-01", endsOn: "2026-12-31", aVersionId: v.id, status: "open" }).returning();
    periodId = p.id;
  });

  it("ruxsat: tyutor/rahbariyat — yo'q; Zod chegaralari; noma'lum mezon — xato", async () => {
    const ok = { maxEntries: "", filesPerEntry: "5", maxFileMb: "2", perCriterion: {} };
    await expect(saveEvidenceSettings(actors.tutor, ok)).rejects.toThrow();
    await expect(saveEvidenceSettings(actors.leadership, ok)).rejects.toThrow();
    await expect(saveEvidenceSettings(actors.superadmin, { ...ok, maxEntries: "51" })).rejects.toThrow(/1–50/);
    await expect(saveEvidenceSettings(actors.superadmin, { ...ok, filesPerEntry: "6" })).rejects.toThrow(/1–5/);
    await expect(saveEvidenceSettings(actors.superadmin, { ...ok, filesPerEntry: "0" })).rejects.toThrow(/1–5/);
    await expect(saveEvidenceSettings(actors.superadmin, { ...ok, maxFileMb: "2.1" })).rejects.toThrow(/0.5–2 MB/);
    await expect(saveEvidenceSettings(actors.superadmin, { ...ok, maxFileMb: "0.4" })).rejects.toThrow(/0.5–2 MB/);
    await expect(saveEvidenceSettings(actors.superadmin, { ...ok, perCriterion: { "I.m": "1.5" } })).rejects.toThrow(/butun/);
    await expect(saveEvidenceSettings(actors.superadmin, { ...ok, perCriterion: { "X.9": "3" } })).rejects.toThrow(/Mezon topilmadi/);
  });

  it("jadval: faqat dalil talab qiluvchi mezonlar, amaldagi qiymat va manba", async () => {
    const v = await getEvidenceSettingsView(actors.admin);
    const rows = v.blocks.flatMap((b) => b.criteria);
    expect(rows.map((r) => r.code)).toEqual(["I.q", "I.m"]);
    expect(rows[0]).toMatchObject({ min: 3, effective: 10, source: "default" });
    expect(rows[1]).toMatchObject({ modelValue: 4, effective: 4, source: "model" });
  });

  it("saqlash → audit, tartib qo'llanadi; kamaytirilganda mavjud yozuv/fayllar saqlanadi, yangisi bloklanadi", async () => {
    const d = await saveDraft(actors.tutor, { periodId, criterionId: critManual });
    let sub = await createEntry(actors.tutor, d.id, { title: "Birinchi" });
    sub = await createEntry(actors.tutor, d.id, { title: "Ikkinchi" });
    for (let i = 1; i <= 3; i++) await uploadEvidenceFile(actors.tutor, d.id, pdf(`f${i}.pdf`), {}, null, sub.entries[0].id);

    const saved = await saveEvidenceSettings(actors.admin, { maxEntries: "8", filesPerEntry: "2", maxFileMb: "1,5".replace(",", "."), perCriterion: { "I.m": "1", "I.q": "" } });
    expect(saved).toEqual({ maxEntries: 8, filesPerEntry: 2, maxFileMb: 1.5, perCriterion: { "I.m": 1 } });
    expect(await getEvidenceSettings()).toEqual(saved);
    expect(await getEvidenceFileLimits()).toEqual({ filesPerEntry: 2, maxBytes: Math.round(1.5 * MB), maxMb: 1.5 });
    const [a] = await db.select().from(s.auditLog).where(and(eq(s.auditLog.action, "kpi.evidence.settings"), eq(s.auditLog.actorUserId, actors.admin.userId)));
    expect(a).toBeTruthy();

    expect(await maxEntriesForCriterion({ code: "I.m", kind: "manual_scale", config: { maxEntries: 4 } })).toBe(1);
    expect(await maxEntriesForCriterion({ code: "I.q", kind: "quantity_capped", config: { perUnit: 1, cap: 3 } })).toBe(8);

    // Mavjud 2 yozuv va 3 fayl saqlanadi; yangi yozuv/fayl — bloklanadi (xabar bilan).
    await expect(createEntry(actors.tutor, d.id, { title: "Uchinchi" })).rejects.toThrow(/1 ta yozuv/);
    await expect(uploadEvidenceFile(actors.tutor, d.id, pdf("f4.pdf"), {}, null, sub.entries[0].id)).rejects.toThrow(/2 ta fayl/);
    await expect(uploadEvidenceFile(actors.tutor, d.id, pdf("katta.pdf", Math.round(1.5 * MB) + 10), {}, null, sub.entries[1].id)).rejects.toThrow(/1,5 MB/);
    const after = await getSubmission(actors.tutor, d.id);
    expect(after.entries).toHaveLength(2);
    expect(after.entries[0].files).toHaveLength(3);

    // Bo'sh mezon qiymati → mezon sozlamasi o'chadi, model qiymati (4) qaytadi.
    await saveEvidenceSettings(actors.superadmin, { maxEntries: "", filesPerEntry: "5", maxFileMb: "2", perCriterion: { "I.m": "" } });
    expect(await maxEntriesForCriterion({ code: "I.m", kind: "manual_scale", config: { maxEntries: 4 } })).toBe(4);
    await createEntry(actors.tutor, d.id, { title: "Uchinchi" });
  });
});
