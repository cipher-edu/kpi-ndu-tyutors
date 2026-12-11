/** D-132: taqdimot — kub agregatlari, ▲/▼, xulosa qoidalari, kirish doirasi (scope), menyu, jadval bo'limlari. */
import { describe, expect, it } from "vitest";
import {
  buildAlerts,
  buildHighlights,
  deltaOf,
  emptySums,
  extremeBy,
  groupCube,
  loadBuckets,
  metricsOf,
  NONE_KEY,
  totalCube,
  type CubeRow,
  type InsightInput,
} from "@/server/presentation/calc";
import { compareFaculties, presentationAccess, serviceContext } from "@/server/presentation/access";
import { buildNav, NAV } from "@/components/shell/nav";
import { facultyColor, facultyOrder, money, personName, pct1, shortFaculty } from "@/components/presentation/theme";
import { accessFor, resolveScope, type Role } from "@/server/rbac";

const F1 = "f1000000-0000-4000-8000-000000000001";
const F2 = "f2000000-0000-4000-8000-000000000002";

const row = (p: Partial<CubeRow>): CubeRow => ({ faculty: F1, level: "11", gender: "11", form: "11", payment: "11", ...emptySums(), ...p });

const cube: CubeRow[] = [
  row({ faculty: F1, level: "11", gender: "11", n: 100, assigned: 80, attN: 100, attSum: 9000, attpN: 100, attpSum: 9500, acadN: 50, acadDebtors: 10, gpaN: 100, gpaSum: 400, gpaLow: 5, cN: 60, cDebtors: 30, cDebt: 3e9, cAmount: 6e9, cPaid: 3e9, riskN: 100, riskHigh: 4 }),
  row({ faculty: F1, level: "12", gender: "12", n: 50, assigned: 50, attN: 50, attSum: 4900, attpN: 50, attpSum: 4800, acadN: 50, acadDebtors: 0, gpaN: 50, gpaSum: 225, cN: 0, riskN: 50 }),
  row({ faculty: F2, level: "11", gender: "12", n: 40, assigned: 10, attN: 0, attSum: 0, riskN: 40, riskHigh: 1 }),
  row({ faculty: null, level: null, gender: null, n: 3, assigned: 0 }),
];

describe("kub agregatlari", () => {
  it("jami = kesimlar yig'indisi; ko'rsatkichlar mos", () => {
    const t = metricsOf(totalCube(cube));
    expect(t.students).toBe(193);
    expect(t.unassigned).toBe(193 - 140);
    expect(t.coveragePct).toBe(72.5);
    expect(t.attendancePct).toBe(Math.round(((9000 + 4900) / 150) * 10) / 10);
    expect(t.academicDebtPct).toBe(10);
    expect(t.gpa).toBe(Math.round((625 / 150) * 100) / 100);
    expect(t.contractDebt).toBe(3e9);
    expect(t.contractPaidPct).toBe(50);
    const byFac = groupCube(cube, "faculty");
    const sum = [...byFac.values()].reduce((a, s) => a + s.n, 0);
    expect(sum).toBe(193);
    expect(byFac.has(NONE_KEY)).toBe(true);
  });

  it("manba yo'q → null (soxta 0 emas); filtr (keep) bo'yicha yig'ish", () => {
    const f2 = metricsOf(totalCube(cube, (r) => r.faculty === F2));
    expect(f2.attendancePct).toBeNull();
    expect(f2.academicDebtPct).toBeNull();
    expect(f2.contractDebt).toBeNull();
    expect(f2.gpa).toBeNull();
    expect(f2.riskHigh).toBe(1);
    const g = groupCube(cube, "gender", (r) => r.faculty === F1);
    expect([...g.keys()].sort()).toEqual(["11", "12"]);
  });

  it("▲/▼ faqat ikkala qiymat bo'lsa", () => {
    expect(deltaOf(93.8, 91.2)).toEqual({ abs: 2.6, rel: 2.9 });
    expect(deltaOf(90, null)).toBeNull();
    expect(deltaOf(null, 90)).toBeNull();
    expect(deltaOf(5, 0)).toEqual({ abs: 5, rel: null });
  });

  it("yuklama oraliqlari (me'yor 120–150)", () => {
    const b = loadBuckets([50, 100, 120, 150, 151, 181, 200]);
    expect(Object.fromEntries(b.map((x) => [x.key, x.n]))).toEqual({ lt100: 1, "100-119": 1, "120-150": 2, "151-180": 1, gt180: 2 });
  });
});

