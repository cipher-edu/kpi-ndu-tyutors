/** `GET /api/v1/kpi/rating?periodId&scope=total|A|B&facultyId&q` — server tartibi (§0.8), teng o'rinlar "=", n<10 → stats null. */
import { apiRoute, FeatureDisabledError, ForbiddenError, ok } from "@/server/http";
import { getRating } from "@/server/kpi";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => {
  const sp = url.searchParams;
  const s = sp.get("scope");
  const res = await getRating(actor, { periodId: sp.get("periodId"), scope: s === "A" || s === "B" ? s : "total", facultyId: sp.get("facultyId"), q: sp.get("q") });
  if (res.state === "forbidden") throw new ForbiddenError();
  if (res.state === "feature_off") throw new FeatureDisabledError("Bu funksiya hozircha o'chirilgan");
  return ok(res);
});
