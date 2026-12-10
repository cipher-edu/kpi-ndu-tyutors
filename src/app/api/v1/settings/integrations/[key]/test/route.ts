/** `POST /api/v1/settings/integrations/:key/test` → `{data: IntegrationDto}` (`integrations.read`; HEMIS — limitator orqali, 15 daq kesh). */
import { apiRoute, ok } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { testIntegration } from "@/server/settings/write";

export const dynamic = "force-dynamic";

export const POST = apiRoute<{ key: string }>(async ({ req, params, actor, requestId }) => ok(await testIntegration(actor, params.key, requestMeta(req, requestId))));
