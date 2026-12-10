/** `GET /api/v1/kpi/submissions/:id` — o'z dalili yoki baholovchi scope'i (aks holda 404). */
import { apiRoute, ok } from "@/server/http";
import { getSubmission } from "@/server/kpi";

export const dynamic = "force-dynamic";

export const GET = apiRoute<{ id: string }>(async ({ params, actor }) => ok(await getSubmission(actor, params.id)));
