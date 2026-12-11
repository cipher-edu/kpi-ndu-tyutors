/** Har rol: menyudagi barcha sahifalar 200 va konsol xatosiz. */
import { loginAs, navLinks, openOk, trackConsole, type LoginParams } from "./helpers";
import { expect, skipWithoutToken, test } from "./fixture";

skipWithoutToken();

const ROLES = ["superadmin", "leadership", "dean", "tutor"] as const;

for (const role of ROLES) {
  test(`${role}: menyu sahifalari 200, konsol xatosiz`, async ({ page, context, data }) => {
    const p: LoginParams =
      role === "dean" ? { role, faculty: data.facultyA } : role === "tutor" ? { role, tutor: data.tutorA.id } : { role };
    test.setTimeout(900_000);
    const me = await loginAs(context, p);
    const errors = trackConsole(page);
    await openOk(page, me.redirect);
    const links = await navLinks(page);
    expect(links.length, "menyu bo'sh emas").toBeGreaterThan(1);
    const failed: string[] = [];
    for (const href of links) {
      // Oldingi sahifa hali yuklanayotgan bo'lsa (oqim/RSC) navigatsiya ERR_ABORTED bo'lishi mumkin — bir marta qayta urinamiz.
      await page.waitForLoadState("load").catch(() => {});
      const res = await page
        .goto(href, { waitUntil: "domcontentloaded" })
        .catch((e: Error) => (/ERR_ABORTED/.test(e.message) ? page.goto(href, { waitUntil: "domcontentloaded" }) : Promise.reject(e)));
      const status = res?.status() ?? 0;
      if (status !== 200) failed.push(`${href} → ${status}`);
      if (await page.getByText(/Unhandled Runtime Error|Application error/i).count()) failed.push(`${href} → error boundary`);
    }
    expect(failed, `${role}: sahifa xatolari`).toEqual([]);
    expect(errors, `${role}: konsol xatolari`).toEqual([]);
  });
}
