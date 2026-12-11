/** D-122: rahbariyat paneli — sof hisoblar (issiqlik shkalasi, reyting balli, o'rinlar, top/zaif) va RBAC (kirish, fakultet qulfi, menyu). */
import { describe, expect, it } from "vitest";
import { compositeIndex, facultyScore, HEAT_METRICS, heatLevel, lastQuarters, pct, rankDesc, sumFulfillment, topBottom } from "@/server/leadership/calc";
import { effectiveFaculties, leadershipAccess } from "@/server/leadership/access";
import { buildNav, NAV } from "@/components/shell/nav";
import { accessFor, type Role } from "@/server/rbac";

const F1 = "f1000000-0000-4000-8000-000000000001";
const F2 = "f2000000-0000-4000-8000-000000000002";
const def = (k: string) => HEAT_METRICS.find((m) => m.key === k)!;

describe("issiqlik shkalasi (mutlaq domen)", () => {
  it("yuqori yaxshi: chegaralar va qisish; past yaxshi: teskari", () => {
    expect(heatLevel(100, def("visitPct"))).toBe(1);
    expect(heatLevel(0, def("visitPct"))).toBe(0);
    expect(heatLevel(50, def("visitPct"))).toBe(0.5);
    expect(heatLevel(120, def("visitPct"))).toBe(1);
    expect(heatLevel(0, def("academicDebtPct"))).toBe(1);
    expect(heatLevel(30, def("academicDebtPct"))).toBe(0);
    expect(heatLevel(4, def("gpa"))).toBe(0.5);
  });
  it("ma'lumot yo'q → null (soxta 0 emas)", () => {
    expect(heatLevel(null, def("kpi"))).toBeNull();
    expect(heatLevel(Number.NaN, def("kpi"))).toBeNull();
    expect(compositeIndex([null, null])).toBeNull();
    expect(compositeIndex([1, null, 0.5])).toBe(75);
  });
});

describe("fakultet reyting balli va o'rinlar", () => {
  it("mavjud ko'rsatkichlar o'rtachasi; akademik qarz teskari", () => {
    expect(facultyScore({ kpiAvg: 80, attendancePct: 90, academicDebtPct: 10, visitPct: 70 })).toBe(82.5);
    expect(facultyScore({ kpiAvg: null, attendancePct: 90, academicDebtPct: 10, visitPct: null })).toBe(90);
    expect(facultyScore({ kpiAvg: null, attendancePct: null, academicDebtPct: null, visitPct: null })).toBeNull();
  });
  it("teng qiymat — bir xil o'rin, null — o'rinsiz oxirida", () => {
    const r = rankDesc([{ n: "a", v: 5 }, { n: "b", v: null }, { n: "c", v: 7 }, { n: "d", v: 5 }], (x) => x.v);
    expect(r.map((x) => [x.n, x.rank])).toEqual([["c", 1], ["a", 2], ["d", 2], ["b", null]]);
  });
  it("top/zaif: kesishmaydi, bahosizlar chiqariladi", () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({ id: i, s: i === 3 ? null : i }));
    const tb = topBottom(rows, (r) => r.s, 10);
    expect(tb.top.map((r) => r.id).slice(0, 3)).toEqual([24, 23, 22]);
    expect(tb.bottom.map((r) => r.id).slice(0, 3)).toEqual([0, 1, 2]);
    expect(tb.top.length).toBe(10);
    expect(tb.bottom.length).toBe(10);
    const small = topBottom([{ s: 1 }, { s: 2 }, { s: 3 }], (r) => r.s, 10);
    expect(small.top.map((r) => r.s)).toEqual([3, 2]);
    expect(small.bottom.map((r) => r.s)).toEqual([1]);
  });
  it("tashrif normasi yig'indisi va ulush", () => {
    expect(sumFulfillment([{ num: 3, den: 4 }, { num: 1, den: 4 }])).toEqual({ num: 4, den: 8, pct: 50 });
    expect(sumFulfillment([]).pct).toBeNull();
    expect(pct(1, 3)).toBe(33.3);
    expect(pct(1, 0)).toBeNull();
  });
  it("oxirgi 4 chorak — tanlangan bilan tugaydi", () => {
    const qs = ["2025-09-01", "2025-12-01", "2026-03-01", "2026-06-01", "2026-09-01", "2026-12-01"].map((d, i) => ({ id: `q${i}`, startsOn: d }));
    expect(lastQuarters(qs, "q4").map((q) => q.id)).toEqual(["q1", "q2", "q3", "q4"]);
    expect(lastQuarters(qs, "q1").map((q) => q.id)).toEqual(["q0", "q1"]);
    expect(lastQuarters(qs, "nope")).toEqual([]);
  });
});

describe("RBAC: rahbariyat paneli", () => {
  it("superadmin/rahbariyat — hammasi; dekan — o'z fakulteti; boshqalar — yo'q", () => {
    expect(leadershipAccess([{ role: "leadership", facultyId: null }])).toEqual({ kind: "all" });
    expect(leadershipAccess([{ role: "superadmin", facultyId: null }])).toEqual({ kind: "all" });
    expect(leadershipAccess([{ role: "dean", facultyId: F1 }])).toEqual({ kind: "faculties", facultyIds: [F1] });
    expect(leadershipAccess([{ role: "dean", facultyId: F1 }, { role: "leadership", facultyId: null }])).toEqual({ kind: "all" });
    for (const role of ["admin", "commission", "commission_chair", "prevention_inspector", "tutor"] as const) expect(leadershipAccess([{ role, facultyId: null }]).kind).toBe("none");
  });
  it("dekan begona fakultetni so'rasa — o'z fakulteti (qulflangan)", () => {
    const dean = leadershipAccess([{ role: "dean", facultyId: F1 }]);
    expect(effectiveFaculties(dean, F2)).toEqual({ facultyIds: [F1], locked: F1 });
    expect(effectiveFaculties(dean, F1)).toEqual({ facultyIds: [F1], locked: F1 });
    expect(effectiveFaculties({ kind: "all" }, F2)).toEqual({ facultyIds: [F2], locked: null });
    expect(effectiveFaculties({ kind: "all" }, null)).toEqual({ facultyIds: null, locked: null });
    expect(effectiveFaculties({ kind: "none" }, F1).facultyIds).toEqual([]);
  });
  it("menyu bandi: rahbariyat, superadmin, dekan — ko'rinadi; admin, komissiya, tyutor — yo'q", () => {
    const ids = (role: Role) =>
      buildNav(NAV, { grants: [{ role }], allows: (r, p) => accessFor(r, p) !== null, flags: {}, locale: "uz" })
        .flatMap((g) => g.items)
        .map((i) => i.id);
    for (const r of ["leadership", "superadmin", "dean"] as const) expect(ids(r)).toContain("leadership");
    for (const r of ["admin", "commission", "tutor"] as const) expect(ids(r)).not.toContain("leadership");
  });
});
