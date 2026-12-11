/**
 * HEMIS mock server (B2, ARCHITECTURE §2/§3: port 3299). Faqat SINTETIK ma'lumot va SOXTA kalitlar.
 *
 * Ishga tushirish:  npx tsx tests/mocks/hemis/server.ts            (port: HEMIS_MOCK_PORT yoki 3299)
 * Testda:           const m = await startHemisMock({ port: 0 }); ... await m.close();
 *
 * Dev env (mock bilan):
 *   HEMIS_ALLOW_HTTP=1
 *   HEMIS_EMPLOYEE_PORTAL_URL=http://127.0.0.1:3299/employee
 *   HEMIS_STUDENT_PORTAL_URL=http://127.0.0.1:3299/student
 *   HEMIS_API_BASE_URL=http://127.0.0.1:3299/rest
 *   HEMIS_OAUTH_EMPLOYEE_CLIENT_ID=mock-employee-client   HEMIS_OAUTH_EMPLOYEE_CLIENT_SECRET=mock-employee-secret
 *   HEMIS_OAUTH_STUDENT_CLIENT_ID=mock-student-client     HEMIS_OAUTH_STUDENT_CLIENT_SECRET=mock-student-secret
 *   HEMIS_API_TOKEN=mock-api-token   HEMIS_UNIVERSITY_ID=999
 *
 * Endpointlar:
 *   OAuth (prefiks /employee yoki /student; prefiks'siz = employee):
 *     GET  /oauth/authorize?response_type=code&client_id&redirect_uri&state[&code_challenge&code_challenge_method=S256][&mock_user=<login>]
 *          → 302 redirect_uri?code&state  (`mock_deny=1` → ?error=access_denied)
 *     POST /oauth/access-token  (form-urlencoded: grant_type, client_id, client_secret, code, redirect_uri[, code_verifier])
 *          → {access_token, token_type, expires_in}  (scenario `wrap` → {data:{…}})
 *     GET  /oauth/api/user  (Bearer) → {id, uuid, type, name, login, picture, email, phone, university_id}
 *   Backend API (Bearer HEMIS_API_TOKEN), javob {success, error, data:{items, pagination}}:
 *     GET /rest/v1/data/{department-list, group-list, employee-list, student-list, version-info}
 *     (page, limit ≤ 200, student-list: _group, _department, updated_at_from)
 *   Tutor API (javob {ok, status_code, data|result, description}):
 *     POST /rest/ver1/tutor/auth/login {login,password} → data{token, refresh_token}
 *     POST /rest/ver1/tutor/auth/refresh-token {refresh_token};  POST /rest/ver1/tutor/auth/logout
 *     GET  /rest/ver1/tutor/profile/index → result{tutor, groups, statistics};  GET /rest/ver1/tutor/profile/groups
 *   Boshqaruv (faqat test):
 *     POST /__mock/scenario {mode, count?, retryAfter?}   GET /__mock/stats   POST /__mock/reset
 *
 * Haqiqiy HEMIS cheklovlari taqlid qilinadi:
 *   - Backend API: IP bo'yicha 10 so'rov / 1 s → 429 (Retry-After: 1).
 *   - auth/login: IP bo'yicha 10 xato / 10 daq, login bo'yicha 10 xato / 60 daq → 429 {ok:false, description:"CAPTCHA_REQUIRED"}.
 * Stsenariylar (mode): normal | rate_limit (har so'rov 429) | rate_limit_once (keyingi `count` ta so'rov 429)
 *   | captcha (tutor login → CAPTCHA_REQUIRED) | server_error (`count` ta 500) | wrap (OAuth javoblari {data:…}) | slow (`delayMs`).
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

// ------------------------------------------------------------------------------------------------
// Soxta kalitlar (faqat mock)
// ------------------------------------------------------------------------------------------------
export const MOCK = {
  universityId: 999,
  apiToken: "mock-api-token",
  clients: {
    employee: { id: "mock-employee-client", secret: "mock-employee-secret" },
    student: { id: "mock-student-client", secret: "mock-student-secret" },
  },
  /** Tyutor login/parol (soxta). */
  tutorPassword: "mock-tutor-pass",
} as const;

