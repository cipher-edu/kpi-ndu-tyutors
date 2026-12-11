/** `/api/v1/**` route fayllari: konvert, Origin (403), 401, scope 404, validatsiya 400, health readiness. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", async () => (await import("./_db")).createTestDb());

import { configureActorResolver, type HttpActor } from "@/server/http";
import * as tutorsRoute from "@/app/api/v1/tutors/route";
import * as tutorRoute from "@/app/api/v1/tutors/[id]/route";
import * as visitsRoute from "@/app/api/v1/visits/route";
import * as monitoringRoute from "@/app/api/v1/monitoring/[tab]/route";
import * as studentsRoute from "@/app/api/v1/students/route";
import * as healthRoute from "@/app/api/health/route";
import { actors, ID, seed } from "./_seed";

const ORIGIN = "http://127.0.0.1:3200";
let current: HttpActor | null = null;
const ctx = <P extends Record<string, string>>(p: P) => ({ params: Promise.resolve(p) });
const get = (path: string) => new Request(`${ORIGIN}${path}`);
const post = (path: string, body: unknown, origin: string | null = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...(origin ? { origin } : {}) } });

beforeAll(async () => {
  vi.stubEnv("APP_ORIGIN", ORIGIN);
  await seed();
  configureActorResolver(async () => current);
});
afterAll(() => {
  configureActorResolver(null);
  vi.unstubAllEnvs();
});

describe("/api/v1 routes", () => {
  it("401 sessiyasiz; ro'yxat konverti va no-store", async () => {
    current = null;
    expect((await tutorsRoute.GET(get("/api/v1/tutors"), ctx({}))).status).toBe(401);
    current = actors.admin as unknown as HttpActor;
    const res = await tutorsRoute.GET(get("/api/v1/tutors?size=1&sort=fullName"), ctx({}));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store, private");
    expect(res.headers.get("x-request-id")).toBeTruthy();
    const body = await res.json();
    expect(body.meta).toMatchObject({ page: 1, size: 1, total: 2 });
    expect(body.meta.summary).toMatchObject({ tutors: 2, faculties: 2 });
    expect(body.data).toHaveLength(1);
  });
  it("scope tashqarisi 404, noto'g'ri sort 400", async () => {
    current = actors.dean as unknown as HttpActor;
    const r = await tutorRoute.GET(get(`/api/v1/tutors/${ID.T2}`), ctx({ id: ID.T2 }));
    expect(r.status).toBe(404);
    expect((await r.json()).error.code).toBe("NOT_FOUND");
    expect((await studentsRoute.GET(get("/api/v1/students?sort=pinflHash"), ctx({}))).status).toBe(400);
  });
  it("POST: Origin yo'q/begona → 403; to'g'ri → 201", async () => {
    current = actors.tutor as unknown as HttpActor;
    // D-118: joyidagi tashrif — GPS fix majburiy (≤ 3 daq, aniqlik ≤ 100 m, O'zbekiston)
    const body = { studentId: ID.S1, visitedAt: new Date(Date.now() - 3600_000).toISOString(), kind: "home", geo: { lat: 41.3111457, lng: 69.2797213, accuracyM: 12.5, takenAt: new Date(Date.now() - 20_000).toISOString() } };
    const noGeo = await visitsRoute.POST(post("/api/v1/visits", { ...body, geo: undefined }), ctx({}));
    expect(noGeo.status).toBe(400);
    expect((await noGeo.json()).error.fields).toHaveProperty("geo");
    expect((await visitsRoute.POST(post("/api/v1/visits", body, null), ctx({}))).status).toBe(403);
    expect((await visitsRoute.POST(post("/api/v1/visits", body, "https://evil.example"), ctx({}))).status).toBe(403);
    const bad = await visitsRoute.POST(post("/api/v1/visits", { ...body, kind: "castle" }), ctx({}));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.fields).toHaveProperty("kind");
    const ok = await visitsRoute.POST(post("/api/v1/visits", body), ctx({}));
    expect(ok.status).toBe(201);
    expect((await ok.json()).data).toMatchObject({ studentId: ID.S1, version: 1 });
    // D-94: `Idempotency-Key` / `clientRequestId` takrori → 200 + o'sha yozuv (DB UNIQUE)
    const key = "e2000000-0000-4000-8000-0000000000bb";
    const withKey = () => new Request(`${ORIGIN}/api/v1/visits`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", origin: ORIGIN, "idempotency-key": key } });
    const first = await visitsRoute.POST(withKey(), ctx({}));
    const again = await visitsRoute.POST(withKey(), ctx({}));
    expect([first.status, again.status]).toEqual([201, 200]);
    expect((await again.json()).data.id).toBe((await first.json()).data.id);
    const list = await visitsRoute.GET(get("/api/v1/visits?view=by-tutor"), ctx({}));
    expect((await list.json()).data[0]).toMatchObject({ tutorId: ID.T1, visitedStudents: 1 });
  });
  it("monitoring/:tab meta (columns, asOf); noma'lum tab 404", async () => {
    current = actors.leadership as unknown as HttpActor;
    const r = await monitoringRoute.GET(get("/api/v1/monitoring/visits?sort=-visits.monthly"), ctx({ tab: "visits" }));
    const b = await r.json();
    expect(r.status).toBe(200);
    expect(b.meta).toMatchObject({ tab: "visits", asOf: "2026-12-09", total: 2 });
    expect(b.meta.columns.map((c: { key: string }) => c.key)).toEqual(["visits.coverage_pct", "visits.monthly"]);
    expect(b.data[0].tutorId).toBe(ID.T2);
    expect((await monitoringRoute.GET(get("/api/v1/monitoring/xyz"), ctx({ tab: "xyz" }))).status).toBe(404);
  });
  it("health: liveness va readiness", async () => {
    const live = await healthRoute.GET(get("/api/health"), ctx({}));
    expect((await live.json()).data.status).toBe("ok");
    const ready = await healthRoute.GET(get("/api/health?ready=1"), ctx({}));
    expect(ready.status).toBe(200);
    expect((await ready.json()).data).toMatchObject({ status: "ok", db: "ok" });
  });
});
