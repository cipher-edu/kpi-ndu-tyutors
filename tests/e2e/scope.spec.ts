/** Scope: dekan — begona fakultet talabasi/tyutori 404; tyutor — begona talaba 404 (sahifa va API). */
import { API_TIMEOUT, BASE, expectNotFound, loginAs, openOk } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();

test("dekan: o'z fakulteti ochiladi, begona fakultet talabasi/tyutori → 404", async ({ page, context, data }) => {
  await loginAs(context, { role: "dean", faculty: data.facultyA });
  await openOk(page, `/tutors/${data.tutorA.id}`);
  await openOk(page, `/students/${data.studentOfA.id}`);
  await expectNotFound(page, `/tutors/${data.tutorB.id}`);
  await expectNotFound(page, `/students/${data.studentB.id}`);
  // API ham xuddi shunday
  expect((await context.request.get(`${BASE}/api/v1/students/${data.studentB.id}`, { timeout: API_TIMEOUT })).status()).toBe(404);
  expect((await context.request.get(`${BASE}/api/v1/tutors/${data.tutorB.id}`, { timeout: API_TIMEOUT })).status()).toBe(404);
  expect((await context.request.get(`${BASE}/api/v1/students/${data.studentB.id}/contact`, { timeout: API_TIMEOUT })).status()).toBe(404);
});

test("tyutor: o'z talabasi ochiladi, begona talaba → 404", async ({ page, context, data }) => {
  await loginAs(context, { role: "tutor", tutor: data.tutorA.id });
  await openOk(page, `/students/${data.studentOfA.id}`);
  await expectNotFound(page, `/students/${data.studentB.id}`);
  expect((await context.request.get(`${BASE}/api/v1/students/${data.studentB.id}`, { timeout: API_TIMEOUT })).status()).toBe(404);
  // Tyutor boshqa tyutor kartasini ko'rmaydi (404 yoki 403)
  expect([403, 404]).toContain((await context.request.get(`${BASE}/api/v1/tutors/${data.tutorB.id}`, { timeout: API_TIMEOUT })).status());
});

// S-W4-02 / I-W401: scope tekshiruvi [id] layout'ida (oqimdan oldin) → aniq HTTP 404. Talaba kartochkasi (scope ichida)
// ochilmaydi — u HEMIS attendance-list'ga so'rov yuboradi.
test("S-W4-02: begona talaba/tyutor sahifasi HTTP 404 (dekan, tyutor)", async ({ page, context, data }) => {
  await loginAs(context, { role: "dean", faculty: data.facultyA });
  await openOk(page, `/tutors/${data.tutorA.id}`);
  expect(await expectNotFound(page, `/tutors/${data.tutorB.id}`)).toBe(404);
  expect(await expectNotFound(page, `/students/${data.studentB.id}`)).toBe(404);
  expect(await expectNotFound(page, "/students/not-a-uuid")).toBe(404);
  expect(await expectNotFound(page, "/tutors/00000000-0000-4000-8000-000000000000")).toBe(404);
  await loginAs(context, { role: "tutor", tutor: data.tutorA.id });
  expect(await expectNotFound(page, `/students/${data.studentB.id}`)).toBe(404);
});

test("sessiyasiz: sahifa → login, API → 401; begona Origin bilan mutatsiya → 403", async ({ playwright }) => {
  const anon = await playwright.request.newContext({ baseURL: BASE, maxRedirects: 0, timeout: API_TIMEOUT });
  const r = await anon.get("/students");
  expect([302, 303, 307, 308, 200]).toContain(r.status());
  if (r.status() === 200) expect(r.url()).toContain("/login");
  else expect(r.headers()["location"] ?? "").toContain("/login");
  expect((await anon.get("/api/v1/students")).status()).toBe(401);
  // Origin tekshiruvi middleware'da sessiyadan OLDIN — hech narsa yozilmaydi.
  const csrf = await anon.post("/api/v1/visits", { headers: { Origin: "https://evil.example" }, data: {} });
  expect(csrf.status()).toBe(403);
  await anon.dispose();
});
