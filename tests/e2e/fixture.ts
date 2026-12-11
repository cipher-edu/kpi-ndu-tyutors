/** Worker-darajasidagi fixture: superadmin orqali bir marta real ma'lumot tanlanadi. */
import { test as base, request } from "@playwright/test";
import { API_TIMEOUT, BASE, devToken, discover, type Fixture } from "./helpers";

export const test = base.extend<object, { data: Fixture }>({
  data: [
    async ({}, use) => {
      const req = await request.newContext({ baseURL: BASE, timeout: API_TIMEOUT });
      try {
        await use(await discover(req));
      } finally {
        await req.dispose();
      }
    },
    { scope: "worker", timeout: 600_000 },
  ],
});

export { expect } from "@playwright/test";

/** Token bo'lmasa butun to'plam o'tkazib yuboriladi (CI'da dev server/token yo'q). */
export const skipWithoutToken = () => test.skip(!devToken(), "E2E_DEV_TOKEN(_FILE) berilmagan");
