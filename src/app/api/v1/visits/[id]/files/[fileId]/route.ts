/**
 * `GET /api/v1/visits/:id/files/:fileId` — ko'rish (tashrif scope + `students.read_sensitive`, audit `visit.photo.view`/`visit.act.view`).
 * `?inline=1` — faqat rasm/PDF uchun brauzerda ochish; aks holda `attachment`. `DELETE` — muallif, foto 24 soat / akt 7 kun.
 */
import { apiRoute, noContent } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { deleteVisitFile, readVisitFile } from "@/server/visits";

export const dynamic = "force-dynamic";
type P = { id: string; fileId: string };

const INLINE = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

export const GET = apiRoute<P>(async ({ req, url, params, actor, requestId }) => {
  const { file, buf } = await readVisitFile(actor, params.id, params.fileId, requestMeta(req, requestId));
  const inline = url.searchParams.get("inline") === "1" && INLINE.has(file.mime);
  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": file.mime,
      "Content-Length": String(buf.length),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.originalName)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store, private",
      // Fayl hech qachon skript sifatida bajarilmasin (PDF ko'ruvchi ham).
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
});

/** D-128: savatga (ixtiyoriy `?reason=`); tasdiqlangan/rad etilgan tashrif fayli — 409. */
export const DELETE = apiRoute<P>(async ({ req, url, params, actor, requestId }) => {
  await deleteVisitFile(actor, params.id, params.fileId, requestMeta(req, requestId), new Date(), url.searchParams.get("reason"));
  return noContent();
});
