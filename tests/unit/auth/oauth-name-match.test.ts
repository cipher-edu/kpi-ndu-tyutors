import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { samePerson, nameTokens } = await import("@/server/auth/identity");

describe("D-76: OAuth xodim — F.I.O. bo'yicha moslik", () => {
  it("bir xil odam (apostrof turlari, O'G'LI qo'shimchasi)", () => {
    expect(samePerson("DAVLATOV ABROR AZAMAT O‘G‘LI", "DAVLATOV ABROR AZAMAT O'G'LI")).toBe(true);
    expect(samePerson("Abror Davlatov", "DAVLATOV ABROR AZAMAT O‘G‘LI")).toBe(true);
  });
  it("boshqa odam — mos emas (OAuth id tasodifan boshqa xodim id'siga teng bo'lsa ham)", () => {
    expect(samePerson("DAVLATOV ABROR AZAMAT O‘G‘LI", "MAXMUDOVA SHOIRA ABDUSALOMOVNA")).toBe(false);
  });
  it("bitta so'zli ism — ishonchsiz, mos emas", () => {
    expect(samePerson("Abror", "DAVLATOV ABROR AZAMAT O‘G‘LI")).toBe(false);
    expect(nameTokens("o‘g‘li")).toEqual([]);
  });
});

describe("D-76: Tutor API ismi", () => {
  it("lotin/kirill aralash bo'lmagan oddiy holat", () => {
    expect(samePerson("RAXIMOV FARRUX AKBARALIYEVICH", "RAXIMOV FARRUX AKBARALIYEVICH")).toBe(true);
    expect(samePerson("ABDURAIMOV OYBEK ULUG‘BEK O‘G‘LI", "MO‘MINOV ELYOR TO‘RAYEVICH")).toBe(false);
  });
});
