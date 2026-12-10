/** `PUT /api/v1/settings/feature-flags/:key` `{enabled, version}` → `{data:{key, enabled, version, updatedAt}}` (409 — versiya mos emas). */
import { apiRoute, ok, parseBody } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { setFeatureFlag, SetFeatureFlagInput } from "@/server/settings/write";

export const dynamic = "force-dynamic";

export const PUT = apiRoute<{ key: string }>(async ({ req, params, actor, requestId }) =>
  ok(await setFeatureFlag(actor, params.key, await parseBody(req, SetFeatureFlagInput, { maxBytes: 1024 }), requestMeta(req, requestId))),
);
