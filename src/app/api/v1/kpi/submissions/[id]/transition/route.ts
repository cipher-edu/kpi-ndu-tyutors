/** `POST /api/v1/kpi/submissions/:id/transition` — `{action, version, comment?, score?, approvedQuantity?, confirm?}` (§8.1). */
import { apiRoute, ok, parseBody } from "@/server/http";
import { assertUuid, requestMeta } from "@/server/http/service";
import { TransitionInput, transitionSubmission } from "@/server/kpi";

export const dynamic = "force-dynamic";

export const POST = apiRoute<{ id: string }>(async ({ req, params, actor, requestId }) =>
  ok(await transitionSubmission(actor, assertUuid(params.id), await parseBody(req, TransitionInput), requestMeta(req, requestId))),
);