// ------------------------------------------------------------------------------------------------
// Sintetik ma'lumot (deterministik)
// ------------------------------------------------------------------------------------------------
const T0 = Date.UTC(2026, 8, 1) / 1000;

const departments = [
  { id: 1, name: "Navoiy davlat universiteti", code: "U", structureType: { code: "11", name: "Universitet" }, parent: null, active: true },
  { id: 10, name: "Pedagogika fakulteti", code: "F10", structureType: { code: "11", name: "Fakultet" }, parent: 1, active: true },
  { id: 20, name: "Filologiya fakulteti", code: "F20", structureType: { code: "11", name: "Fakultet" }, parent: 1, active: true },
  { id: 30, name: "Fizika-matematika fakulteti", code: "F30", structureType: { code: "11", name: "Fakultet" }, parent: 1, active: true },
];
const faculties = departments.filter((d) => d.parent === 1);

const groups = faculties.flatMap((f, fi) =>
  [1, 2].map((k) => ({
    id: 100 + fi * 10 + k,
    name: `${f.code}-${k}1`,
    department: { id: f.id, name: f.name },
    specialty: { id: 500 + fi, code: `6011${fi}00`, name: `Mutaxassislik ${fi + 1}` },
    educationLang: { code: "11", name: "O'zbek" },
    educationForm: { code: "11", name: "Kunduzgi" },
    educationType: { code: "11", name: "Bakalavr" },
    level: { code: "11", name: "1-kurs" },
  })),
);

/** Tyutorlar: employee + tutor_api. tutor01..tutor04, har biri 1–2 guruh. */
const tutors = [1, 2, 3, 4].map((n) => ({
  employeeId: 2000 + n,
  tutorId: 300 + n,
  login: `tutor0${n}`,
  fullName: `Tyutor Sintetik ${n}`,
  groupIds: n === 4 ? [] : [groups[(n - 1) * 2].id, groups[(n - 1) * 2 + 1].id],
  facultyId: faculties[Math.min(n - 1, 2)].id,
}));

const employees = [
  ...tutors.map((t) => ({
    id: t.employeeId,
    employee_id_number: `E${t.employeeId}`,
    full_name: t.fullName,
    short_name: t.fullName,
    gender: { code: n2g(t.employeeId), name: "" },
    department: { id: t.facultyId, name: faculties.find((f) => f.id === t.facultyId)!.name },
    staffPosition: { code: "40", name: "Tyutor" },
    employeeStatus: { code: "11", name: "Ishlamoqda" },
    hire_date: T0 - 86400 * 400,
    login: t.login,
    updated_at: T0,
  })),
  {
    id: 2100,
    employee_id_number: "E2100",
    full_name: "Admin Sintetik",
    short_name: "Admin Sintetik",
    gender: { code: "11", name: "" },
    department: { id: 1, name: departments[0].name },
    staffPosition: { code: "10", name: "Prorektor" },
    employeeStatus: { code: "11", name: "Ishlamoqda" },
    hire_date: T0 - 86400 * 900,
    login: "admin01",
    updated_at: T0,
  },
];
function n2g(n: number) {
  return n % 2 ? "11" : "12";
}

