/** D-129 · `POST /api/v1/kpi/submissions/:id/entries` — dalilga yozuv (sarlavha 3–150*, izoh, sana) qo'shish. Faqat o'z draft/returned dalili. */
import { apiRoute, created } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { readJson } from "@/server/http/validation";
import { createEntry } from "@/server/kpi";

export const dynamic = "force-dynamic";

export const POST = apiRoute<{ id: string }>(async ({ req, params, actor, requestId }) => {
  const body = (await readJson(req, { maxBytes: 16 * 1024 })) as Record<string, unknown> | null;
  return created(await createEntry(actor, params.id, { title: body?.title, note: body?.note, eventDate: body?.eventDate }, requestMeta(req, requestId)));
});
