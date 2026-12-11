/**
 * D-123 — KPI bajarish normalari, ish beruvchi mezonlari (alohida 100 ball) va yakuniy natijadan keyingi e'tiroz.
 * Xotiradagi PGlite + haqiqiy migratsiyalar; sintetik ma'lumot (PII yo'q). Fayllar — vaqtinchalik papkada.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../api/_db")).createTestDb());
const notifyCalls: { userId: string; type: string; payload: Record<string, unknown> }[] = [];
vi.mock("@/server/notify", () => ({
  isNotifyType: (t: unknown) => t === "kpi.returned",
  notify: async (userId: string, type: string, payload: Record<string, unknown>) => {
    notifyCalls.push({ userId, type, payload });
    return { status: "ok", inApp: true, telegram: "flag_off" };
  },
}));
process.env.UPLOAD_DIR = mkdtempSync(path.join(tmpdir(), "d123-up-"));

import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { computeKpi, DEFAULT_KPI_POLICY, type KpiInput, type KpiModelVersionDef } from "@/server/kpi/engine";
import { applyPeriodNorms, effectiveModelHash, normPoints, parseNorm, suggestScore } from "@/server/kpi/norms-apply";
import { getNormsMatrix, saveNorms } from "@/server/kpi/norms";
import { appealQueue, appealWindow, decideAppeal, myAppeals, saveAppealDraft, submitAppeal, uploadAppealFile } from "@/server/kpi/appeals";
import { getMyKpi, reviewQueue } from "@/server/kpi/submissions";
import { getRating, listResults, recalcTutors } from "@/server/kpi/results";
import { addBBlock, addBCriterion, createBModel, publishVersion, setPeriodEmployer, transitionPeriod, validateVersion } from "@/server/kpi/manage";
import { loadModelDef } from "@/server/kpi/model";
import { actors, ID, seed } from "../api/_seed";

const admin = actors.admin;
const chair = { userId: "d0000000-0000-4000-8000-0000000000c1", tutorId: null, grants: [{ role: "commission_chair" as const, scopeKind: "global" as const, facultyId: null }], user: { name: "Rais" } };

/* ═════════════ Sof: dvigatel va norma ═════════════ */

const baseInput = (over: Partial<KpiInput> = {}): KpiInput => ({
  tutorId: "t",
  periodId: "p",
  studentCount: 130,
  metrics: { "m.pct": 60 },
  manual: {},
  evidence: { Q: { approved: true, quantity: 2 } },
  survey: {},
  flags: { falseData: false, seriousOffense: false, studentWinners: 0 },
  ...over,
});

const aModel: KpiModelVersionDef = {
  id: "a",
  modelCode: "tA",
  part: "A",
  versionNo: 1,
  status: "published",
  totalMax: 100,
  loadNorm: { min: 1, max: 1000 },
  modelHash: "h0",
  scales: [{ code: "low", name: { uz: "Past" }, minScore: 0, bonusCapPct: 0, sortOrder: 1 }],
  thresholds: [],
  modifiers: [],
  blocks: [
    {
      code: "I",
      name: { uz: "Blok" },
      max: 100,
      evaluatorRole: "commission",
      sortOrder: 1,
      criteria: [
        { code: "M", name: { uz: "Metrika" }, max: 40, kind: "auto_metric", config: { metric: "m.pct", transform: "linear_to_threshold", threshold: 100, unit: "pct" }, evidenceRequired: false, frequency: "quarter", visibleToTutor: true, sortOrder: 1 },
        { code: "Q", name: { uz: "Miqdor" }, max: 60, kind: "quantity_capped", config: { perUnit: 10, cap: 60, unit: { uz: "tadbir" } }, evidenceRequired: true, frequency: "quarter", visibleToTutor: true, sortOrder: 2 },
      ],
    },
  ],
};