const students = groups.flatMap((g, gi) =>
  Array.from({ length: 10 }, (_, i) => {
    const id = 10000 + gi * 100 + i;
    return {
      id,
      student_id_number: `S${id}`,
      full_name: `Talaba Sintetik ${id}`,
      gender: { code: n2g(i), name: i % 2 ? "Erkak" : "Ayol" },
      year_of_birth: 2006 - (i % 3),
      year_of_enter: String(2026 - (i % 4)),
      group: { id: g.id, name: g.name },
      department: g.department,
      specialty: g.specialty,
      level: g.level,
      semester: { code: "11", name: "1-semestr" },
      educationForm: g.educationForm,
      educationType: g.educationType,
      paymentForm: { code: i % 3 ? "12" : "11", name: i % 3 ? "Kontrakt" : "Grant" },
      studentStatus: { code: "11", name: "O'qimoqda" },
      _student_living_status: ["11", "12", "13"][i % 3],
      _accommodation: ["11", "12", "13", "14"][i % 4],
      _social_category: i === 7 ? "12" : "10",
      avg_gpa: (2 + (i % 6) * 0.5).toFixed(2),
      roommate_count: i % 4,
      updated_at: T0 + gi * 3600 + i * 60,
    };
  }),
);

// ------------------------------------------------------------------------------------------------
// Holat
// ------------------------------------------------------------------------------------------------
type Mode = "normal" | "rate_limit" | "rate_limit_once" | "captcha" | "server_error" | "wrap" | "slow";

type State = {
  mode: Mode;
  count: number;
  retryAfter: number;
  delayMs: number;
  codes: Map<string, { portal: "employee" | "student"; login: string; redirectUri: string; challenge?: string; exp: number }>;
  oauthTokens: Map<string, { portal: "employee" | "student"; login: string }>;
  tutorTokens: Map<string, { login: string; exp: number }>;
  refreshTokens: Map<string, string>;
  backendHits: Map<string, number[]>;
  loginFailsIp: Map<string, number[]>;
  loginFailsLogin: Map<string, number[]>;
  stats: { total: number; byPath: Record<string, number>; status429: number; captcha: number; maxRps: number; starts: number[] };
};

function freshState(): State {
  return {
    mode: "normal",
    count: 0,
    retryAfter: 1,
    delayMs: 0,
    codes: new Map(),
    oauthTokens: new Map(),
    tutorTokens: new Map(),
    refreshTokens: new Map(),
    backendHits: new Map(),
    loginFailsIp: new Map(),
    loginFailsLogin: new Map(),
    stats: { total: 0, byPath: {}, status429: 0, captcha: 0, maxRps: 0, starts: [] },
  };
}

const tok = () => randomBytes(24).toString("base64url");
const MIN = 60_000;

function slide(map: Map<string, number[]>, key: string, windowMs: number, now: number): number[] {
  const arr = (map.get(key) ?? []).filter((t) => now - t < windowMs);
  map.set(key, arr);
  return arr;
}

// ------------------------------------------------------------------------------------------------
// HTTP yordamchilar
// ------------------------------------------------------------------------------------------------
function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const s = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(s), ...headers });
  res.end(s);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 1_000_000) break;
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readParams(req: IncomingMessage): Promise<Record<string, string>> {
  const raw = await readBody(req);
  const ct = req.headers["content-type"] ?? "";
  if (ct.includes("application/json")) {
    try {
      const j = JSON.parse(raw || "{}") as Record<string, unknown>;
      return Object.fromEntries(Object.entries(j).map(([k, v]) => [k, String(v ?? "")]));
    } catch {
      return {};
    }
  }
  return Object.fromEntries(new URLSearchParams(raw));
}

const bearer = (req: IncomingMessage) => /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? null;
const ipOf = (req: IncomingMessage) => req.socket.remoteAddress ?? "unknown";

function paginate<T>(items: T[], url: URL) {
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 20));
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const pageCount = Math.max(1, Math.ceil(items.length / limit));
  return {
    items: items.slice((page - 1) * limit, page * limit),
    pagination: { totalCount: items.length, pageSize: limit, pageCount, page },
  };
}

const tutorOk = (data: unknown, key: "data" | "result" = "data") => ({ ok: true, status_code: 200, [key]: data });
const tutorErr = (status: number, description: string) => ({ ok: false, status_code: status, description });

// ------------------------------------------------------------------------------------------------
// Server
// ------------------------------------------------------------------------------------------------
export type HemisMock = {
  server: Server;
  port: number;
  url: string;
  state: State;
  setScenario(mode: Mode, opts?: { count?: number; retryAfter?: number; delayMs?: number }): void;
  reset(): void;
  close(): Promise<void>;
};

