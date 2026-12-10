/**
 * I-D01 (ichki): middleware login/maintenance redirect'ini APP_ORIGIN loopback bo'lganda shu yerga rewrite qiladi.
 * Next middleware adapteri `127.0.0.1` Location'ni `localhost`ga qayta yozadi; Node route javobiga tegmaydi.
 * GET ?to=login|maintenance&next=<nisbiy yo'l> → 307 `APP_ORIGIN/<to>?next=`. `next` — `safeNextPath` bilan tozalanadi.
 */
import { safeNextPath } from "@/server/auth/redirect";
import { appRedirectUrl, REDIRECT_TARGETS, type RedirectTarget } from "@/server/auth/constants";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(req: Request): Response {
  const q = new URL(req.url).searchParams;
  const to = q.get("to");
  const target: RedirectTarget = to === "maintenance" ? "maintenance" : "login";
  const url = appRedirectUrl(REDIRECT_TARGETS[target], req.url);
  if (target === "login") {
    const next = safeNextPath(q.get("next"), "");
    if (next && next !== "/") url.searchParams.set("next", next);
  }
  return new Response(null, { status: 307, headers: { Location: url.toString(), "Cache-Control": "no-store" } });
}