describe("D-123 · normalar (sof)", () => {
  it("qoidalar: proporsional / pog'onali / ha-yo'q / birlik×ball; max oshmaydi", () => {
    expect(normPoints({ target: 4, unit: "count", rule: "proportional" }, 10, 2)).toBe(5);
    expect(normPoints({ target: 4, unit: "count", rule: "proportional" }, 10, 9)).toBe(10);
    expect(normPoints({ target: 3, unit: "count", rule: "boolean" }, 6, 2)).toBe(0);
    expect(normPoints({ target: 3, unit: "count", rule: "boolean" }, 6, 3)).toBe(6);
    const steps = { target: 5, unit: "count" as const, rule: "steps" as const, steps: [{ min: 1, points: 2 }, { min: 3, points: 4 }, { min: 5, points: 6 }] };
    expect([0, 1, 4, 7].map((v) => normPoints(steps, 6, v))).toEqual([0, 2, 4, 6]);
    expect(normPoints({ target: null, unit: "count", rule: "per_unit", perUnit: 3, cap: 5 }, 6, 4)).toBe(5);
  });

  it("parseNorm: max qulf (pog'ona/cap ≤ max), tur mosligi, so'rovnoma — qo'llanmaydi", () => {
    expect(parseNorm({ target: 2, unit: "count", rule: "steps", steps: [{ min: 1, points: 7 }] }, { code: "X", kind: "manual_scale", max: 5 })).toHaveProperty("error");
    expect(parseNorm({ target: null, unit: "count", rule: "per_unit", perUnit: 2, cap: 9 }, { code: "X", kind: "quantity_capped", max: 6 })).toHaveProperty("error");
    expect(parseNorm({ target: 2, unit: "count", rule: "per_unit", perUnit: 2 }, { code: "X", kind: "manual_scale", max: 6 })).toHaveProperty("error");
    expect(parseNorm({ target: 2, unit: "count", rule: "proportional" }, { code: "VII", kind: "survey", max: 5 })).toHaveProperty("error");
    expect(parseNorm({ target: 120, unit: "pct", rule: "proportional" }, { code: "X", kind: "auto_metric", max: 5 })).toHaveProperty("error");
    expect(parseNorm({ target: 3, unit: "count", unitLabel: "tadbir", rule: "proportional", suggest: true }, { code: "X", kind: "manual_scale", max: 5 })).toEqual({ norm: { target: 3, unit: "count", unitLabel: "tadbir", rule: "proportional", suggest: true } });
  });

  it("dvigatel: norma bor → norma, yo'q → model config; hash o'zgaradi; 'kerak · bajarildi'", () => {
    const plain = computeKpi(baseInput(), aModel, DEFAULT_KPI_POLICY);
    expect(plain.criteria.map((c) => c.points)).toEqual([2400, 2000]); // 40·60/100, 2×10
    const norms = new Map([
      ["M", { target: 50, unit: "pct" as const, rule: "proportional" as const }],
      ["Q", { target: 3, unit: "count" as const, unitLabel: "tadbir", rule: "boolean" as const }],
    ]);
    const m = { ...applyPeriodNorms(aModel, norms), modelHash: effectiveModelHash(aModel.modelHash, norms) };
    const r = computeKpi(baseInput(), m, DEFAULT_KPI_POLICY);
    expect(r.criteria.map((c) => c.points)).toEqual([4000, 0]); // 60% ≥ 50% → 40; 2 < 3 → 0
    expect(r.criteria[0].norm).toMatchObject({ target: 50, actual: 60 });
    expect(r.criteria[1].explanation).toContain("kerak 3 tadbir");
    expect(r.modelHash).not.toBe(plain.modelHash);
    expect(aModel.blocks[0].criteria[0].max).toBe(40); // nashr qilingan model o'zgarmaydi
  });

  it("manual_scale tavsiya bali qadamga yaxlitlanadi", () => {
    expect(suggestScore({ target: 4, unit: "count", rule: "proportional" }, 5, 0.5, 3)).toBe(3.5);
    expect(suggestScore({ target: 4, unit: "count", rule: "proportional" }, 5, 0.5, null)).toBeNull();
  });

  it("ish beruvchi (sum): B = Σ ball, bCriteria natijada; eski (weighted) o'zgarmaydi", () => {
    const b: KpiModelVersionDef = { ...aModel, id: "b", modelCode: "emp", part: "B", bScoring: "sum", scales: [] };
    const r = computeKpi(baseInput(), aModel, { ...DEFAULT_KPI_POLICY, weights: { wA: 0.7, wB: 0.3 } }, { bModel: b });
    expect(r.B).toBe(4400);
    expect(r.bCriteria?.map((c) => c.code)).toEqual(["M", "Q"]);
    expect(r.total).toBe(Math.round(4400 * 0.7 + 4400 * 0.3));
    const legacy = computeKpi(baseInput(), aModel, DEFAULT_KPI_POLICY, { bModel: { ...b, bScoring: "weighted" } });
    expect(legacy.B).toBe(Math.round((10000 * (2400 / 4000 + 2000 / 6000)) / 2)); // 100·Σ(s)/n (w=1)
  });

  it("e'tiroz oynasi: davr yopilgandan N kun", () => {
    const at = new Date("2026-12-01T10:00:00Z");
    expect(appealWindow({ status: "review", closedAt: null }, { fileDays: 5, decideDays: 5 }).state).toBe("not_final");
    expect(appealWindow({ status: "closed", closedAt: at }, { fileDays: 5, decideDays: 5 }, new Date("2026-12-04T10:00:00Z"))).toMatchObject({ state: "open", daysLeft: 2 });
    expect(appealWindow({ status: "closed", closedAt: at }, { fileDays: 5, decideDays: 5 }, new Date("2026-12-07T10:00:01Z")).state).toBe("expired");
  });
});

