"use server";
/**
 * `/visits/new` — tashrif kiritish (Server Action, D-94 / W1-F2-07). Servis: `createVisit` (ruxsat, biriktirish, 30 kun/kelajak tekshiruvi, audit).
 * Takroriy yuborish (2× bosish, tarmoq qayta urinishi): forma `clientRequestId` yuboradi; bir xil kalit bilan kelgan so'rov
 * birinchi so'rovning natijasini oladi (jarayon ichidagi xarita, 10 daqiqa) → bitta yozuv. DB darajasidagi
 * UNIQUE(`tutor_id`, `client_request_id`) — D-94 migratsiyasi bilan (ISSUES I-QZ04 izohi).
 */
import { revalidatePath } from "next/cache";
import { getRequestInfo, requireUser } from "@/server/auth";
import { coerceAppError } from "@/server/http/errors";
import { createVisit, CreateVisitInput, type VisitDto } from "@/server/visits";

export type VisitFormState = { ok: boolean; message: string; fields?: Record<string, string>; id?: string; at: number } | null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCAL_DT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const TTL_MS = 10 * 60_000;
const inflight = new Map<string, { at: number; p: Promise<VisitDto> }>();

function once(key: string, run: () => Promise<VisitDto>): Promise<VisitDto> {
  const now = Date.now();
  for (const [k, v] of inflight) if (now - v.at > TTL_MS) inflight.delete(k);
  const hit = inflight.get(key);
  if (hit) return hit.p;
  const p = run();
  inflight.set(key, { at: now, p });
  // Xato bo'lsa kalit bo'shatiladi — tuzatilgan forma qayta yuborilishi mumkin.
  p.catch(() => inflight.delete(key));
  return p;
}

const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const str = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  return s ? s : null;
};

export async function createVisitAction(_prev: VisitFormState, form: FormData): Promise<VisitFormState> {
  try {
    const actor = await requireUser();
    const local = String(form.get("visitedAt") ?? "");
    const lat = num(form.get("geoLat"));
    const lng = num(form.get("geoLng"));
    const acc = num(form.get("geoAccuracyM"));
    const parsed = CreateVisitInput.safeParse({
      studentId: String(form.get("studentId") ?? ""),
      // Forma vaqti — Toshkent (UTC+5, yozgi vaqt yo'q).
      visitedAt: LOCAL_DT.test(local) ? `${local}:00+05:00` : local,
      kind: String(form.get("kind") ?? ""),
      geo: lat !== null && lng !== null ? { lat, lng, accuracyM: acc === null ? null : Math.round(acc) } : null,
      result: str(form.get("result")),
      note: str(form.get("note")),
    });
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const i of parsed.error.issues) {
        const k = String(i.path[0] ?? "form");
        fields[k] ??= k === "studentId" ? "Talabani tanlang" : k === "visitedAt" ? "Sana va vaqtni kiriting" : k === "kind" ? "Tashrif turini tanlang" : k === "geo" ? "Joylashuv noto'g'ri" : i.message;
      }
      return { ok: false, message: "Formani tekshiring", fields, at: Date.now() };
    }
    const rid = String(form.get("clientRequestId") ?? "");
    const info = await getRequestInfo();
    const run = () => createVisit(actor, parsed.data, info);
    const v = UUID.test(rid) && actor.tutorId ? await once(`${actor.tutorId}:${rid}`, run) : await run();
    revalidatePath("/visits");
    return { ok: true, message: `Tashrif saqlandi: ${v.studentName}`, id: v.id, at: Date.now() };
  } catch (e) {
    const a = coerceAppError(e);
    if (a) return { ok: false, message: a.message, fields: a.fields, at: Date.now() };
    return { ok: false, message: "Saqlab bo'lmadi. Qayta urinib ko'ring.", at: Date.now() };
  }
}
