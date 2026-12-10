/** GET /api/auth/hemis/{employee|student}/start?next= — state + PKCE → 302 HEMIS /oauth/authorize (§4.1, §4.2). */
import { oauthStart } from "@/server/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request, ctx: { params: Promise<{ portal: string }> }): Promise<Response> {
  const { portal } = await ctx.params;
  return oauthStart(req, portal);
}
