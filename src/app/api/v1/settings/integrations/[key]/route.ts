/**
 * `PUT /api/v1/settings/integrations/:key` `{secret}` | `{clientId}` → `{data: IntegrationDto}` (faqat superadmin, `integrations.manage`).
 * Sir faqat shifrlangan holda saqlanadi; javobda faqat `hint`.
 */
import { apiRoute, ok, parseBody } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { writeIntegration, WriteIntegrationInput } from "@/server/settings/write";

export const dynamic = "force-dynamic";

export const PUT = apiRoute<{ key: string }>(async ({ req, params, actor, requestId }) =>
  ok(await writeIntegration(actor, params.key, await parseBody(req, WriteIntegrationInput, { maxBytes: 8 * 1024 }), requestMeta(req, requestId))),
);
