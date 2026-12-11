/** D-126 · `PATCH` (muallif, 7 kun, `version`), `DELETE` (muallif, 7 kun). */
import { apiRoute, noContent, ok, readJson } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { deleteContact, updateContact } from "@/server/parents";

export const dynamic = "force-dynamic";
type P = { id: string };

export const PATCH = apiRoute<P>(async ({ req, params, actor, requestId }) => ok(await updateContact(actor, params.id, await readJson(req), requestMeta(req, requestId))));

/** D-128: savatga (ixtiyoriy `?reason=`); yakunlangan chorak — 409. */
export const DELETE = apiRoute<P>(async ({ req, url, params, actor, requestId }) => {
  await deleteContact(actor, params.id, requestMeta(req, requestId), new Date(), url.searchParams.get("reason"));
  return noContent();
});
