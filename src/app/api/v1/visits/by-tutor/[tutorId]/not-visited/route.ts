/** `GET /api/v1/visits/by-tutor/:tutorId/not-visited?from&to` — oynada tashrif etilmagan talabalar. */
import { apiRoute, ok } from "@/server/http";
import { notVisitedStudents, parseWindow } from "@/server/visits";

export const dynamic = "force-dynamic";

export const GET = apiRoute<{ tutorId: string }>(async ({ url, params, actor }) =>
  ok(await notVisitedStudents(actor, params.tutorId, parseWindow(url.searchParams))),
);
