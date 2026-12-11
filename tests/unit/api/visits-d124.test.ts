/**
 * D-124: tashrif modali yordamchilari — tarix (audit: kim, qachon, qaror, sabab), tyutorlar bo'yicha pending soni (scope),
 * `listVisits` talaba qidiruvi. Sintetik ma'lumot, PGlite xotirada.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_db")).createTestDb());

import { parseListQuery } from "@/server/http/query";
import { createVisitIdempotent, listVisits, pendingCountsByTutor, reviewVisits, visitHistory, VISIT_LIST_OPTIONS } from "@/server/visits";
import { actors, ID, seed } from "./_seed";

const now = new Date("2026-12-10T12:00:00+05:00");
const all = { from: new Date("2000-01-01T00:00:00Z"), to: new Date("2030-01-01T00:00:00Z") };
let v1 = "";
let v2 = "";

beforeAll(async () => {
  vi.stubEnv("SECRET_BOX_KEY", "test-only-fake-key-0123456789abcdefghij");
  await seed();
  v1 = (await createVisitIdempotent(actors.tutor, { studentId: ID.S1, visitedAt: "2026-12-10T10:00:00+05:00", kind: "online" }, {}, now)).visit.id;
  v2 = (await createVisitIdempotent(actors.tutor, { studentId: ID.S2, visitedAt: "2026-12-10T11:00:00+05:00", kind: "online" }, {}, now)).visit.id;
});

describe("D-124 tashrif modali", () => {
  it("pending soni tyutor bo'yicha; dekan — o'z fakulteti, begona tyutor — 0", async () => {
    expect((await pendingCountsByTutor(actors.superadmin, [ID.T1, ID.T2])).get(ID.T1)).toBe(2);
    expect((await pendingCountsByTutor(actors.dean, [ID.T1])).get(ID.T1)).toBe(2);
    expect((await pendingCountsByTutor(actors.tutor, [ID.T1])).get(ID.T1)).toBe(2);
    expect((await pendingCountsByTutor(actors.superadmin, [ID.T2])).get(ID.T2)).toBeUndefined();
    expect((await pendingCountsByTutor(actors.superadmin, [])).size).toBe(0);
  });

  it("tarix: kiritildi → qaror (kim, holat, sabab); qarordan keyin pending soni kamayadi", async () => {
    await reviewVisits(actors.dean, { ids: [v1], decision: "rejected", note: "Talaba manzilda yo'q" }, {}, now);
    const h = await visitHistory(actors.superadmin, v1);
    expect(h.map((x) => x.kind)).toEqual(["create", "review"]);
    expect(h[1]).toMatchObject({ actorName: "Dekan", from: "pending", to: "rejected", note: "Talaba manzilda yo'q" });
    expect(h[0].actorName).toBe("Aliyev Tyutor");
    expect((await pendingCountsByTutor(actors.superadmin, [ID.T1])).get(ID.T1)).toBe(1);
    // tyutor o'z tashrifi tarixini ko'radi, lekin tasdiqlay olmaydi
    expect((await visitHistory(actors.tutor, v2)).map((x) => x.kind)).toEqual(["create"]);
    await expect(reviewVisits(actors.tutor, { ids: [v2], decision: "approved" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("tarix — scope tashqarisi 404", async () => {
    const outsider = { userId: ID.U_DEAN, tutorId: null, grants: [{ role: "dean" as const, scopeKind: "faculty" as const, facultyId: ID.F2 }] };
    await expect(visitHistory(outsider, v1)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("listVisits: talaba F.I.O. qidiruvi (q)", async () => {
    const r = await listVisits(actors.superadmin, parseListQuery(new URLSearchParams({ q: "ikki", "filter[tutorId]": ID.T1 }), VISIT_LIST_OPTIONS), all);
    expect(r.items.map((x) => x.id)).toEqual([v2]);
    const none = await listVisits(actors.superadmin, parseListQuery(new URLSearchParams({ q: "%" }), VISIT_LIST_OPTIONS), all);
    expect(none.total).toBe(0);
  });
});