const named = (id: string, name: string, p: Partial<CubeRow>) => ({ id, name, m: metricsOf({ ...emptySums(), ...p }) });
const baseInput = (over: Partial<InsightInput> = {}): InsightInput => ({
  total: metricsOf(totalCube(cube)),
  faculties: [
    named(F1, "Birinchi", { n: 150, assigned: 130, attN: 150, attSum: 150 * 70, attpN: 150, attpSum: 150 * 80, acadN: 100, acadDebtors: 20, riskN: 150, riskHigh: 4, cN: 60, cDebt: 3e9 }),
    named(F2, "Ikkinchi", { n: 40, assigned: 10, attN: 40, attSum: 40 * 95, attpN: 40, attpSum: 40 * 94, riskN: 40, riskHigh: 1 }),
  ],
  courses: [],
  genders: [named("12", "Ayol", { n: 90 }), named("11", "Erkak", { n: 103 })],
  kpi: { avg: null, evaluated: 0, tutors: 10, prevAvg: null },
  visits: { normPct: null, prevNormPct: null, count: 0, prevCount: null, approved: 0, rejected: 0, pending: 0 },
  tutors: { active: 10, withStudents: 9, avgLoad: 140, overloaded: 2, underloaded: 1 },
  unassignedGroups: 7,
  lowNormTutors: 0,
  ...over,
});

describe("xulosa qoidalari", () => {
  it("e'tibor: tyutorsiz, qizil zona, pasaygan va past davomat, yuklama — raqamlar bilan, jiddiylari birinchi", () => {
    const a = buildAlerts(baseInput());
    const ids = a.map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(["unassigned", "risk", "att-worse", "att-low", "acad", "contract", "load"]));
    expect(a[0]!.tone).toBe("bad");
    expect(a.find((x) => x.id === "unassigned")!.title).toContain("53");
    expect(a.find((x) => x.id === "att-worse")!.text).toContain("Birinchi ▼ 10");
    expect(a.find((x) => x.id === "risk")!.text).toContain("Birinchi (4)");
    expect(a.find((x) => x.id === "contract")!.title).toContain("mlrd");
    // KPI hisoblanmagan — KPI pasayishi haqida soxta xulosa yo'q
    expect(ids).not.toContain("kpi-worse");
  });

  it("ijobiy: davomat ▲/▼ faqat oldingi davr bo'lsa, KPI faqat hisoblangan bo'lsa", () => {
    const h = buildHighlights(baseInput());
    expect(h.find((x) => x.id === "att")!.text).toContain("▼");
    expect(h.some((x) => x.id === "kpi")).toBe(false);
    const h2 = buildHighlights(baseInput({ kpi: { avg: 72.4, evaluated: 8, tutors: 10, prevAvg: 70 } }));
    expect(h2.find((x) => x.id === "kpi")!.text).toContain("▲ 2,4");
    const noPrev = buildHighlights(baseInput({ total: metricsOf(totalCube(cube.map((r) => ({ ...r, attpN: 0, attpSum: 0 })))) }));
    expect(noPrev.find((x) => x.id === "att")!.text).toContain("ma'lumot yo'q");
  });

  it("kichik fakultetlar (< 30 talaba) taqqoslashga kirmaydi", () => {
    const a = buildAlerts(baseInput({ faculties: [named(F1, "Kichik", { n: 10, attN: 10, attSum: 10 * 50, attpN: 10, attpSum: 10 * 90 })] }));
    expect(a.some((x) => x.id === "att-low" || x.id === "att-worse")).toBe(false);
  });
});

describe("taqdimot qoidalari (spek v3)", () => {
  it("eng past/yuqori — yagona qoida: 0,1 aniqlikda tenglik → barcha teng elementlar, nom tartibida", () => {
    const xs = [
      { name: "San'at va sport", v: 91.62 },
      { name: "Iqtisod", v: 91.58 },
      { name: "Tarix", v: 95.4 },
    ];
    expect(extremeBy(xs, (x) => x.v, "min").map((x) => x.name)).toEqual(["Iqtisod", "San'at va sport"]);
    expect(extremeBy(xs, (x) => x.v, "max").map((x) => x.name)).toEqual(["Tarix"]);
    const h = buildHighlights(
      baseInput({
        faculties: [
          named(F1, "Birinchi", { n: 100, attN: 100, attSum: 100 * 91.6, attpN: 100, attpSum: 100 * 90 }),
          named(F2, "Ikkinchi", { n: 100, attN: 100, attSum: 100 * 91.6, attpN: 100, attpSum: 100 * 90 }),
          named("f3", "Uchinchi", { n: 100, attN: 100, attSum: 100 * 97, attpN: 100, attpSum: 100 * 95 }),
        ],
      }),
    );
    expect(h.find((x) => x.id === "att-gap")!.text).toContain("Birinchi va Ikkinchi (91,6%)");
  });

  it("e'tibor kartasi: raqam, qisqa masala va ma'lumotdan kelib chiqqan keyingi qadam", () => {
    const a = buildAlerts(baseInput());
    const u = a.find((x) => x.id === "unassigned")!;
    expect(u.value).toBe("53");
    expect(u.label).toBe("Talaba tyutorsiz");
    expect(u.action).toMatch(/tyutor yetishmaydi/);
    expect(a.find((x) => x.id === "contract")!.value).toMatch(/mlrd$/);
  });

  it("qisqa fakultet nomi (≤ 18), F.I.Sh. Title Case, raqam formati, barqaror fakultet rangi", () => {
    expect(shortFaculty("Maktabgacha va boshlang'ich ta'lim")).toBe("Maktabgacha ta'lim");
    expect(shortFaculty("Tabiiy fanlar va tibbiyot fakulteti")).toBe("Tabiiy fanlar");
    expect(shortFaculty("San'at va sport fakulteti")).toBe("San'at va sport");
    expect(personName("O‘TABOVA CHAROS ALISHER QIZI")).toBe("O‘tabova Charos");
    expect(personName("FARMONOVA FERUZA", true)).toBe("Farmonova Feruza");
    expect(money(88_362_051_763)).toBe("88,4 mlrd so'm");
    expect(money(7_200_000)).toBe("7,2 mln so'm");
    expect(pct1(55.46)).toBe("55,5%");
    const order = facultyOrder(["c", "a", "b"]);
    expect(facultyColor("b", order)).toBe(facultyColor("b", facultyOrder(["b", "a", "c"])));
    expect(facultyColor(null, order)).toBe("var(--p-t3)");
  });
});

