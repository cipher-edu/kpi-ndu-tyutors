import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildNav, NAV } from "@/components/shell/nav";
import type { Role } from "@/server/rbac";

const APP = resolve(__dirname, "../../../src/app");

/** href → `page.tsx` mavjudmi (route group `(x)` shaffof, `[x]` dinamik segment har qanday qiymatga mos). */
function routeExists(dir: string, segs: readonly string[]): boolean {
  if (segs.length === 0 && existsSync(join(dir, "page.tsx"))) return true;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const sub = join(dir, e.name);
    if (/^\(.+\)$/.test(e.name) && routeExists(sub, segs)) return true;
    if (segs.length && (e.name === segs[0] || /^\[[^.].*\]$/.test(e.name)) && routeExists(sub, segs.slice(1))) return true;
  }
  return false;
}
const pathOf = (href: string) => href.split(/[?#]/)[0]!.split("/").filter(Boolean);

const items = NAV.flatMap((g) => g.items);

describe("NAV ↔ sahifalar (I-QW01)", () => {
  it.each(items.filter((i) => !i.pendingPage).map((i) => [i.id, i.href] as const))("%s → %s sahifasi mavjud", (_id, href) => {
    expect(routeExists(APP, pathOf(href))).toBe(true);
  });

  it("pendingPage bandi sahifa qo'shilgach olib tashlanishi kerak", () => {
    const stale = items.filter((i) => i.pendingPage && routeExists(APP, pathOf(i.href))).map((i) => i.href);
    expect(stale).toEqual([]);
  });

  it("buildNav pendingPage bandlarini hatto superadmin uchun ham yashiradi", () => {
    const nav = buildNav(NAV, {
      grants: [{ role: "superadmin" as Role }],
      allows: (): boolean => true,
      flags: new Proxy({}, { get: () => true }) as Record<string, boolean>,
      locale: "uz",
    });
    const hrefs = nav.flatMap((g) => g.items.map((i) => i.href));
    for (const i of items.filter((x) => x.pendingPage)) expect(hrefs).not.toContain(i.href);
    expect(hrefs).toContain("/dashboard/overview");
  });
});

describe("I-QZ05: modifikator flaglari menyuda", () => {
  it("dekan (kpi.flags.propose S) — flaglar bandi ko'rinadi, tyutor — yo'q", async () => {
    const { accessFor } = await import("@/server/rbac");
    const ids = (role: Role) =>
      buildNav(NAV, { grants: [{ role }], allows: (r, p) => accessFor(r, p) !== null, flags: {}, locale: "uz" })
        .flatMap((g) => g.items)
        .map((i) => i.id);
    expect(ids("dean")).toContain("kpi-flags");
    expect(ids("commission_chair")).toContain("kpi-flags");
    expect(ids("tutor")).not.toContain("kpi-flags");
  });
});

describe("D-117: Tyutorsiz talabalar menyusi", () => {
  it("STAFF (superadmin, dekan) ko'radi, tyutor ko'rmaydi; badge soni uzatiladi", async () => {
    const { accessFor } = await import("@/server/rbac");
    const nav = (role: Role) =>
      buildNav(NAV, { grants: [{ role }], allows: (r, p) => accessFor(r, p) !== null, flags: {}, badges: { "students-unassigned": 9472 }, locale: "uz" }).flatMap((g) => g.items);
    const item = nav("dean").find((i) => i.id === "students-unassigned");
    expect(item).toMatchObject({ href: "/students/unassigned", label: "Tyutorsiz talabalar", badge: 9472 });
    expect(nav("superadmin").some((i) => i.id === "students-unassigned")).toBe(true);
    expect(nav("tutor").some((i) => i.id === "students-unassigned")).toBe(false);
  });
});