export async function startHemisMock(opts: { port?: number; host?: string } = {}): Promise<HemisMock> {
  let st = freshState();

  const server = createServer(async (req, res) => {
    try {
      await handle(req, res);
    } catch {
      send(res, 500, { success: false, error: "mock internal error", data: null });
    }
  });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://mock");
    let path = url.pathname;
    const now = Date.now();

    // --- boshqaruv ---
    if (path === "/__mock/scenario" && req.method === "POST") {
      const p = await readParams(req);
      st.mode = (p.mode as Mode) || "normal";
      st.count = Number(p.count) || 0;
      st.retryAfter = Number(p.retryAfter) || 1;
      st.delayMs = Number(p.delayMs) || 0;
      return send(res, 200, { ok: true, mode: st.mode });
    }
    if (path === "/__mock/stats") return send(res, 200, { ...st.stats, starts: undefined, mode: st.mode });
    if (path === "/__mock/reset" && req.method === "POST") {
      st = freshState();
      return send(res, 200, { ok: true });
    }

    st.stats.total++;
    st.stats.byPath[path] = (st.stats.byPath[path] ?? 0) + 1;
    st.stats.starts.push(now);
    st.stats.starts = st.stats.starts.filter((t) => now - t < 1000);
    st.stats.maxRps = Math.max(st.stats.maxRps, st.stats.starts.length);

    if (st.mode === "slow" && st.delayMs) await new Promise((r) => setTimeout(r, st.delayMs));

    // --- umumiy stsenariy: 429 / 500 ---
    const forced429 = st.mode === "rate_limit" || (st.mode === "rate_limit_once" && st.count > 0);
    if (forced429) {
      if (st.mode === "rate_limit_once") st.count--;
      st.stats.status429++;
      return send(res, 429, { success: false, error: "Too Many Requests", data: null }, { "Retry-After": String(st.retryAfter) });
    }
    if (st.mode === "server_error" && st.count > 0) {
      st.count--;
      return send(res, 500, { success: false, error: "Internal Server Error", data: null });
    }

    // --- OAuth ---
    let portal: "employee" | "student" = "employee";
    const pm = /^\/(employee|student)(\/.*)$/.exec(path);
    if (pm) {
      portal = pm[1] as "employee" | "student";
      path = pm[2];
    }
    const client = MOCK.clients[portal];
    const wrap = (b: unknown) => (st.mode === "wrap" ? { data: b } : b);

    if (path === "/oauth/authorize" && req.method === "GET") {
      const q = url.searchParams;
      const redirectUri = q.get("redirect_uri") ?? "";
      if (q.get("response_type") !== "code" || q.get("client_id") !== client.id || !/^https?:\/\//.test(redirectUri)) {
        return send(res, 400, { error: "invalid_request" });
      }
      if (/^http:\/\/localhost[:/]/.test(redirectUri)) return send(res, 400, { error: "invalid_redirect_uri" }); // HEMIS localhost'ni rad etadi
      const back = new URL(redirectUri);
      if (q.get("state")) back.searchParams.set("state", q.get("state")!);
      if (q.get("mock_deny") === "1") {
        back.searchParams.set("error", "access_denied");
      } else {
        const code = tok();
        st.codes.set(code, {
          portal,
          login: q.get("mock_user") || (portal === "employee" ? "tutor01" : "S10000"),
          redirectUri,
          challenge: q.get("code_challenge") ?? undefined,
          exp: now + 5 * MIN,
        });
        back.searchParams.set("code", code);
      }
      res.writeHead(302, { Location: back.toString() });
      return res.end();
    }

    if (path === "/oauth/access-token" && req.method === "POST") {
      const p = await readParams(req);
      const c = st.codes.get(p.code ?? "");
      st.codes.delete(p.code ?? "");
      if (p.grant_type !== "authorization_code" || p.client_id !== client.id || p.client_secret !== client.secret) {
        return send(res, 401, { error: "invalid_client" });
      }
      if (!c || c.exp < now || c.portal !== portal || c.redirectUri !== p.redirect_uri) return send(res, 400, { error: "invalid_grant" });
      if (c.challenge) {
        const ch = createHash("sha256").update(p.code_verifier ?? "").digest("base64url");
        if (ch !== c.challenge) return send(res, 400, { error: "invalid_grant", error_description: "pkce" });
      }
      const access = tok();
      st.oauthTokens.set(access, { portal, login: c.login });
      return send(res, 200, wrap({ access_token: access, token_type: "Bearer", expires_in: 3600 }));
    }

    if (path === "/oauth/api/user" && req.method === "GET") {
      const t = st.oauthTokens.get(bearer(req) ?? "");
      if (!t) return send(res, 401, { error: "invalid_token" });
      if (t.portal === "employee") {
        const e = employees.find((x) => x.login === t.login);
        if (!e) return send(res, 200, wrap({ id: 9999, uuid: "00000000-0000-4000-8000-000000009999", type: "employee", name: "Begona", login: t.login, university_id: 1 }));
        return send(
          res,
          200,
          wrap({
            id: e.id,
            uuid: `00000000-0000-4000-8000-${String(e.id).padStart(12, "0")}`,
            type: "employee",
            name: e.full_name,
            login: e.login,
            picture: null,
            email: `${e.login}@example.test`,
            phone: "+998900000000",
            university_id: MOCK.universityId,
          }),
        );
      }
      const s = students.find((x) => x.student_id_number === t.login) ?? students[0];
      return send(
        res,
        200,
        wrap({
          id: s.id,
          uuid: `00000000-0000-4000-9000-${String(s.id).padStart(12, "0")}`,
          type: "student",
          name: s.full_name,
          login: s.student_id_number,
          picture: null,
          email: null,
          phone: null,
          university_id: MOCK.universityId,
          groups: [{ id: s.group.id, name: s.group.name }],
        }),
      );
    }

    // --- Backend API ---
    if (path.startsWith("/rest/v1/data/")) {
      const ip = ipOf(req);
      const hits = slide(st.backendHits, ip, 1000, now);
      hits.push(now);
      if (hits.length > 10) {
        st.stats.status429++;
        return send(res, 429, { success: false, error: "Too Many Requests", data: null }, { "Retry-After": "1" });
      }
      if (bearer(req) !== MOCK.apiToken) return send(res, 401, { success: false, error: "Unauthorized", data: null });
      const name = path.slice("/rest/v1/data/".length);
      const ok = (data: unknown) => send(res, 200, { success: true, error: null, data });
      switch (name) {
        case "version-info":
          return ok({ version: "mock-1", university: MOCK.universityId });
        case "department-list":
          return ok(paginate(departments, url));
        case "group-list":
          return ok(paginate(groups, url));
        case "employee-list":
          return ok(paginate(employees, url));
        case "student-list": {
          let list = students;
          const g = url.searchParams.get("_group");
          const d = url.searchParams.get("_department");
          const from = Number(url.searchParams.get("updated_at_from"));
          if (g) list = list.filter((s) => String(s.group.id) === g);
          if (d) list = list.filter((s) => String(s.department.id) === d);
          if (from) list = list.filter((s) => s.updated_at >= from);
          return ok(paginate(list, url));
        }
        default:
          return send(res, 404, { success: false, error: "Not found", data: null });
      }
    }

    // --- Tutor API ---
    if (path === "/rest/ver1/tutor/auth/login" && req.method === "POST") {
      const p = await readParams(req);
      const ip = ipOf(req);
      const login = (p.login ?? "").toLowerCase();
      const ipFails = slide(st.loginFailsIp, ip, 10 * MIN, now);
      const loginFails = slide(st.loginFailsLogin, login, 60 * MIN, now);
      if (st.mode === "captcha" || ipFails.length >= 10 || loginFails.length >= 10) {
        st.stats.captcha++;
        return send(res, 429, tutorErr(429, "CAPTCHA_REQUIRED"));
      }
      const t = tutors.find((x) => x.login === login);
      if (!t || p.password !== MOCK.tutorPassword) {
        ipFails.push(now);
        loginFails.push(now);
        return send(res, 401, tutorErr(401, "Login yoki parol noto'g'ri"));
      }
      const token = tok();
      const refresh = tok();
      st.tutorTokens.set(token, { login, exp: now + 2 * 24 * 60 * MIN });
      st.refreshTokens.set(refresh, login);
      return send(res, 200, tutorOk({ token, refresh_token: refresh }));
    }
    if (path === "/rest/ver1/tutor/auth/refresh-token" && req.method === "POST") {
      const p = await readParams(req);
      const login = st.refreshTokens.get(p.refresh_token ?? "");
      if (!login) return send(res, 401, tutorErr(401, "Invalid refresh token"));
      st.refreshTokens.delete(p.refresh_token);
      const token = tok();
      const refresh = tok();
      st.tutorTokens.set(token, { login, exp: now + 2 * 24 * 60 * MIN });
      st.refreshTokens.set(refresh, login);
      return send(res, 200, tutorOk({ token, refresh_token: refresh }));
    }
    if (path.startsWith("/rest/ver1/tutor/")) {
      const tt = st.tutorTokens.get(bearer(req) ?? "");
      if (!tt || tt.exp < now) return send(res, 401, tutorErr(401, "Unauthorized"));
      const t = tutors.find((x) => x.login === tt.login)!;
      const myGroups = groups
        .filter((g) => t.groupIds.includes(g.id))
        .map((g) => ({ id: g.id, name: g.name, department: g.department, education_lang: g.educationLang, education_type: g.educationType, education_form: g.educationForm }));
      if (path === "/rest/ver1/tutor/auth/logout" && req.method === "POST") {
        st.tutorTokens.delete(bearer(req)!);
        return send(res, 200, tutorOk(null));
      }
      if (path === "/rest/ver1/tutor/profile/index") {
        const total = students.filter((s) => t.groupIds.includes(s.group.id)).length;
        return send(
          res,
          200,
          tutorOk(
            {
              tutor: { id: t.tutorId, full_name: t.fullName, email: `${t.login}@example.test`, telephone: "+998900000000" },
              groups: myGroups,
              statistics: { total_students: total, active_students: total, groups_count: myGroups.length, current_year: "2026-2027 o'quv yili" },
            },
            "result",
          ),
        );
      }
      if (path === "/rest/ver1/tutor/profile/groups") return send(res, 200, tutorOk(myGroups, "result"));
      return send(res, 404, tutorErr(404, "Not found"));
    }

    return send(res, 404, { error: "not_found" });
  }

  const host = opts.host ?? "127.0.0.1";
  await new Promise<void>((resolve) => server.listen(opts.port ?? 3299, host, resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    server,
    port,
    url: `http://${host}:${port}`,
    get state() {
      return st;
    },
    setScenario(mode, o = {}) {
      st.mode = mode;
      st.count = o.count ?? 0;
      st.retryAfter = o.retryAfter ?? 1;
      st.delayMs = o.delayMs ?? 0;
    },
    reset() {
      st = freshState();
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

export const MOCK_DATA = { departments, groups, employees, students, tutors };

// CLI: npx tsx tests/mocks/hemis/server.ts
const isMain = (() => {
  try {
    return import.meta.url === `file://${process.argv[1]}`;
  } catch {
    return false;
  }
})();
if (isMain) {
  const port = Number(process.env.HEMIS_MOCK_PORT) || 3299;
  startHemisMock({ port }).then((m) => {
    console.log(`HEMIS mock: ${m.url} (OAuth: /employee/oauth/*, /student/oauth/*; API: /rest/*; boshqaruv: /__mock/*)`);
  });
}
