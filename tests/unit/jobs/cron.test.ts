import { describe, expect, it } from "vitest";
import { cronMatches, minuteKey, parseCron } from "@/server/jobs/cron";
import { createSchedulerState, dueEntries } from "@/server/jobs/scheduler";

// Asia/Tashkent = UTC+5 (DST yo'q)
const tash = (iso: string) => new Date(`${iso}+05:00`);

describe("cron", () => {
  it("parse: ro'yxat, oraliq, qadam, yakshanba=7", () => {
    const s = parseCron("*/15 8-18/2 * * 1,7");
    expect([...s.minute]).toEqual([0, 15, 30, 45]);
    expect([...s.hour]).toEqual([8, 10, 12, 14, 16, 18]);
    expect(s.dayOfWeek.has(0)).toBe(true);
    expect(s.dayOfWeek.has(7)).toBe(false);
    expect(() => parseCron("* * * *")).toThrow();
    expect(() => parseCron("60 * * * *")).toThrow();
    expect(() => parseCron("a * * * *")).toThrow();
  });

  it("Asia/Tashkent bo'yicha moslik", () => {
    expect(cronMatches("0 4 * * *", tash("2027-01-12T04:00:00"))).toBe(true);
    expect(cronMatches("0 4 * * *", new Date("2027-01-12T04:00:00Z"))).toBe(false); // UTC 04:00 = Toshkent 09:00
    expect(cronMatches("0 3 * * 0", tash("2027-01-17T03:00:00"))).toBe(true); // yakshanba
    expect(cronMatches("0 3 * * 0", tash("2027-01-18T03:00:00"))).toBe(false);
    expect(cronMatches("0 8-18 * * *", tash("2027-01-12T19:00:00"))).toBe(false);
  });

  it("kun va hafta kuni ikkalasi cheklangan — YOKI", () => {
    expect(cronMatches("0 0 1 * 1", tash("2027-02-01T00:00:00"))).toBe(true); // 1-sana
    expect(cronMatches("0 0 1 * 1", tash("2027-02-08T00:00:00"))).toBe(true); // dushanba
    expect(cronMatches("0 0 1 * 1", tash("2027-02-09T00:00:00"))).toBe(false);
  });

  it("minuteKey mintaqada", () => {
    expect(minuteKey(new Date("2027-01-11T23:30:00Z"))).toBe("2027-01-12T04:30");
  });

  it("dueEntries noto'g'ri ifodani e'tiborsiz qoldiradi", () => {
    const st = createSchedulerState();
    const due = dueEntries(
      [
        { kind: "sla:tick", cron: "0 8-18 * * *" },
        { kind: "cleanup", cron: "bad" },
      ],
      tash("2027-01-12T09:00:00"),
      st,
    );
    expect(due.map((d) => d.kind)).toEqual(["sla:tick"]);
  });
});
