/**
 * A1 · Arizalar monitoringi (P6): servis + loader FAQAT lokal `social_applications` ustida (xotiradagi PGlite, sintetik ma'lumot).
 * Tekshiriladi: holat normallashtirish, scope (dekan/tyutor), tokensiz tyutor → `null` (soxta 0 emas), filtrlar, "> 7 kun", bo'sh baza → synced=0.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-request-id": "test-req" }) }));
vi.mock("@/db/client", async () => (await import("../api/_db")).createTestDb());

import { db } from "@/db/client";
import * as s from "@/db/schema";
import { applicationsByTutor, applicationsSummary, getApplication, listApplications, normalizeStatus } from "@/server/applications";
import { fetchApplications } from "@/components/applications/data.server";
import { actors, ID, seed } from "../api/_seed";

const A = actors.admin as never;
const D = actors.dean as never;
const T = actors.tutor as never;
const DAY = 86_400_000;
const now = Date.now();
const APP1 = "aa000000-0000-4000-8000-000000000001";

const okData = <X>(r: { ok: true; data: X } | { ok: false }): X => {
  expect(r.ok).toBe(true);
  return (r as { ok: true; data: X }).data;
};

describe("normalizeStatus", () => {
  it("HEMIS holat matnlari", () => {
    expect(normalizeStatus("approved")).toBe("approved");
    expect(normalizeStatus("Rejected")).toBe("rejected");
    expect(normalizeStatus("draft")).toBe("draft");
    expect(normalizeStatus("submitted")).toBe("submitted");
    expect(normalizeStatus("in_review")).toBe("in_review");
    expect(normalizeStatus("xyz")).toBe("other");
    expect(normalizeStatus(null)).toBe("other");
  });
});

describe("arizalar (real lokal baza)", () => {
  beforeAll(async () => {
    await seed();
  });

  it("bo'sh baza → synced 0 (sahifa 'Sinxronlanmagan'), tokenli tyutor yo'q", async () => {
    const sm = await applicationsSummary(A);
    expect(sm.synced).toBe(0);
    expect(sm.tutors).toEqual({ total: 2, withToken: 0 });
    expect(sm.assignedStudents).toBeNull();
    const r = okData(await fetchApplications(A, {}));
    expect(r.summary.synced).toBe(0);
    const t = okData(await fetchApplications(T, {}));
    expect(t.tutorMode).toBe(true);
    expect(t.tutorToken).toBe(false);
  });

  it("ma'lumot bilan: kartalar, tyutor kesimi, filtrlar, scope", async () => {
    await db.insert(s.hemisTutorTokens).values({ userId: ID.U_T1, tokenSealed: "x", expiresAt: new Date(now + DAY) });
    await db.insert(s.socialApplications).values([
      { id: APP1, hemisId: 1, studentId: ID.S1, tutorId: ID.T1, directionCode: "sport", status: "submitted", submittedAt: new Date(now - 10 * DAY), syncedAt: new Date(now - 3600_000) },
      { hemisId: 2, studentId: ID.S1, tutorId: ID.T1, directionCode: "sport", status: "approved", submittedAt: new Date(now - 20 * DAY), evaluatedAt: new Date(now - 18 * DAY), score: 5 },
      { hemisId: 3, studentId: ID.S2, tutorId: ID.T1, directionCode: "kitob", status: "rejected", submittedAt: new Date(now - 5 * DAY), evaluatedAt: new Date(now - 4 * DAY) },
      { hemisId: 4, studentId: ID.S2, tutorId: ID.T1, directionCode: "kitob", status: "draft" },
      { hemisId: 5, studentId: ID.S3, tutorId: ID.T2, directionCode: "sport", status: "submitted", submittedAt: new Date(now - 2 * DAY) },
    ]);
    const sm = await applicationsSummary(A);
    expect(sm).toMatchObject({ synced: 5, submitted: 4, evaluated: 2, approved: 1, rejected: 1, pending: 2, pendingOver7: 1, evaluatedPct: 50, studentsWithApps: 3 });
    expect(sm.tutors).toEqual({ total: 2, withToken: 1 });
    expect(sm.assignedStudents).toBe(2);

    const bt = await applicationsByTutor(A, {}, { field: "pending", dir: "desc" });
    const t1 = bt.find((r) => r.tutorId === ID.T1)!;
    expect(t1).toMatchObject({ hasToken: true, submitted: 3, evaluated: 2, approved: 1, rejected: 1, pending: 1, pendingOver7: 1, evaluatedPct: 66.7 });
    // T2: tokeni yo'q, lekin bazada arizasi bor → raqamlar ko'rsatiladi
    expect(bt.find((r) => r.tutorId === ID.T2)).toMatchObject({ hasToken: false, submitted: 1, pending: 1 });

    const pend = await listApplications(A, { waitGt: 7 }, { page: 1, size: 50 });
    expect(pend.items.map((x) => x.id)).toEqual([APP1]);
    expect(pend.items[0]).toMatchObject({ status: "submitted", studentName: "Talaba Bir", groupName: "FZ-101", tutorName: "Aliyev Tyutor", waitDays: 10 });
    expect((await listApplications(A, { status: "approved" }, { page: 1, size: 50 })).items.map((x) => x.score)).toEqual([5]);
    expect((await listApplications(A, { direction: "kitob" }, { page: 1, size: 50 })).total).toBe(2);
    expect((await listApplications(A, { q: "ikki" }, { page: 1, size: 50 })).total).toBe(2);

    // Dekan (F1) — faqat T1; tyutor — faqat o'ziniki
    expect((await listApplications(D, {}, { page: 1, size: 50 })).total).toBe(4);
    expect((await listApplications(T, {}, { page: 1, size: 50 })).items.every((x) => x.tutorId === ID.T1)).toBe(true);
    const app5 = (await listApplications(A, { tutorId: ID.T2 }, { page: 1, size: 50 })).items[0]!;
    await expect(getApplication(D, app5.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await getApplication(A, APP1)).directionCode).toBe("sport");
  });

  it("loader: tokensiz va arizasiz tyutor → null kataklar; drawer; noto'g'ri URL", async () => {
    await db.delete(s.socialApplications).where((await import("drizzle-orm")).eq(s.socialApplications.hemisId, 5));
    const r = okData(await fetchApplications(A, { data: "all" }));
    expect(r.view).toBe("by-tutor");
    const t2 = r.byTutor!.items.find((x) => x.tutorId === ID.T2)!;
    expect(t2).toMatchObject({ submitted: null, pending: null, evaluatedPct: null });
    const only = okData(await fetchApplications(A, {}));
    expect(only.byTutor!.items.map((x) => x.tutorId)).toEqual([ID.T1]);
    const all = okData(await fetchApplications(A, { view: "all", app: APP1, status: "bogus", sort: "drop", faculty: "bad" }));
    expect(all.detail?.id).toBe(APP1);
    expect(all.all!.total).toBe(4);
    const tut = okData(await fetchApplications(T, { view: "by-tutor" }));
    expect(tut.view).toBe("all");
    expect(tut.tutorToken).toBe(true);
  });
});
