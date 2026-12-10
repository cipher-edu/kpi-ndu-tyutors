/** `GET /api/v1/files/:id` — dalil fayli (scope zanjiri files → evidence → submission → tutor), `attachment`, `nosniff`. */
import { apiRoute } from "@/server/http";
import { assertFileAccess, readStoredFile } from "@/server/kpi";

export const dynamic = "force-dynamic";

export const GET = apiRoute<{ id: string }>(async ({ params, actor }) => {
  const f = await assertFileAccess(actor, params.id);
  const buf = await readStoredFile(f);
  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": f.mime,
      "Content-Length": String(buf.length),
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.originalName)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store, private",
    },
  });
});
