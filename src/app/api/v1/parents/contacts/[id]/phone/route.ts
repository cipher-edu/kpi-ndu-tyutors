/** D-126 · Aloqa telefonini ochish: `students.read_sensitive` scope + audit `parents.contact.phone.view`. Kesh yo'q. */
import { apiRoute, ok } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { revealContactPhone } from "@/server/parents";

export const dynamic = "force-dynamic";
type P = { id: string };

export const GET = apiRoute<P>(async ({ req, params, actor, requestId }) => ok(await revealContactPhone(actor, params.id, requestMeta(req, requestId))));
