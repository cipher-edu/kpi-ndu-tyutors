/**
 * GET /api/auth/hemis/{employee|student}/callback?code&state — HEMIS OAuth client'dagi redirect_uri (§0):
 *   prod: https://<ERP_DOMEN>/api/auth/hemis/employee/callback · dev: http://127.0.0.1:3200/api/auth/hemis/employee/callback
 */
import { oauthCallback } from "@/server/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request, ctx: { params: Promise<{ portal: string }> }): Promise<Response> {
  const { portal } = await ctx.params;
  return oauthCallback(req, portal);
}
