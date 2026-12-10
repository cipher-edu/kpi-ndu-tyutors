/** POST /api/auth/logout — sessiya o'chadi, cookie tozalanadi, tyutor HEMIS tokeni best-effort logout (§4.1). */
import { logout } from "@/server/auth";
import { route } from "@/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const POST = route(({ req }) => logout(req));