/* ═════════════ Servis oqimi (PGlite) ═════════════ */

let bVersion = "";
let periodId = "";
let closedOther = "";
const crit: Record<string, string> = {};

beforeAll(async () => {
  await seed();
  await db.insert(s.users).values({ id: chair.userId, login: "chair", name: "Rais", status: "active" });
  await db.insert(s.featureFlags).values([{ key: "kpi.tutor_upload", enabled: true }]).onConflictDoNothing();
  const [m] = await db.insert(s.kpiModels).values({ code: "t501", part: "A", name: { uz: "Test nizom" }, isActive: true }).returning();
  const [v] = await db.insert(s.kpiModelVersions).values({ modelId: m.id, versionNo: 1, status: "published", modelHash: "hA", loadNorm: { min: 1, max: 100 } }).returning();

  const [b1] = await db.insert(s.kpiBlocks).values({ versionId: v.id, code: "I", name: { uz: "Blok I" }, maxScore: 100, evaluatorRole: "commission", sortOrder: 1 }).returning();
  const rows = await db
    .insert(s.kpiCriteria)
    .values([
      { blockId: b1.id, code: "I.a", name: { uz: "Qo'lda" }, maxScore: 40, kind: "manual_scale", config: { step: 0.5 }, sortOrder: 1 },
      { blockId: b1.id, code: "I.b", name: { uz: "Tadbirlar" }, maxScore: 60, kind: "quantity_capped", config: { perUnit: 10, cap: 60, unit: { uz: "tadbir" } }, sortOrder: 2 },
    ])
    .returning();
  for (const r of rows) crit[r.code] = r.id;
  await db.insert(s.kpiScales).values([
    { versionId: v.id, code: "good", name: { uz: "Yaxshi" }, minScore: 50, bonusCapPct: 50, sortOrder: 1 },
    { versionId: v.id, code: "low", name: { uz: "Past" }, minScore: 0, bonusCapPct: 0, sortOrder: 2 },
  ]);
  const [y] = await db.insert(s.kpiPeriods).values({ name: "2026/2027 o'quv yili", kind: "year", startsOn: "2026-09-01", endsOn: "2027-08-31", aVersionId: v.id, status: "draft" }).returning();
  const [q1] = await db.insert(s.kpiPeriods).values({ name: "1-chorak", kind: "quarter", parentId: y.id, startsOn: "2026-09-01", endsOn: "2026-11-30", aVersionId: v.id, status: "closed", closedAt: new Date() }).returning();
  const [q2] = await db.insert(s.kpiPeriods).values({ name: "2-chorak", kind: "quarter", parentId: y.id, startsOn: "2026-12-01", endsOn: "2027-02-28", aVersionId: v.id, status: "open" }).returning();
  closedOther = q1.id;
  periodId = q2.id;
});

