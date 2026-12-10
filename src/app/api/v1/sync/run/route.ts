/**
 * `POST /api/v1/sync/run` `{resource, mode}` → 202 `{data:{jobId, deduped}}` (I-41).
 * Sinxron so'rov ichida bajarilmaydi (BRIEF 2) — faqat navbatga; worker B1 handleri bilan limitator orqali bajaradi.
 */
import { apiRoute, json, parseBody } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { enqueueManualSync, RunSyncInput } from "@/server/org";

export const dynamic = "force-dynamic";

export const POST = apiRoute(async ({ req, actor, requestId }) => {
  const r = await enqueueManualSync(actor, await parseBody(req, RunSyncInput), requestMeta(req, requestId));
  return json({ data: r }, { status: 202 });
});
