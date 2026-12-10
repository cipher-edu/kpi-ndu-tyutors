import { describe, expect, it } from "vitest";
import { formatSyncTime, syncIndicator, type SyncSummaryLike } from "@/components/shell/sync-indicator";

const now = new Date("2026-12-11T10:00:00Z"); // Toshkent 15:00
const res = (key: string, state: SyncSummaryLike["resources"][number]["state"], at: string | null) => ({ key, label: key, lastSuccessAt: at, state });

describe("formatSyncTime (Asia/Tashkent)", () => {
  it("bugun → HH:MM, boshqa kun → dd.mm HH:MM", () => {
    expect(formatSyncTime("2026-12-11T04:10:00Z", now)).toEqual({ time: "09:10", fullTime: "11.12.2026 09:10" });
    expect(formatSyncTime("2026-12-10T20:05:00Z", now)).toEqual({ time: "01:05", fullTime: "11.12.2026 01:05" }); // Toshkentda shu kun
    expect(formatSyncTime("2026-12-09T04:10:00Z", now)).toEqual({ time: "09.12 09:10", fullTime: "09.12.2026 09:10" });
    expect(formatSyncTime(null, now)).toEqual({ time: null, fullTime: null });
    expect(formatSyncTime("xato", now)).toEqual({ time: null, fullTime: null });
  });
});

describe("syncIndicator", () => {
  it("hech narsa sinxronlanmagan → not_synced, vaqt yo'q (soxta vaqt emas)", () => {
    const s = syncIndicator({ lastSyncAt: null, running: false, resources: [res("students", "not_synced", null)] }, { now });
    expect(s).toMatchObject({ state: "not_synced", tone: "neutral", time: null, at: null, synced: 0, total: 1, missing: ["students"], href: null });
  });
  it("servis javobi yo'q → not_synced", () => {
    expect(syncIndicator(null, { now }).state).toBe("not_synced");
  });
  it("hammasi yangi → ok/success; canOpen → /settings/sync", () => {
    const s = syncIndicator({ lastSyncAt: "2026-12-11T04:10:00Z", running: false, resources: [res("a", "ok", "2026-12-11T04:00:00Z"), res("b", "ok", "2026-12-11T04:10:00Z")] }, { now, canOpen: true });
    expect(s).toMatchObject({ state: "ok", tone: "success", time: "09:10", synced: 2, total: 2, href: "/settings/sync" });
  });
  it("ustuvorlik: running > failed > stale > partial", () => {
    const base = { lastSyncAt: "2026-12-11T04:10:00Z", running: false };
    const ok = res("a", "ok", "2026-12-11T04:10:00Z");
    expect(syncIndicator({ ...base, resources: [ok, res("b", "not_synced", null)] }, { now })).toMatchObject({ state: "partial", tone: "warning", missing: ["b"] });
    expect(syncIndicator({ ...base, resources: [ok, res("b", "not_synced", null), res("c", "stale", "2026-12-01T00:00:00Z")] }, { now })).toMatchObject({ state: "stale", stale: ["c"] });
    expect(syncIndicator({ ...base, resources: [ok, res("c", "stale", "2026-12-01T00:00:00Z"), res("d", "failed", null)] }, { now })).toMatchObject({ state: "failed", tone: "danger", failed: ["d"] });
    expect(syncIndicator({ ...base, running: true, resources: [res("d", "failed", null)] }, { now })).toMatchObject({ state: "running", tone: "info" });
    expect(syncIndicator({ ...base, resources: [res("e", "running", null)] }, { now }).state).toBe("running");
  });
});