describe("D-123 · ish beruvchi modeli va davr", () => {
  it("model: bloklar, jami 100, nashr (buyruq №, sana, tasdiqlagan, PDF) → davrga biriktirish (og'irliksiz ham)", async () => {
    const r = await createBModel(admin, { code: "ish_beruvchi", name: "Ish beruvchi mezonlari" });
    bVersion = r.versionId;
    await addBBlock(admin, bVersion, { code: "2", name: "Intizom" });
    const blocks = await db.select().from(s.kpiBlocks).where(eq(s.kpiBlocks.versionId, bVersion));
    const blk2 = blocks.find((b) => b.code === "2")!;
    await addBCriterion(admin, bVersion, { code: "E1", name: "Hisobot o'z vaqtida", kind: "boolean", max: 30 });
    await addBCriterion(admin, bVersion, { code: "E2", name: "Tadbir", kind: "quantity_capped", max: 70, perUnit: 10, unit: "tadbir", blockId: blk2.id });
    const def = await loadModelDef(bVersion);
    expect(validateVersion(def!)).toEqual([]);
    expect(def!.blocks.map((b) => b.max)).toEqual([30, 70]);
    await publishVersion(admin, bVersion, {
      docNumber: "45-ich",
      docDate: "2026-11-20",
      approverPosition: "Rektor",
      approverName: "Test Testov",
      docFile: new File([new TextEncoder().encode("%PDF-1.4\n")], "buyruq.pdf"),
    });
    await setPeriodEmployer(admin, periodId, { bVersionId: bVersion });
    const [p] = await db.select().from(s.kpiPeriods).where(eq(s.kpiPeriods.id, periodId));
    expect(p.bVersionId).toBe(bVersion);
    expect(p.weightSetId).toBeNull();
    await expect(setPeriodEmployer(admin, closedOther, { bVersionId: bVersion })).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });
});

