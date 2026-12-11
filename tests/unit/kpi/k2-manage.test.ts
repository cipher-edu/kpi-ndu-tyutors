/**
 * K2 · KPI boshqaruv servislari (xotiradagi PGlite + haqiqiy migratsiyalar; sintetik ma'lumot, PII yo'q).
 * Modellar (A shablon, B og'irlik jami), og'irliklar, davr holat mashinasi, so'rovnoma anonimligi, rag'bat, tanlov.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// D-123: buyruq fayli (PDF) saqlanadi — loyiha `.data/uploads` emas, vaqtinchalik papka.
process.env.UPLOAD_DIR = (await import("node:fs")).mkdtempSync((await import("node:path")).join((await import("node:os")).tmpdir(), "k2-up-"));
vi.mock("@/db/client", async () => (await import("../api/_db")).createTestDb());

import { db } from "@/db/client";
import * as s from "@/db/schema";
import { sql } from "drizzle-orm";
import { loadModelDef } from "@/server/kpi/model";
import {
  activateModel,
  addBCriterion,
  addCandidate,
  addMember,
  addNominationCriterion,
  advanceContest,
  approveIncentives,
  contestResults,
  createAModel,
  createBModel,
  createContest,
  createDraftVersion,
  createLinks,
  createPeriod,
  createSurvey,
  createWeightSet,
  fillByCategory,
  listModels,
  listPeriodsAdmin,
  loadIncentives,
  publishVersion,
  saveRule,
  saveScore,
  setPercent,
  setSurveyStatus,
  surveyAggregates,
  surveyResults,
  transitionPeriod,
  validateVersion,
} from "@/server/kpi/manage";
import { resolvePublicSurvey, submitPublicSurvey, weekBucket } from "@/server/kpi/manage/survey-public";
import { A_TEMPLATES } from "@/server/kpi/manage/templates";
import { validateModel } from "@/server/kpi/engine";
import { ID, actors, seed } from "../api/_seed";

const admin = actors.admin;
const sup = actors.superadmin;
const chair = { userId: "d0000000-0000-4000-8000-000000000009", tutorId: null, grants: [{ role: "commission_chair", scopeKind: "global", facultyId: null }] } as const;

beforeAll(async () => {
  vi.stubEnv("SURVEY_HMAC_KEY", "k2-test-survey-hmac-key-0123456789abcdef");
  await seed();
  await db.insert(s.users).values({ id: chair.userId, login: "chair", name: "Rais", status: "active" });
});
afterAll(() => vi.unstubAllEnvs());

describe("A-shablonlar (NORMATIVE §2–§5)", () => {
  it("501: 7 blok, 19 mezon, Σ = 100, toifalar 86/71/56/0, D-57 hammasi commission", () => {
    const t = A_TEMPLATES.otfiv501;
    expect(t.content.blocks).toHaveLength(7);
    expect(t.content.blocks.flatMap((b) => b.criteria)).toHaveLength(19);
    expect(t.content.blocks.reduce((s, b) => s + b.max, 0)).toBe(100);
    expect(t.content.scales.map((x) => [x.code, x.minScore, x.bonusCapPct])).toEqual([
      ["excellent", 86, 100],
      ["good", 71, 50],
      ["satisfactory", 56, 25],
      ["unsatisfactory", 0, 0],
    ]);
    expect(t.content.blocks.filter((b) => b.code !== "VII").every((b) => b.evaluatorRole === "commission")).toBe(true);
    expect(validateModel({ id: "x", modelCode: "otfiv501", part: "A", versionNo: 1, status: "draft", ...t.content })).toEqual([]);
  });
  it("656: 13 mezon, Σ = 100, matn tasdiqlanmagan belgisi", () => {
    const t = A_TEMPLATES.vm656;
    expect(t.content.blocks.flatMap((b) => b.criteria)).toHaveLength(13);
    expect(t.textVerified).toBe(false);
    expect(validateModel({ id: "x", modelCode: "vm656", part: "A", versionNo: 1, status: "draft", ...t.content })).toEqual([]);
  });
});

let aVersion = "";
let bVersion = "";
let weightSet = "";

describe("Modellar", () => {
  it("bo'sh holat → A yaratish (shablon), dublikat 409, ruxsatsiz 403", async () => {
    expect(await listModels()).toEqual([]);
    await expect(createAModel(actors.dean, "otfiv501")).rejects.toMatchObject({ code: "FORBIDDEN" });
    const r = await createAModel(admin, "otfiv501");
    aVersion = r.versionId;
    await expect(createAModel(admin, "otfiv501")).rejects.toMatchObject({ code: "CONFLICT" });
    const def = await loadModelDef(r.versionId);
    expect(def?.blocks.flatMap((b) => b.criteria)).toHaveLength(19);
    expect(def?.modifiers.map((m) => m.code)).toEqual(["over_norm", "student_winner", "cap", "false_data"]);
  });

  it("nashrsiz faol qilib bo'lmaydi; nashr — hujjat № majburiy, keyin o'zgarmas; qoralama dublikati 409", async () => {
    const [m] = await listModels();
    await expect(activateModel(admin, m.id)).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(publishVersion(admin, aVersion, { docNumber: "", docDate: "2026-12-01" })).rejects.toMatchObject({ code: "VALIDATION" });
    const { modelHash } = await publishVersion(admin, aVersion, { docNumber: "45-b", docDate: "2026-12-01" });
    expect(modelHash).toMatch(/^[0-9a-f]{64}$/);
    await activateModel(admin, m.id);
    const [after] = await listModels();
    expect(after.isActive).toBe(true);
    expect(after.latestPublished?.approvalDocNumber).toBe("45-b");
    await expect(addBCriterion(admin, aVersion, { code: "X", name: "X", kind: "boolean", max: 1, weightPct: 100 })).rejects.toMatchObject({ code: "CONFLICT" });
    const d = await createDraftVersion(admin, m.id);
    await expect(createDraftVersion(admin, m.id)).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await loadModelDef(d.versionId))?.blocks.flatMap((b) => b.criteria)).toHaveLength(19);
  });

  it("Ish beruvchi modeli (D-123): jami aniq 100 ball bo'lmaguncha va buyruq rekvizitlarisiz nashr yo'q", async () => {
    const r = await createBModel(admin, { code: "ichki_b", name: "Ichki B-blok" });
    bVersion = r.versionId;
    await addBCriterion(admin, bVersion, { code: "B1", name: "Ota-onalar bilan aloqa", kind: "manual_scale", max: 60 });
    await expect(addBCriterion(admin, bVersion, { code: "B1", name: "Dublikat", kind: "boolean", max: 5 })).rejects.toMatchObject({ code: "CONFLICT" });
    let def = await loadModelDef(bVersion);
    expect(def!.bScoring).toBe("sum");
    expect(validateVersion(def!).map((i) => i.code)).toContain("block_sum");
    await expect(publishVersion(admin, bVersion, { docNumber: "7", docDate: "2026-12-01" })).rejects.toMatchObject({ code: "VALIDATION" });
    await addBCriterion(admin, bVersion, { code: "B2", name: "Tashriflar soni", kind: "quantity_capped", max: 40, perUnit: 2, unit: "tashrif" });
    def = await loadModelDef(bVersion);
    expect(validateVersion(def!)).toEqual([]);
    expect(def!.blocks[0].max).toBe(100);
    // buyruq rekvizitlari majburiy: lavozim, F.I.O., PDF fayl
    await expect(publishVersion(admin, bVersion, { docNumber: "7", docDate: "2026-12-01" })).rejects.toMatchObject({ code: "VALIDATION" });
    const notPdf = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])], "x.png");
    await expect(publishVersion(admin, bVersion, { docNumber: "7", docDate: "2026-12-01", approverPosition: "Rektor", approverName: "Test Testov", docFile: notPdf })).rejects.toMatchObject({ code: "VALIDATION" });
    const pdf = new File([new TextEncoder().encode("%PDF-1.4\n%test\n")], "buyruq.pdf", { type: "application/pdf" });
    await publishVersion(admin, bVersion, { docNumber: "7", docDate: "2026-12-01", approverPosition: "Rektor", approverName: "Test Testov", docFile: pdf });
    const [v] = await db.select().from(s.kpiModelVersions).where(sql`${s.kpiModelVersions.id} = ${bVersion}`);
    expect(v).toMatchObject({ status: "published", approverPosition: "Rektor", approverName: "Test Testov" });
    expect(v.approvalDocFileId).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("Og'irliklar", () => {
  it("wA + wB = 1, hujjat № majburiy", async () => {
    await expect(createWeightSet(admin, { name: "x", wA: 0.7, docNumber: "", docDate: "2026-12-01" })).rejects.toMatchObject({ code: "VALIDATION" });
    weightSet = (await createWeightSet(admin, { name: "2026 o'quv yili", wA: 0.7, docNumber: "12-son", docDate: "2026-12-01" })).id;
    const [w] = await db.select().from(s.kpiWeightSets);
    expect([Number(w.wA), Number(w.wB)]).toEqual([0.7, 0.3]);
  });
});

let periodId = "";

describe("Davrlar", () => {
  it("yaratish: sanalar tekshiruvi, ish beruvchi + ixtiyoriy og'irliklar, kesishma 409", async () => {
    const base = { name: "2026-2027, 2-chorak", kind: "quarter", startsOn: "2026-10-01", endsOn: "2026-12-31", submitDeadline: "2027-01-05", aVersionId: aVersion };
    await expect(createPeriod(admin, { ...base, endsOn: "2026-09-01" })).rejects.toMatchObject({ code: "VALIDATION" });
    periodId = (await createPeriod(admin, { ...base, bVersionId: bVersion, weightSetId: weightSet })).id;
    await expect(createPeriod(admin, { ...base, name: "Kesishgan", startsOn: "2026-12-15", endsOn: "2027-03-31", submitDeadline: "2027-04-05" })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("holat mashinasi: ochishda qatnashuvchilar qotiriladi; yopish — faqat rais; qayta ochish — sabab ≥ 20", async () => {
    await transitionPeriod(admin, periodId, "open");
    const parts = await db.select().from(s.kpiParticipants);
    expect(parts.map((p) => [p.tutorId, p.studentCount]).sort()).toEqual([
      [ID.T1, 2],
      [ID.T2, 1],
    ]);
    await expect(transitionPeriod(admin, periodId, "open")).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    await transitionPeriod(admin, periodId, "to_review");
    await expect(transitionPeriod(admin, periodId, "close")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await transitionPeriod(chair, periodId, "close");
    await expect(transitionPeriod(sup, periodId, "reopen", { comment: "qisqa" })).rejects.toMatchObject({ code: "VALIDATION" });
    const [p] = await listPeriodsAdmin();
    expect(p).toMatchObject({ status: "closed", participants: 2, aLabel: expect.stringContaining("v1") });
  });
});

describe("So'rovnoma (anonim)", () => {
  let surveyId = "";
  let token = "";
  it("yaratish → standart 4 savol, ochish, guruh havolasi (max_uses = guruh hajmi)", async () => {
    surveyId = (await createSurvey(admin, { title: "Tyutor haqida fikr", periodId, minResponses: "2" })).id;
    await expect(createSurvey(actors.tutor, { title: "x" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await setSurveyStatus(admin, surveyId, "open");
    const links = await createLinks(admin, surveyId, [ID.G1]);
    expect(links).toHaveLength(1);
    expect(links[0].maxUses).toBe(3);
    token = links[0].token;
    const [row] = await db.select().from(s.surveyLinks);
    expect(row.tokenHash).not.toContain(token);
  });

  it("ovoz: ballot ⟂ javob, bir qurilma — bir ovoz, noto'g'ri token — 'faol emas'", async () => {
    expect(await resolvePublicSurvey("x".repeat(24))).toEqual({ ok: false, reason: "inactive" });
    const pub = await resolvePublicSurvey(token);
    expect(pub.ok && pub.questions).toHaveLength(4);
    expect(await submitPublicSurvey(token, "device-aaaaaaaaaaaaaaaa", { q1: 5, q2: 4, q3: "5", q4: 9 }, "10.0.0.1")).toEqual({ ok: true });
    expect(await submitPublicSurvey(token, "device-aaaaaaaaaaaaaaaa", { q1: 1 }, "10.0.0.1")).toEqual({ ok: false, reason: "already" });
    const resp = await db.execute(sql`select * from survey_responses`);
    const r0 = ((resp as unknown as { rows: Record<string, unknown>[] }).rows ?? [])[0];
    expect(Object.keys(r0).sort()).toEqual(["answers", "bucket_date", "group_id", "id", "survey_id", "tutor_id"]);
    expect(r0.answers).toEqual({ q1: 5, q2: 4, q3: 5 });
    // k-anonimlik: 1 javob < min 2 → o'rtacha yashirin
    expect((await surveyResults(surveyId))[0]).toMatchObject({ respondents: 1, mean: null, sufficient: false });
    await submitPublicSurvey(token, "device-bbbbbbbbbbbbbbbb", { q1: 3, q2: 3, q3: 3, q4: 3 }, "10.0.0.2");
    const res = (await surveyResults(surveyId))[0];
    expect(res).toMatchObject({ respondents: 2, eligible: 2, sufficient: true });
    expect(res.mean).toBeCloseTo((14 / 3 + 3) / 2, 2);
    expect((await surveyAggregates(periodId))[ID.T1]).toMatchObject({ respondents: 2, eligible: 2 });
    await submitPublicSurvey(token, "device-cccccccccccccccc", { q1: 4 }, "10.0.0.3");
    expect(await submitPublicSurvey(token, "device-dddddddddddddddd", { q1: 4 }, "10.0.0.3")).toEqual({ ok: false, reason: "inactive" });
  });

  it("weekBucket — dushanba", () => {
    expect(weekBucket("2026-12-11")).toBe("2026-12-07");
    expect(weekBucket("2026-12-07")).toBe("2026-12-07");
  });
});

describe("Rag'bat", () => {
  it("cap, taklif ≠ tasdiqlovchi, toifa bo'yicha to'ldirish", async () => {
    const res = (tutorId: string, total: number, cat: string, cap: number) => ({
      periodId,
      tutorId,
      scoreA: total,
      rawA: total,
      total,
      categoryCode: cat,
      bonusCapPct: cap,
      result: {},
      inputHash: "h",
      modelHash: "m",
      engineVersion: "t",
      status: "final" as const,
    });
    await db.insert(s.kpiResults).values([res(ID.T1, 80, "good", 50), res(ID.T2, 40, "unsatisfactory", 0)]);
    await expect(saveRule(admin, periodId, "good", 60)).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(saveRule(admin, periodId, "unsatisfactory", 0)).rejects.toMatchObject({ code: "VALIDATION" });
    await saveRule(admin, periodId, "good", 40);
    expect(await fillByCategory(admin, periodId)).toEqual({ created: 1, skipped: 1 });
    await expect(setPercent(admin, periodId, ID.T1, "55")).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(setPercent(admin, periodId, ID.T2, "5")).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(approveIncentives(admin, periodId, { tutorIds: "all", orderNo: "100", orderDate: "2026-12-10" })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await approveIncentives(chair as never, periodId, { tutorIds: "all", orderNo: "100", orderDate: "2026-12-10" })).toEqual({ approved: 1, skippedOwn: 0 });
    const v = await loadIncentives(periodId);
    expect(v?.rows.map((r) => [r.rank, r.incentive?.status ?? null])).toEqual([
      [1, "approved"],
      [2, null],
    ]);
    await expect(setPercent(admin, periodId, ID.T1, "10")).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });
});

describe("Tanlov", () => {
  it("varaqa → nomzod → hakam → yakuniy natija", async () => {
    const { id } = await createContest(admin, { year: 2026, title: "Eng yaxshi tyutor — 2026" });
    await expect(advanceContest(admin, id)).rejects.toMatchObject({ code: "VALIDATION" });
    const noms = await db.select().from(s.contestNominations);
    for (const nm of noms) await addNominationCriterion(admin, nm.id, { name: "Portfolio", max: 10 });
    await advanceContest(admin, id);
    const nom = noms.find((x) => x.code === "promoter")!;
    await addCandidate(actors.tutor, id, { nominationId: nom.id });
    await expect(addCandidate(actors.tutor, id, { nominationId: nom.id })).rejects.toMatchObject({ code: "CONFLICT" });
    await addCandidate(admin, id, { nominationId: nom.id, tutorId: ID.T2 });
    const cands = await db.select().from(s.contestCandidates);
    await db.update(s.contestCandidates).set({ status: "accepted" });
    await addMember(admin, id, ID.U_LEAD, "jury");
    await addMember(admin, id, ID.U_T1, "jury");
    await advanceContest(admin, id);
    const own = cands.find((c) => c.tutorId === ID.T1)!;
    const other = cands.find((c) => c.tutorId === ID.T2)!;
    await expect(saveScore(actors.tutor, own.id, { scores: { c1: 5 } })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(saveScore(actors.leadership, own.id, { scores: { c1: 11 }, finalize: true })).rejects.toMatchObject({ code: "VALIDATION" });
    await saveScore(actors.leadership, own.id, { scores: { c1: 8 }, finalize: true });
    await saveScore(actors.leadership, other.id, { scores: { c1: 6 }, finalize: true });
    expect((await contestResults(id)).pendingScores).toBe(1);
    await saveScore(actors.tutor, other.id, { scores: { c1: 9 }, finalize: true });
    await expect(saveScore(actors.tutor, other.id, { scores: { c1: 1 } })).rejects.toMatchObject({ code: "CONFLICT" });
    const r = await contestResults(id);
    expect(r.pendingScores).toBe(0);
    expect(r.rows.map((x) => [x.fullName, x.avg, x.rank]).sort()).toEqual([
      ["Aliyev Tyutor", 8, 1],
      ["Valiyeva Tyutor", 7.5, 2],
    ]);
    await advanceContest(admin, id);
  });
});
