/**
 * `GET /api/v1/dashboard/overview?faculty=&course=` — "Umumiy" tab (REAL, `overview-real.ts`): kartalar, grafiklar,
 * `reasons` (manbasiz bloklar) va `sources[]` (har manbaning oxirgi sinxroni). Dekan — fakultet scope'i majburiy.
 */
import { z } from "zod";
import { apiRoute, ok, parseInput, zId } from "@/server/http";
import { getRealOverview } from "@/server/monitoring";

export const dynamic = "force-dynamic";

const Query = z.object({ faculty: zId.optional(), course: z.string().trim().regex(/^\d{1,3}$/, "Kurs kodi noto'g'ri").optional() });

export const GET = apiRoute(async ({ url, actor }) => {
  const q = parseInput(Query, Object.fromEntries(url.searchParams));
  return ok(await getRealOverview(actor, { facultyId: q.faculty, course: q.course }));
});
