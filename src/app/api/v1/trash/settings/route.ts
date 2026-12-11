/** D-128 · `GET|PUT /api/v1/trash/settings {autoPurge, days}` — avtomatik tozalash (standart o'chiq); PUT — faqat superadmin, audit. */
import { apiRoute, ok } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { getTrashSettings, saveTrashSettings } from "@/server/trash";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async () => ok(await getTrashSettings()));

export const PUT = apiRoute(async ({ req, actor, requestId }) => ok(await saveTrashSettings(actor, await req.json().catch(() => null), requestMeta(req, requestId))));
