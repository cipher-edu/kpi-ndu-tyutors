/**
 * D-128 · `GET /api/v1/trash` — savat: `?kind=&deletedBy=&faculty=&from=YYYY-MM-DD&to=YYYY-MM-DD&page=&size=`.
 * Ko'rish doirasi: o'zi o'chirgan / o'ziga tegishli; superadmin va admin — hammasi.
 */
import { apiRoute, ok } from "@/server/http";
import { listTrash, parseTrashFilter } from "@/server/trash";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => ok(await listTrash(actor, parseTrashFilter(url.searchParams))));
