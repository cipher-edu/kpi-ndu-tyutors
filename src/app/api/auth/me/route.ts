/** GET /api/auth/me — `{user, roles[], scopes[], permissions[], tutorId?}` (token yo'q). */
import { me } from "@/server/auth";
import { route } from "@/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const GET = route(({ req }) => me(req));
