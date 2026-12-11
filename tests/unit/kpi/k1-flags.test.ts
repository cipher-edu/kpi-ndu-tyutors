/**
 * K1 · modifikator flaglari (NORMATIVE-SPEC §5, 501 §10–§12), e'tiroz (nizom §14 → override), reyting snapshot va
 * matritsa katagi ("manba yo'q"). Xotiradagi PGlite + haqiqiy migratsiya; sintetik ma'lumot.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../api/_db")).createTestDb());

import { db } from "@/db/client";
import * as s from "@/db/schema";
import { decideFlag, listFlags, proposeFlag } from "@/server/kpi/flags";
import { cellView, matrixCriteria } from "@/server/kpi/matrix";
import { listResults, recalcTutors } from "@/server/kpi/results";
import { ratingHistory, snapshotRating } from "@/server/kpi/snapshots";
import { fileDispute, reviewQueue, saveDraft, transitionSubmission } from "@/server/kpi/submissions";
import { actors, ID, seed } from "../api/_seed";

const U_COMM = "d0000000-0000-4000-8000-0000000000c1";
const U_CHAIR = "d0000000-0000-4000-8000-0000000000c2";
const commission = { userId: U_COMM, tutorId: null, grants: [{ role: "commission" as const, scopeKind: "global" as const, facultyId: null }], user: { name: "Komissiya" } };
const chair = { userId: U_CHAIR, tutorId: null, grants: [{ role: "commission_chair" as const, scopeKind: "global" as const, facultyId: null }], user: { name: "Rais" } };

let periodId = "";
let critManual = "";

async function aOf(tutorId: string): Promise<number | null> {
  const r = await listResults(actors.leadership, { periodId });
  if (r.state !== "ok") throw new Error(r.state);
  return [...r.rows, ...r.notEvaluated].find((x) => x.tutorId === tutorId)?.A ?? null;
}

beforeAll(async () => {
  await seed();
  await db.insert(s.users).values([
    { id: U_COMM, login: "comm", name: "Komissiya", status: "active" },
    { id: U_CHAIR, login: "chair", name: "Rais", status: "active" },
  ]);
  await db.insert(s.featureFlags).values([{ key: "kpi.tutor_upload", enabled: true }]).onConflictDoNothing();
  const [m] = await db.insert(s.kpiModels).values({ code: "t501f", part: "A", name: { uz: "Test A" }, isActive: true }).returning();
  const [v] = await db.insert(s.kpiModelVersions).values({ modelId: m.id, versionNo: 1, status: "published", loadNorm: { min: 1, max: 1 } }).returning();
  const [b1, b2] = await db
    .insert(s.kpiBlocks)
    .values([
      { versionId: v.id, code: "I", name: { uz: "Blok I" }, maxScore: 60, evaluatorRole: "commission", sortOrder: 1 },
      { versionId: v.id, code: "II", name: { uz: "Blok II" }, maxScore: 40, evaluatorRole: "commission", sortOrder: 2 },
    ])
    .returning();
  const [c1] = await db
    .insert(s.kpiCriteria)
    .values([
      { blockId: b1.id, code: "I.a", name: { uz: "Qo'lda" }, maxScore: 60, kind: "manual_scale", config: { step: 0.5 }, sortOrder: 1 },
      { blockId: b2.id, code: "II.a", name: { uz: "Manbasiz" }, maxScore: 40, kind: "auto_metric", config: { metric: "dormitory.order_pct", transform: "linear_to_threshold", threshold: 100, unit: "pct" }, evidenceRequired: false, sortOrder: 1 },
    ])
    .returning();
  critManual = c1.id;
  await db.insert(s.kpiModifierDefs).values([
    { versionId: v.id, code: "over_norm", kind: "mul", value: 1.1, condition: { type: "student_count_above", value: 1 }, orderNo: 1 },
    { versionId: v.id, code: "student_winner", kind: "add", value: 15, condition: { type: "flag_count_at_least", flag: "studentWinners", value: 1, perUnit: false, maxTimes: 1 }, orderNo: 2 },
    { versionId: v.id, code: "cap", kind: "cap", value: 0, condition: { type: "always" }, orderNo: 3 },
    { versionId: v.id, code: "false_data", kind: "mul", value: 0.9, condition: { type: "flag", flag: "falseData" }, orderNo: 4 },
  ]);
  await db.insert(s.kpiScales).values([
    { versionId: v.id, code: "excellent", name: { uz: "A'lo" }, minScore: 86, bonusCapPct: 100, sortOrder: 1 },
    { versionId: v.id, code: "good", name: { uz: "Yaxshi" }, minScore: 71, bonusCapPct: 50, sortOrder: 2 },
    { versionId: v.id, code: "satisfactory", name: { uz: "Qoniqarli" }, minScore: 56, bonusCapPct: 25, sortOrder: 3 },
    { versionId: v.id, code: "unsatisfactory", name: { uz: "Qoniqarsiz" }, minScore: 0, bonusCapPct: 0, sortOrder: 4 },
  ]);
  const [p] = await db.insert(s.kpiPeriods).values({ name: "2026 IV chorak", kind: "quarter", startsOn: "2026-10-01", endsOn: "2026-12-31", aVersionId: v.id, status: "open" }).returning();
  periodId = p.id;

  // T1: I.a = 50 (komissiya tasdig'i)
  const d = await saveDraft(actors.tutor, { periodId, criterionId: critManual, note: "Bayonnoma", urls: ["https://example.org/a"] });
  const sub = await transitionSubmission(actors.tutor, d.id, { action: "submit", version: d.version, confirm: true });
  const t = await transitionSubmission(commission, d.id, { action: "take", version: sub.submission.version });
  await transitionSubmission(commission, d.id, { action: "approve", version: t.submission.version, score: 50 });
});

describe("K1 · modifikator flaglari", () => {
  it("over_norm komissiya tasdig'isiz qo'llanmaydi; manbasiz metrika — 'manba yo'q'", async () => {
    expect(await aOf(ID.T1)).toBe(50);
    const r = await listResults(actors.leadership, { periodId });
    if (r.state !== "ok") throw new Error(r.state);
    const crit = await matrixCriteria(r.period.aVersionId, r.period.bVersionId);
    const c = crit.find((x) => x.code === "II.a")!;
    expect(c.noSource).toBe(true);
    expect(cellView(r.rows.find((x) => x.tutorId === ID.T1)!, c).state).toBe("no_source");
  });

  it("taklif → o'zi tasdiqlay olmaydi → rais qaror № bilan tasdiqlaydi → ×1.10", async () => {
    const f = await proposeFlag(commission, { flag: "over_norm", periodId, tutorId: ID.T1, note: "2 talaba > 1" });
    await expect(decideFlag(commission, f.id, { action: "confirm", version: 1, decisionRef: "12-son, 2026-12-01" })).rejects.toThrow();
    await expect(decideFlag(chair, f.id, { action: "confirm", version: 1, decisionRef: "" })).rejects.toThrow();
    const ok = await decideFlag(chair, f.id, { action: "confirm", version: 1, decisionRef: "12-son, 2026-12-01" });
    expect(ok).toEqual({ status: "confirmed", recalc: true });
    expect(await aOf(ID.T1)).toBe(55);
  });

  it("student_winner: davrdan tashqari sana / ishtirok rad; g'olib +15", async () => {
    const base = { flag: "student_winner" as const, periodId, tutorId: ID.T1, studentId: ID.S1, level: "republic" as const, event: "Fan olimpiadasi", evidenceUrl: "https://example.org/diplom" };
    await expect(proposeFlag(commission, { ...base, place: "1", wonOn: "2026-09-15" })).rejects.toThrow();
    await expect(proposeFlag(commission, { ...base, place: "ishtirokchi", wonOn: "2026-11-15" })).rejects.toThrow();
    await expect(proposeFlag(commission, { ...base, studentId: ID.S3, place: "1", wonOn: "2026-11-15" })).rejects.toThrow();
    const f = await proposeFlag(commission, { ...base, place: "1", wonOn: "2026-11-15" });
    await decideFlag(chair, f.id, { action: "confirm", version: 1, decisionRef: "13-son" });
    expect(await aOf(ID.T1)).toBe(70);
  });

  it("false_data: dalil havolasisiz taklif yo'q; tasdiq → ×0.90 (cap'dan keyin); davrda bir marta; bekor → qaytadi", async () => {
    await expect(proposeFlag(commission, { flag: "false_data", periodId, tutorId: ID.T1, note: "Bayonnoma soxta ekani aniqlandi, 3-band", evidenceUrl: "" })).rejects.toThrow();
    const f = await proposeFlag(commission, { flag: "false_data", periodId, tutorId: ID.T1, note: "Bayonnoma soxta ekani aniqlandi, 3-band", evidenceUrl: "https://example.org/akt" });
    await expect(proposeFlag(commission, { flag: "false_data", periodId, tutorId: ID.T1, note: "Ikkinchi holat bo'yicha takroriy taklif", evidenceUrl: "https://example.org/akt2" })).rejects.toThrow();
    await decideFlag(chair, f.id, { action: "confirm", version: 1, decisionRef: "14-son" });
    expect(await aOf(ID.T1)).toBe(63);
    await expect(decideFlag(chair, f.id, { action: "revoke", version: 2, reason: "qisqa" })).rejects.toThrow();
    await decideFlag(chair, f.id, { action: "revoke", version: 2, reason: "Apellyatsiyada asos topilmadi" });
    expect(await aOf(ID.T1)).toBe(70);
    const l = await listFlags(chair, { periodId });
    if (l.state !== "ok") throw new Error(l.state);
    expect(l.counts).toEqual({ proposed: 0, confirmed: 2, revoked: 1 });
    expect(l.flags.every((x) => x.tutorName === "Aliyev Tyutor")).toBe(true);
  });

  it("tyutor flaglar sahifasini ko'rmaydi", async () => {
    expect((await listFlags(actors.tutor, { periodId })).state).toBe("forbidden");
  });
});

describe("K1 · e'tiroz (nizom §14)", () => {
  it("izohsiz override yo'q; qanoatlantirish → mezon bali almashadi, ikkinchi e'tiroz — konflikt", async () => {
    await expect(fileDispute(actors.tutor, { periodId, criterionId: critManual, note: "qisqa", confirm: true })).rejects.toThrow();
    const d = await fileDispute(actors.tutor, { periodId, criterionId: critManual, note: "Bayonnomadagi 3 ta tadbir hisobga olinmagan, ilova qilindi", urls: ["https://example.org/ilova"], confirm: true });
    expect(d.type).toBe("dispute");
    expect(d.status).toBe("submitted");
    await expect(fileDispute(actors.tutor, { periodId, criterionId: critManual, note: "Takroriy e'tiroz matni yetarli uzunlikda", confirm: true })).rejects.toThrow();
    const q = await reviewQueue(commission, { periodId });
    if (q.state !== "ok") throw new Error(q.state);
    const it0 = q.items.find((x) => x.id === d.id)!;
    expect(it0.type).toBe("dispute");
    const t = await transitionSubmission(commission, d.id, { action: "take", version: it0.version });
    await expect(transitionSubmission(commission, d.id, { action: "return", version: t.submission.version, comment: "x" })).rejects.toThrow();
    await expect(transitionSubmission(commission, d.id, { action: "approve", version: t.submission.version, score: 58 })).rejects.toThrow(/Izoh/);
    const a = await transitionSubmission(commission, d.id, { action: "approve", version: t.submission.version, score: 58, comment: "Ilova tasdiqlandi" });
    expect(a.recalc).toBe(true);
    await recalcTutors(periodId, [ID.T1]);
    // 58 → ×1.10 = 63.80 → +15 = 78.80
    expect(await aOf(ID.T1)).toBe(78.8);
  });
});

describe("K1 · reyting snapshot", () => {
  it("qotiriladi (nom bilan), qayta olinsa seq+1, tarixda ko'rinadi", async () => {
    const s1 = await snapshotRating(periodId, U_CHAIR, "close");
    const s2 = await snapshotRating(periodId, U_CHAIR, "close");
    expect(s1?.seq).toBe(1);
    expect(s2?.seq).toBe(2);
    const h = await ratingHistory(actors.leadership, { snapshotId: s1!.id });
    if (h.state !== "ok") throw new Error(h.state);
    expect(h.snapshots).toHaveLength(2);
    expect(h.selected?.rows.find((r) => r.tutorId === ID.T1)?.fullName).toBe("Aliyev Tyutor");
    const dean = await ratingHistory(actors.dean, { snapshotId: s1!.id });
    if (dean.state !== "ok") throw new Error(dean.state);
    expect(dean.selected?.rows.every((r) => r.facultyId === ID.F1)).toBe(true);
  });
});
