/** E2E yordamchilari: dev-login, superadmin orqali ma'lumot topish, konsol xatolarini yig'ish. Hech narsa yozmaydi. */
import { readFileSync } from "node:fs";
import { expect, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";

export const BASE = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3200";
/** Dev server HEMIS sinxroni paytida sekin javob berishi mumkin. */
export const API_TIMEOUT = 180_000;

/** Token: `E2E_DEV_TOKEN` yoki `E2E_DEV_TOKEN_FILE` (qiymat hech qayerga chiqarilmaydi). */
export function devToken(): string | null {
  if (process.env.E2E_DEV_TOKEN) return process.env.E2E_DEV_TOKEN.trim();
  const f = process.env.E2E_DEV_TOKEN_FILE;
  if (!f) return null;
  try {
    return readFileSync(f, "utf8").trim() || null;
  } catch {
    return null;
  }
}

export type LoginParams = { role: "superadmin" | "dean" | "tutor" | "leadership"; faculty?: string; tutor?: string };

type LoginData = { userId: string; role: string; facultyId: string | null; tutorId: string | null; redirect: string };

/** Kontekst cookie jar'iga sessiya o'rnatadi (`context.request` cookie'larni brauzer bilan bo'lishadi). */
export async function loginAs(ctx: BrowserContext | APIRequestContext, p: LoginParams): Promise<LoginData> {
  const token = devToken();
  if (!token) throw new Error("E2E_DEV_TOKEN / E2E_DEV_TOKEN_FILE berilmagan");
  const req = "request" in ctx ? ctx.request : ctx;
  const q = new URLSearchParams({ role: p.role });
  if (p.faculty) q.set("faculty", p.faculty);
  if (p.tutor) q.set("tutor", p.tutor);
  const res = await req.get(`${BASE}/api/dev/login-as?${q}`, { headers: { "x-dev-token": token, Origin: BASE }, timeout: API_TIMEOUT });
  expect(res.status(), `dev login ${p.role}`).toBe(200);
  return ((await res.json()) as { data: LoginData }).data;
}

export type TutorRow = { id: string; userId: string | null; facultyId: string | null; active: boolean; studentCount: number };
export type StudentRow = { id: string; facultyId: string | null; tutorId: string | null };

export type Fixture = {
  facultyA: string;
  facultyB: string;
  /** facultyA'dagi faol, talabali tyutor (imkon qadar ERP hisobi bor — dev user yaratilmasin) */
  tutorA: TutorRow;
  /** facultyB'dagi tyutor (dekan A uchun begona) */
  tutorB: TutorRow;
  /** tutorA'ning talabasi */
  studentOfA: StudentRow;
  /** facultyB talabasi (dekan A va tutorA uchun begona) */
  studentB: StudentRow;
};

async function getJson<T>(req: APIRequestContext, path: string): Promise<T> {
  const r = await req.get(`${BASE}${path}`, { timeout: API_TIMEOUT });
  expect(r.status(), path).toBe(200);
  return (await r.json()) as T;
}

/** Superadmin sessiyasi bilan (alohida API kontekst) sinov ma'lumotlarini real bazadan tanlaydi. */
export async function discover(req: APIRequestContext): Promise<Fixture> {
  await loginAs(req, { role: "superadmin" });
  const tutors = (await getJson<{ data: TutorRow[] }>(req, "/api/v1/tutors?size=200&filter[active]=true")).data.filter(
    (t) => t.active && t.facultyId && t.studentCount > 0,
  );
  // ERP hisobi bor tyutor afzal (dev-login yangi `dev:` user yaratmasin).
  const tutorA = tutors.find((t) => t.userId) ?? tutors[0];
  if (!tutorA) throw new Error("Talabali faol tyutor topilmadi");
  const tutorB = tutors.find((t) => t.facultyId !== tutorA.facultyId);
  if (!tutorB) throw new Error("Ikkinchi fakultet tyutori topilmadi");
  const sa = (await getJson<{ data: StudentRow[] }>(req, `/api/v1/tutors/${tutorA.id}/students?size=5`)).data;
  const sb = (await getJson<{ data: StudentRow[] }>(req, `/api/v1/tutors/${tutorB.id}/students?size=5`)).data;
  if (!sa[0] || !sb[0]) throw new Error("Tyutor talabalari topilmadi");
  const studentB = sb.find((s) => s.facultyId && s.facultyId !== tutorA.facultyId) ?? sb[0];
  return { facultyA: tutorA.facultyId!, facultyB: tutorB.facultyId!, tutorA, tutorB, studentOfA: sa[0], studentB };
}

/** Konsol xatolari va sahifa istisnolari (dev shovqini — HMR/React DevTools — chiqarib tashlanadi). */
export function trackConsole(page: Page): string[] {
  const errors: string[] = [];
  const noise = [/Download the React DevTools/i, /\[HMR\]/, /\[Fast Refresh\]/, /favicon\.ico/];
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (noise.some((re) => re.test(t))) return;
    errors.push(`${page.url()} :: ${t.slice(0, 400)}`);
  });
  page.on("pageerror", (e) => errors.push(`${page.url()} :: pageerror ${e.message.slice(0, 400)}`));
  return errors;
}

/** Sahifa 200 bilan ochiladi, xato chegarasi ko'rinmaydi. */
export async function openOk(page: Page, path: string): Promise<void> {
  const res = await page.goto(path, { waitUntil: "domcontentloaded" });
  expect(res, path).not.toBeNull();
  expect(res!.status(), `${path} status`).toBe(200);
  await expectNoErrorBoundary(page, path);
}

/** Sahifada xato chegarasi (global-error / dev overlay matni) yo'q. */
export async function expectNoErrorBoundary(page: Page, path: string): Promise<void> {
  await expect(page.getByText(/Unhandled Runtime Error|Application error|Internal Server Error/i), `${path} xato chegarasi`).toHaveCount(0);
}

/** `notFound()` belgisi: HTTP 404 YOKI (loading.tsx oqimi sabab status 200 bo'lsa) RSC'dagi `NEXT_HTTP_ERROR_FALLBACK;404`. */
export const NOT_FOUND_MARK = "NEXT_HTTP_ERROR_FALLBACK;404";

/** Sahifa "topilmadi" holatini beradi (scope). HTTP statusni qaytaradi — I-W401 kuzatuvi uchun. */
export async function expectNotFound(page: Page, path: string): Promise<number> {
  const res = await page.goto(path, { waitUntil: "domcontentloaded" });
  expect(res, path).not.toBeNull();
  const status = res!.status();
  if (status === 404) return status;
  expect(status, `${path} status`).toBe(200);
  const html = await res!.text();
  expect(html.includes(NOT_FOUND_MARK), `${path}: notFound() belgisi yo'q — scope buzilgan bo'lishi mumkin`).toBe(true);
  return status;
}

/** Sidebar menyusidagi barcha ichki havolalar (takrorsiz). */
export async function navLinks(page: Page): Promise<string[]> {
  const hrefs = await page.locator("nav.te-nav a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
  return [...new Set(hrefs.filter((h) => h.startsWith("/")))];
}
