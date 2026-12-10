import { describe, expect, it } from "vitest";
import { collapseOther, colorFor, niceTicks } from "@/components/ui/chart";
import { csvEscape, csvFilename, toCsv } from "@/components/ui/csv";
import { kpiCategory } from "@/components/ui/kpi";
import { parseListQuery, parseSort, sortParam, withQuery } from "@/components/ui/listQuery";
import { ZONE_DEFAULTS, zoneOf } from "@/components/ui/zone";

describe("csv", () => {
  it("qochiradi va formula injection'ni to'sadi", () => {
    expect(csvEscape('a,"b"')).toBe('"a,""b"""');
    expect(csvEscape("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvEscape("-5 talaba")).toBe("'-5 talaba");
    expect(csvEscape(-5)).toBe("-5");
    expect(csvEscape(null)).toBe("");
    expect(csvEscape(Number.NaN)).toBe("");
  });
  it("BOM + CRLF", () => {
    expect(toCsv(["A", "B"], [[1, "x"]])).toBe("﻿A,B\r\n1,x\r\n");
  });
  it("fayl nomi Toshkent sanasi bilan", () => {
    expect(csvFilename("tyutorlar", new Date("2026-12-09T20:30:00Z"))).toBe("tyutorlar_2026-12-10.csv");
    expect(csvFilename("../a b")).toMatch(/^a_b_\d{4}-\d{2}-\d{2}\.csv$/);
  });
});

describe("listQuery (§9.1)", () => {
  it("standartlar va chegaralar", () => {
    expect(parseListQuery({})).toEqual({ page: 1, size: 50, sort: null, q: "" });
    expect(parseListQuery({ page: "0", size: "201" })).toMatchObject({ page: 1, size: 50 });
    expect(parseListQuery({ page: "3", size: "200", q: "  ali " })).toMatchObject({ page: 3, size: 200, q: "ali" });
  });
  it("sort whitelist", () => {
    expect(parseSort("-total", ["total"])).toEqual({ id: "total", dir: "desc" });
    expect(parseSort("password", ["total"])).toBeNull();
    expect(parseSort("x;drop")).toBeNull();
    expect(sortParam({ id: "total", dir: "desc" })).toBe("-total");
  });
  it("withQuery page=1 va standart size'ni yozmaydi", () => {
    expect(withQuery("/tutors", "q=a&page=3", { page: 1 })).toBe("/tutors?q=a");
    expect(withQuery("/tutors", "", { size: 50, q: "" })).toBe("/tutors");
    expect(withQuery("/tutors", "", { sort: "-total" })).toBe("/tutors?sort=-total");
  });
});

describe("zoneOf (DESIGN §3)", () => {
  it("chegaraviy qiymatlar", () => {
    const t = ZONE_DEFAULTS.visitCoverage;
    expect(zoneOf(80, t)).toBe("good");
    expect(zoneOf(79.99, t)).toBe("warn");
    expect(zoneOf(50, t)).toBe("warn");
    expect(zoneOf(49.9, t)).toBe("bad");
    expect(zoneOf(null, t)).toBe("none");
  });
  it("diapazon (yuklama 120–150)", () => {
    const t = ZONE_DEFAULTS.tutorLoad;
    expect(zoneOf(150, t)).toBe("good");
    expect(zoneOf(151, t)).toBe("warn");
    expect(zoneOf(99, t)).toBe("bad");
    expect(zoneOf(181, t)).toBe("bad");
  });
});

describe("chart", () => {
  it("niceTicks", () => {
    expect(niceTicks(0)).toEqual([0, 1]);
    expect(niceTicks(100)).toEqual([0, 25, 50, 75, 100]);
    expect(niceTicks(87).at(-1)).toBeGreaterThanOrEqual(87);
  });
  it("collapseOther — 7+ → Boshqa", () => {
    const d = Array.from({ length: 8 }, (_, i) => ({ key: `k${i}`, label: `L${i}`, value: 8 - i }));
    const r = collapseOther(d, 6, "Boshqa");
    expect(r).toHaveLength(6);
    expect(r[5]).toMatchObject({ key: "__other", value: 3 + 2 + 1 });
  });
  it("rang sub'ektga bog'liq", () => {
    expect(colorFor("b", ["b"], ["a", "b"])).toBe("var(--te-chart-2)");
    expect(colorFor("z", ["a"], ["a"])).toBe("var(--te-chart-other)");
  });
});

describe("kpiCategory (DESIGN §5)", () => {
  it("tier xaritasi", () => {
    expect(kpiCategory("excellent").tier).toBe("top");
    expect(kpiCategory("effective").tier).toBe("good");
    expect(kpiCategory("unknown_code")).toMatchObject({ tier: "none", label: "unknown_code" });
    expect(kpiCategory(null).tier).toBe("none");
  });
});