describe("kirish doirasi (scope)", () => {
  it("rahbariyat, superadmin, komissiya raisi — hammasi; dekan — o'z fakulteti; tyutor/komissiya — yo'q", () => {
    expect(presentationAccess([{ role: "leadership", facultyId: null }])).toEqual({ kind: "all" });
    expect(presentationAccess([{ role: "commission_chair", facultyId: null }])).toEqual({ kind: "all" });
    expect(presentationAccess([{ role: "superadmin", facultyId: null }])).toEqual({ kind: "all" });
    expect(presentationAccess([{ role: "dean", facultyId: F2 }, { role: "dean", facultyId: F1 }])).toEqual({ kind: "faculties", facultyIds: [F1, F2] });
    expect(presentationAccess([{ role: "tutor", facultyId: F1 }])).toEqual({ kind: "none" });
    expect(presentationAccess([{ role: "commission", facultyId: F1 }])).toEqual({ kind: "none" });
    expect(presentationAccess([{ role: "admin", facultyId: null }])).toEqual({ kind: "none" });
  });

  it("xizmat konteksti scope'i taqdimot doirasiga teng (dekan — faqat o'z fakulteti)", () => {
    const dean = serviceContext({ userId: "u" }, { kind: "faculties", facultyIds: [F1] })!;
    expect(resolveScope(dean, "students.read")).toEqual({ kind: "limited", facultyIds: [F1], self: false });
    expect(resolveScope(dean, "kpi.read")).toEqual({ kind: "limited", facultyIds: [F1], self: false });
    const all = serviceContext({ userId: "u" }, { kind: "all" })!;
    expect(resolveScope(all, "students.read")).toEqual({ kind: "all" });
    expect(resolveScope(all, "dashboard.read")).toEqual({ kind: "all" });
    expect(serviceContext({ userId: "u" }, { kind: "none" })).toBeNull();
  });

  it("solishtirish: ikki xil, ruxsat ichidagi fakultet", () => {
    expect(compareFaculties({ kind: "all" }, `${F1},${F2}`, [F1, F2])).toEqual([F1, F2]);
    expect(compareFaculties({ kind: "all" }, `${F1},${F1}`, [F1, F2])).toBeNull();
    expect(compareFaculties({ kind: "faculties", facultyIds: [F1] }, `${F1},${F2}`, [F1, F2])).toBeNull();
    expect(compareFaculties({ kind: "all" }, `${F1}`, [F1, F2])).toBeNull();
  });

  it("menyu: Dashboard'dan keyin 'Taqdimot'; tyutor va komissiyaga ko'rinmaydi", () => {
    const ids = (role: Role) =>
      buildNav(NAV, { grants: [{ role }], allows: (r, p) => accessFor(r, p) !== null, flags: {}, locale: "uz" })
        .flatMap((g) => g.items)
        .map((i) => i.id);
    for (const r of ["superadmin", "leadership", "commission_chair", "dean"] as Role[]) {
      const l = ids(r);
      expect(l.indexOf("presentation")).toBe(l.indexOf("dashboard") + 1);
    }
    expect(ids("tutor")).not.toContain("presentation");
    expect(ids("commission")).not.toContain("presentation");
    const item = buildNav(NAV, { grants: [{ role: "leadership" }], allows: (r, p) => accessFor(r, p) !== null, flags: {}, locale: "uz" })
      .flatMap((g) => g.items)
      .find((i) => i.id === "presentation");
    expect(item).toMatchObject({ label: "Taqdimot", href: "/presentation" });
  });
});