describe("D-123 · normalar servisi", () => {
  it("saqlash: A va B normalari, yopilgan chorak — rad, noto'g'ri qoida — rad, audit", async () => {
    const r = await saveNorms(admin, {
      part: "A",
      changes: [
        { periodId, code: "I.b", norm: { target: 3, unit: "count", unitLabel: "tadbir", rule: "proportional" } },
        { periodId, code: "I.a", norm: { target: 4, unit: "count", unitLabel: "tadbir", rule: "proportional", suggest: true } },
      ],
    });
    expect(r.changed).toBe(2);
    await expect(saveNorms(admin, { part: "A", changes: [{ periodId: closedOther, code: "I.b", norm: { target: 1, unit: "count", rule: "boolean" } }] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(saveNorms(admin, { part: "A", changes: [{ periodId, code: "I.b", norm: { target: 1, unit: "count", rule: "steps", steps: [{ min: 1, points: 99 }] } }] })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(saveNorms(actors.tutor, { part: "A", changes: [] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await saveNorms(admin, { part: "B", changes: [{ periodId, code: "E2", norm: { target: 2, unit: "count", rule: "boolean" } }] })).changed).toBe(1);
    const audits = await db.select().from(s.auditLog).where(eq(s.auditLog.action, "kpi.norms.update"));
    expect(audits.length).toBe(2);
    const mx = await getNormsMatrix(admin, { part: "A" }, "2026-12-11");
    expect(mx.quarters.map((q) => q.locked)).toEqual([true, false]);
    expect(mx.cells[periodId]["I.b"]).toMatchObject({ target: 3 });
    expect(mx.blocks[0].criteria.map((c) => c.max)).toEqual([40, 60]);
  });

  it("qayta hisob normalar bilan: A — norma bo'yicha, B — alohida 100 ball (part B qatorlari)", async () => {
    // T1: I.b — 2 tadbir tasdiqlangan; E2 — 2 tadbir; E1 — tasdiqlangan
    await db.insert(s.kpiSubmissions).values([
      { periodId, tutorId: ID.T1, criterionId: crit["I.b"], status: "approved", approvedQuantity: 2 },
      { periodId, tutorId: ID.T1, criterionId: crit["I.a"], status: "approved", approvedScore: 30 },
    ]);
    const bCrit = await db.select({ id: s.kpiCriteria.id, code: s.kpiCriteria.code }).from(s.kpiCriteria).innerJoin(s.kpiBlocks, eq(s.kpiBlocks.id, s.kpiCriteria.blockId)).where(eq(s.kpiBlocks.versionId, bVersion));
    for (const c of bCrit) crit[c.code] = c.id;
    await db.insert(s.kpiSubmissions).values([
      { periodId, tutorId: ID.T1, criterionId: crit.E1, status: "approved" },
      { periodId, tutorId: ID.T1, criterionId: crit.E2, status: "approved", approvedQuantity: 2 },
    ]);
    await recalcTutors(periodId);
    const [res] = await db.select().from(s.kpiResults).where(and(eq(s.kpiResults.periodId, periodId), eq(s.kpiResults.tutorId, ID.T1)));
    // A: I.a 30 + I.b 60·min(1, 2/3) = 40 → 70; B: E1 30 + E2 (2 ≥ 2 → 70) = 100
    expect(Number(res.scoreA)).toBe(70);
    expect(Number(res.scoreB)).toBe(100);
    expect(Number(res.total)).toBe(70); // og'irliklar yo'q → Umumiy = Nizom
    expect(res.input).not.toBeNull();
    const bScores = await db.select().from(s.kpiScores).where(and(eq(s.kpiScores.periodId, periodId), eq(s.kpiScores.tutorId, ID.T1), eq(s.kpiScores.part, "B")));
    expect(bScores.map((x) => x.criterionCode).sort()).toEqual(["E1", "E2"]);
    const my = await getMyKpi(actors.tutor, periodId);
    if (my.state !== "ok") throw new Error(my.state);
    expect(my.criteria.find((c) => c.code === "I.b")!.norm).toMatchObject({ target: 3 });
    expect(my.criteria.find((c) => c.code === "E2")!.norm).toMatchObject({ target: 2 });
    const rating = await getRating(actors.leadership, { periodId, scope: "B" });
    if (rating.state !== "ok") throw new Error(rating.state);
    expect(rating.hasB).toBe(true);
  });
});

describe("D-123 · e'tiroz (yakuniy natijadan keyin)", () => {
  it("ochiq davrda — rad; yopilgach N kun ichida: qoralama → fayl → yuborish; komissiya navbatida ko'rinmaydi", async () => {
    await expect(saveAppealDraft(actors.tutor, { periodId, criterionId: crit["I.b"], note: "Ikkinchi tadbir dalili hisobga olinmagan, bayonnoma ilova qilindi" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await db.update(s.kpiPeriods).set({ status: "review" }).where(eq(s.kpiPeriods.id, periodId));
    await transitionPeriod(chair as never, periodId, "close", { confirm: true });
    const [r] = await db.select().from(s.kpiResults).where(and(eq(s.kpiResults.periodId, periodId), eq(s.kpiResults.tutorId, ID.T1)));
    expect(r.status).toBe("final");
    await expect(saveAppealDraft(actors.tutor, { periodId, criterionId: crit["I.b"], note: "qisqa" })).rejects.toMatchObject({ code: "VALIDATION" });
    const d = await saveAppealDraft(actors.tutor, { periodId, criterionId: crit["I.b"], note: "Ikkinchi tadbir dalili hisobga olinmagan, bayonnoma ilova qilindi" });
    expect(d).toMatchObject({ type: "appeal", status: "draft" });
    // D-129: e'tiroz fayli — dalil qoidasi: ≤ 2 MB, ≤ 5 fayl, tavsif ixtiyoriy (bo'sh → asl fayl nomi), tur — magic bytes.
    const empty = await uploadAppealFile(actors.tutor, d.id, new File([new TextEncoder().encode("%PDF-1.4\n")], "b.pdf"), "");
    expect(empty.name).toBe("b.pdf");
    await expect(uploadAppealFile(actors.tutor, d.id, new File([new TextEncoder().encode("MZ-not-pdf")], "x.pdf"), "Noto'g'ri tur")).rejects.toMatchObject({ code: "UNSUPPORTED_MEDIA_TYPE" });
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], "big.pdf");
    await expect(uploadAppealFile(actors.tutor, d.id, big, "Katta fayl")).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
    for (let i = 0; i < 4; i++) await uploadAppealFile(actors.tutor, d.id, new File([new TextEncoder().encode(`%PDF-1.4\n${i}`)], `b${i}.pdf`), `Bayonnoma ${i + 1}`);
    await expect(uploadAppealFile(actors.tutor, d.id, new File([new TextEncoder().encode("%PDF-1.4\n5")], "b5.pdf"), "Oltinchi")).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(submitAppeal(actors.tutor, d.id, {})).rejects.toMatchObject({ code: "VALIDATION" });
    const sub = await submitAppeal(actors.tutor, d.id, { confirm: true });
    expect(sub.status).toBe("submitted");
    expect(sub.items.filter((i) => i.kind === "file")).toHaveLength(5);
    expect(sub.items.find((i) => i.fileName === "b.pdf")?.text).toBe("b.pdf");
    const q = await reviewQueue({ userId: chair.userId, tutorId: null, grants: chair.grants }, { periodId, tab: "done" });
    if (q.state === "ok") expect([...q.items].every((i) => i.id !== d.id)).toBe(true);
  });

  it("rais: qanoatlantirish → yakuniy natija qayta hisoblanadi, snapshot versiyalanadi, tyutorga bildirishnoma", async () => {
    const q = await appealQueue(chair);
    if (q.state !== "ok") throw new Error(q.state);
    expect(q.counts.open).toBe(1);
    const it0 = q.items[0];
    expect(it0).toMatchObject({ criterionCode: "I.b", scoreAtFiling: 40, part: "A" });
    expect(it0.sla?.state).toBe("normal");
    await expect(decideAppeal(admin, it0.id, { decision: "approve", score: 60, comment: "Dalil yetarli", version: it0.version })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(decideAppeal(chair, it0.id, { decision: "approve", score: 61, comment: "Bayonnoma tasdiqlandi", version: it0.version })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(decideAppeal(chair, it0.id, { decision: "approve", score: 60, comment: "qisqa", version: it0.version })).rejects.toMatchObject({ code: "VALIDATION" });
    const snapsBefore = await db.select().from(s.kpiRatingSnapshots).where(eq(s.kpiRatingSnapshots.periodId, periodId));
    const out = await decideAppeal(chair, it0.id, { decision: "approve", score: 60, comment: "Ikkinchi va uchinchi tadbir bayonnomasi tasdiqlandi", version: it0.version });
    expect(out.appeal.status).toBe("approved");
    expect(out.recalc?.changed).toBe(1);
    const [r] = await db.select().from(s.kpiResults).where(and(eq(s.kpiResults.periodId, periodId), eq(s.kpiResults.tutorId, ID.T1)));
    expect(r.status).toBe("final");
    expect(Number(r.scoreA)).toBe(90); // 30 + 60
    const snaps = await db.select().from(s.kpiRatingSnapshots).where(eq(s.kpiRatingSnapshots.periodId, periodId));
    expect(snaps.length).toBe(snapsBefore.length + 1);
    expect(snaps.find((x) => x.seq === out.snapshotSeq)?.reason).toBe("appeal");
    expect(notifyCalls.at(-1)).toMatchObject({ userId: ID.U_T1, type: "kpi.returned" });
    expect(String(notifyCalls.at(-1)!.payload.note)).toContain("qanoatlantirildi");
    const diffs = await db.select().from(s.kpiResultDiffs).where(eq(s.kpiResultDiffs.periodId, periodId));
    expect(diffs.some((x) => Number(x.newTotal) === 90)).toBe(true);
    const res = await listResults(actors.leadership, { periodId });
    if (res.state !== "ok") throw new Error(res.state);
    expect(res.rows.find((x) => x.tutorId === ID.T1)?.A).toBe(90);
  });

  it("rad etish (sabab), bitta mezonga bitta e'tiroz, muddat o'tsa — rad; arxiv va tyutor tarixi", async () => {
    const d = await saveAppealDraft(actors.tutor, { periodId, criterionId: crit.E2, note: "Uchinchi tadbir ham o'tkazilgan, dalil ilova qilinmoqda" });
    await submitAppeal(actors.tutor, d.id, { confirm: true });
    await expect(saveAppealDraft(actors.tutor, { periodId, criterionId: crit.E2, note: "Takroriy e'tiroz matni yigirma belgidan uzun" })).rejects.toMatchObject({ code: "CONFLICT" });
    const q = await appealQueue(chair);
    if (q.state !== "ok") throw new Error(q.state);
    const it0 = q.items.find((x) => x.id === d.id)!;
    expect(it0.part).toBe("B");
    await decideAppeal(chair, d.id, { decision: "reject", comment: "Uchinchi tadbir chorakdan tashqarida o'tkazilgan", version: it0.version });
    const arch = await appealQueue(chair, { tab: "archive" });
    if (arch.state !== "ok") throw new Error(arch.state);
    expect(arch.items.map((x) => x.statusLabel).sort()).toEqual(["Qanoatlantirildi", "Rad etildi"]);
    const mine = await myAppeals(actors.tutor);
    expect(mine.map((x) => x.status).sort()).toEqual(["approved", "rejected"]);
    expect(mine.find((x) => x.status === "rejected")?.reason).toContain("chorakdan tashqarida");
    // muddat o'tgan
    await db.update(s.kpiPeriods).set({ closedAt: sql`now() - interval '6 days'` }).where(eq(s.kpiPeriods.id, periodId));
    await expect(saveAppealDraft(actors.tutor, { periodId, criterionId: crit.E1, note: "Hisobot o'z vaqtida topshirilgan, tasdiq ilova" })).rejects.toThrow(/muddati tugagan/);
  });
});
