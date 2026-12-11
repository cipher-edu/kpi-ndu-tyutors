/**
 * K1 — KPI dalil oqimi, navbat, natija va reyting (xotiradagi PGlite + haqiqiy migratsiya; sintetik ma'lumot, PII yo'q).
 * Tekshiriladi: "Sozlanmagan" holati, tyutor qoralama → topshirish (tasdiq majburiy, SLA), baholovchi olish → tasdiqlash (ball) →
 * qayta hisob (dvigatel), scope (boshqa tyutor dalili 404, tyutor navbatni ko'rmaydi), dekan precheck flagsiz — yo'q,
 * reyting deterministik tartibi va teng o'rinlar ("="), n < 10 → o'rtacha yo'q, SLA ish kunlari.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("../api/_db")).createTestDb());

import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { addWorkingDays, slaState } from "@/server/kpi/sla";
import { assignRanks, getRating, listResults, sortForRating } from "@/server/kpi/results";
import { getMyKpi, reviewQueue, saveDraft, transitionSubmission, getSubmission } from "@/server/kpi/submissions";
import { actors, ID, seed } from "../api/_seed";

const U_COMM = "d0000000-0000-4000-8000-000000000009";
const commission = { userId: U_COMM, tutorId: null, grants: [{ role: "commission" as const, scopeKind: "global" as const, facultyId: null }], user: { name: "Komissiya" } };
const tutor2 = { userId: "d0000000-0000-4000-8000-00000000000a", tutorId: ID.T2, grants: [{ role: "tutor" as const, scopeKind: "self" as const, facultyId: null }] };

let critManual = "";
let periodId = "";

beforeAll(async () => {
  await seed();
  await db.insert(s.users).values([
    { id: U_COMM, login: "comm", name: "Komissiya", status: "active" },
    { id: tutor2.userId, login: "tutor02", name: "Tyutor Ikki", status: "active" },
  ]);
  await db.insert(s.featureFlags).values([
    { key: "kpi.tutor_upload", enabled: true },
    { key: "kpi.allow_return", enabled: true },
    { key: "kpi.dean_precheck", enabled: false },
  ]).onConflictDoNothing();
});

describe("K1 · sozlanmagan holat", () => {
  it("davr yo'q → not_configured (soxta 0 emas)", async () => {
    const r = await getMyKpi(actors.tutor, null);
    expect(r.state).toBe("not_configured");
    const res = await listResults(actors.leadership, {});
    expect(res.state).toBe("not_configured");
  });

  it("superadmin navbatni ko'rmaydi (kpi.evidence.review yo'q) → forbidden", async () => {
    expect((await reviewQueue(actors.superadmin, {})).state).toBe("forbidden");
  });
});

describe("K1 · dalil → tasdiq → natija", () => {
  beforeAll(async () => {
    const [m] = await db.insert(s.kpiModels).values({ code: "t501", part: "A", name: { uz: "Test A" }, isActive: true }).returning();
    const [v] = await db.insert(s.kpiModelVersions).values({ modelId: m.id, versionNo: 1, status: "published", loadNorm: { min: 1, max: 100 } }).returning();
    const [b1, b2] = await db
      .insert(s.kpiBlocks)
      .values([
        { versionId: v.id, code: "I", name: { uz: "Blok I" }, maxScore: 50, evaluatorRole: "commission", sortOrder: 1 },
        { versionId: v.id, code: "V", name: { uz: "Blok V" }, maxScore: 50, evaluatorRole: "commission", sortOrder: 2 },
      ])
      .returning();
    const [c1] = await db
      .insert(s.kpiCriteria)
      .values([
        { blockId: b1.id, code: "I.a", name: { uz: "Qo'lda" }, maxScore: 50, kind: "manual_scale", config: { step: 0.5 }, sortOrder: 1 },
        { blockId: b2.id, code: "V.c", name: { uz: "Qamrov" }, maxScore: 50, kind: "auto_metric", config: { metric: "visits.coverage_pct", transform: "linear_to_threshold", threshold: 80, unit: "pct" }, evidenceRequired: false, sortOrder: 1 },
      ])
      .returning();
    critManual = c1.id;
    await db.insert(s.kpiScales).values([
      { versionId: v.id, code: "excellent", name: { uz: "A'lo" }, minScore: 86, bonusCapPct: 100, sortOrder: 1 },
      { versionId: v.id, code: "good", name: { uz: "Yaxshi" }, minScore: 71, bonusCapPct: 50, sortOrder: 2 },
      { versionId: v.id, code: "satisfactory", name: { uz: "Qoniqarli" }, minScore: 56, bonusCapPct: 25, sortOrder: 3 },
      { versionId: v.id, code: "unsatisfactory", name: { uz: "Qoniqarsiz" }, minScore: 0, bonusCapPct: 0, sortOrder: 4 },
    ]);
    const [p] = await db.insert(s.kpiPeriods).values({ name: "2026 IV chorak", kind: "quarter", startsOn: "2026-10-01", endsOn: "2026-12-31", aVersionId: v.id, status: "open" }).returning();
    periodId = p.id;
    // D-120: V.c = tashrif normasi bajarilishi. Norma — "Noma'lum" kategoriyasi 1 ta/chorak; T1 ning 2 talabasidan 1 tasiga
    // qabul qilingan tashrif → 1/2 = 50%.
    const [unk] = await db.select().from(s.visitNormCategories).where(eq(s.visitNormCategories.code, "unknown"));
    await db.insert(s.visitNorms).values({ categoryId: unk.id, periodId: p.id, requiredCount: 1, offlineRequired: false });
    await db.insert(s.visits).values({ tutorId: ID.T1, studentId: ID.S1, visitedAt: new Date("2026-11-10T10:00:00+05:00"), kind: "home", reviewStatus: "approved" });
  });

  it("tyutor: mezonlar ko'rinadi, avtomatik mezon dalil talab qilmaydi", async () => {
    const r = await getMyKpi(actors.tutor, null);
    expect(r.state).toBe("ok");
    if (r.state !== "ok") return;
    expect(r.criteria.map((c) => c.code)).toEqual(["I.a", "V.c"]);
    expect(r.criteria.find((c) => c.code === "V.c")!.needsEvidence).toBe(false);
    expect(r.counts.evidence).toBe(1);
  });

  it("qoralama → tasdiqsiz topshirish rad → tasdiq bilan topshiriladi (SLA)", async () => {
    const d = await saveDraft(actors.tutor, { periodId, criterionId: critManual, note: "Bayonnoma 12.11", urls: ["https://example.org/x"] });
    expect(d.status).toBe("draft");
    await expect(transitionSubmission(actors.tutor, d.id, { action: "submit", version: d.version })).rejects.toThrow();
    const r = await transitionSubmission(actors.tutor, d.id, { action: "submit", version: d.version, confirm: true });
    expect(r.submission.status).toBe("submitted");
    expect(r.submission.dueAt).not.toBeNull();
  });

  it("boshqa tyutor dalilni ko'ra olmaydi (404), tyutor navbatni ko'rmaydi", async () => {
    const q = await reviewQueue(commission, { periodId });
    if (q.state !== "ok") throw new Error(q.state);
    await expect(getSubmission(tutor2, q.items[0].id)).rejects.toThrow();
    expect((await reviewQueue(actors.tutor, { periodId })).state).toBe("forbidden");
    expect((await reviewQueue(actors.dean, { periodId })).state).toBe("forbidden"); // flag o'chiq
  });

  it("komissiya: olmasdan tasdiqlab bo'lmaydi; olish → ball → natija qayta hisoblanadi", async () => {
    const q = await reviewQueue(commission, { periodId, mine: true });
    if (q.state !== "ok") throw new Error(q.state);
    expect(q.items).toHaveLength(1);
    const it0 = q.items[0];
    await expect(transitionSubmission(commission, it0.id, { action: "approve", version: it0.version, score: 40 })).rejects.toThrow();
    const t = await transitionSubmission(commission, it0.id, { action: "take", version: it0.version });
    expect(t.submission.status).toBe("in_review");
    await expect(transitionSubmission(commission, it0.id, { action: "approve", version: t.submission.version })).rejects.toThrow(/Ball/);
    await expect(transitionSubmission(commission, it0.id, { action: "approve", version: t.submission.version, score: 40.3 })).rejects.toThrow(/qadam/i);
    const a = await transitionSubmission(commission, it0.id, { action: "approve", version: t.submission.version, score: 40 });
    expect(a.submission.status).toBe("approved");
    expect(a.recalc).toBe(true);

    const res = await listResults(actors.leadership, { periodId });
    if (res.state !== "ok") throw new Error(res.state);
    const row = res.rows.find((r) => r.tutorId === ID.T1)!;
    // 40 (qo'lda) + 50 · min(1, 50/80) = 31.25 → 71.25 → "Yaxshi"
    expect(row.A).toBe(71.25);
    expect(row.categoryCode).toBe("good");
    expect(row.rankLabel).toBe("1");
  });

  it("dekan (faqat o'z fakulteti) natijada boshqa fakultet tyutorini ko'rmaydi", async () => {
    const res = await listResults(actors.dean, { periodId });
    if (res.state !== "ok") throw new Error(res.state);
    expect([...res.rows, ...res.notEvaluated].every((r) => r.facultyId === ID.F1)).toBe(true);
  });

  it("reyting: n < 10 → o'rtacha ko'rsatilmaydi", async () => {
    const r = await getRating(actors.leadership, { periodId });
    if (r.state !== "ok") throw new Error(r.state);
    expect(r.stats).toBeNull();
    expect(r.n).toBeLessThan(10);
  });
});

describe("K1 · reyting tartibi va SLA (sof)", () => {
  const mk = (fullName: string, total: number, A: number, rawA: number) => ({ fullName, total, A, rawA, B: null, categoryCode: "good", rank: null as number | null, rankLabel: "", tied: false });

  it("Jami → A → xom A → F.I.O.; teng uchlik bir xil o'rin '=' (1, 2=, 2=, 4)", () => {
    const rows = assignRanks(sortForRating([mk("Vali", 80, 80, 80), mk("Ali", 90, 90, 90), mk("Bobur", 80, 80, 80), mk("Said", 70, 70, 70)]));
    expect(rows.map((r) => `${r.fullName}:${r.rankLabel}`)).toEqual(["Ali:1", "Bobur:2=", "Vali:2=", "Said:4"]);
  });

  it("jami teng, A farq qilsa — A bo'yicha", () => {
    const rows = assignRanks(sortForRating([mk("X", 80, 70, 70), mk("Y", 80, 75, 75)]));
    expect(rows.map((r) => `${r.fullName}:${r.rankLabel}`)).toEqual(["Y:1", "X:2"]);
  });

  it("SLA: dushanba 17:00 → payshanba 18:00; seshanba normal, payshanba ertalab warning", () => {
    const mon = new Date("2026-12-07T17:00:00+05:00");
    const due = addWorkingDays(mon, 3);
    expect(due.toISOString()).toBe(new Date("2026-12-10T18:00:00+05:00").toISOString());
    expect(slaState(new Date("2026-12-08T12:00:00+05:00"), due)).toBe("normal");
    expect(slaState(new Date("2026-12-09T19:00:00+05:00"), due)).toBe("today");
    expect(slaState(new Date("2026-12-10T18:30:00+05:00"), due)).toBe("overdue");
  });

  it("SLA: 18:00 dan keyin / yakshanba — hisob keyingi ish kunidan", () => {
    expect(addWorkingDays(new Date("2026-12-07T19:00:00+05:00"), 3).toISOString()).toBe(new Date("2026-12-11T18:00:00+05:00").toISOString());
    expect(addWorkingDays(new Date("2026-12-13T10:00:00+05:00"), 3).toISOString()).toBe(new Date("2026-12-17T18:00:00+05:00").toISOString());
  });
});
