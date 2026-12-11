/**
 * D-129 · `PATCH /api/v1/kpi/submissions/:id/entries/:entryId` — yozuvni tahrirlash; `DELETE` (`?reason=`) — yozuv va fayllari savatga.
 * Faqat o'z draft/returned dalili; tasdiqlangan/rad etilgan yoki yakunlangan davr — 409 (D-128).
 */
import { apiRoute, noContent, ok } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { readJson } from "@/server/http/validation";
import { deleteEntry, updateEntry } from "@/server/kpi";

export const dynamic = "force-dynamic";

export const PATCH = apiRoute<{ id: string; entryId: string }>(async ({ req, params, actor, requestId }) => {
  const body = (await readJson(req, { maxBytes: 16 * 1024 })) as Record<string, unknown> | null;
  return ok(await updateEntry(actor, params.id, params.entryId, { title: body?.title, note: body?.note, eventDate: body?.eventDate }, requestMeta(req, requestId)));
});

export const DELETE = apiRoute<{ id: string; entryId: string }>(async ({ req, url, params, actor, requestId }) => {
  await deleteEntry(actor, params.id, params.entryId, url.searchParams.get("reason"), requestMeta(req, requestId));
  return noContent();
});
