/** `GET /api/v1/kpi/submissions?periodId` (tyutor: o'z dalillari), `POST` — qoralama yaratish/yangilash (K1). */
import { apiRoute, created, ok, parseBody } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { getMyKpi, SaveDraftInput, saveDraft } from "@/server/kpi";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => ok(await getMyKpi(actor, url.searchParams.get("periodId"))));

export const POST = apiRoute(async ({ req, actor, requestId }) => created(await saveDraft(actor, await parseBody(req, SaveDraftInput), requestMeta(req, requestId))));
