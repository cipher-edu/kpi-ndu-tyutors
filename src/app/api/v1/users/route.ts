/** `GET /api/v1/users` (`users.read`), `POST /api/v1/users` (`users.manage`). */
import { apiRoute, created, list, parseBody, parseListQuery } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { createUser, CreateUserInput, listUsers, USER_LIST_OPTIONS } from "@/server/org";

export const dynamic = "force-dynamic";

export const GET = apiRoute(async ({ url, actor }) => {
  const q = parseListQuery(url.searchParams, USER_LIST_OPTIONS);
  const { items, total } = await listUsers(actor, q);
  return list(items, { page: q.page, size: q.size, total });
});

export const POST = apiRoute(async ({ req, actor, requestId }) =>
  created(await createUser(actor, await parseBody(req, CreateUserInput), requestMeta(req, requestId))),
);
