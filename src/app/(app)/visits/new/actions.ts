"use server";
/**
 * `/visits/new` — tashrif kiritish (Server Action, D-94 / W1-F2-07). Servis: `createVisit` (ruxsat, biriktirish, 30 kun/kelajak tekshiruvi, audit).
 * Takroriy yuborish (2× bosish, tarmoq qayta urinishi): forma `clientRequestId` yuboradi → DB UNIQUE(`tutor_id`, `client_request_id`)
 * (D-94, migratsiya 0006) — takror so'rov mavjud yozuvni oladi, jarayonlar/qayta ishga tushirishdan qat'i nazar bitta yozuv.
 */
import { revalidatePath } from "next/cache";
import { getRequestInfo, requireUser } from "@/server/auth";
import { coerceAppError } from "@/server/http/errors";
import { createVisit, CreateVisitInput } from "@/server/visits";
import { fieldErrors, formHousehold, formLivingCheck, formNum, formStr, formVisitedAt } from "@/components/visits/formData.server";

export type VisitFormState = { ok: boolean; message: string; fields?: Record<string, string>; id?: string; at: number } | null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function createVisitAction(_prev: VisitFormState, form: FormData): Promise<VisitFormState> {
  try {
    const actor = await requireUser();
    const lat = formNum(form.get("geoLat"));
    const lng = formNum(form.get("geoLng"));
    const acc = formNum(form.get("geoAccuracyM"));
    const rid = String(form.get("clientRequestId") ?? "");
    const takenAt = formStr(form.get("geoTakenAt"));
    const parsed = CreateVisitInput.safeParse({
      studentId: String(form.get("studentId") ?? ""),
      visitedAt: formVisitedAt(form),
      kind: String(form.get("kind") ?? ""),
      // D-118: faqat GPS fix (yashirin maydonlar, klient `watchPosition` dan to'ldiradi); tekshiruv — servis `checkVisitGeo`.
      geo: lat !== null && lng !== null && acc !== null && takenAt ? { lat, lng, accuracyM: acc, takenAt } : null,
      result: formStr(form.get("result")),
      note: formStr(form.get("note")),
      clientRequestId: UUID.test(rid) ? rid : undefined,
      livingCheck: formLivingCheck(form),
      // D-120: xonadon tashrifi — boshqa talabalar (har biriga alohida qator, umumiy household_id).
      household: formHousehold(form),
    });
    if (!parsed.success) return { ok: false, message: "Formani tekshiring", fields: fieldErrors(parsed.error.issues), at: Date.now() };
    const v = await createVisit(actor, parsed.data, await getRequestInfo());
    revalidatePath("/visits");
    const n = parsed.data.household?.length ?? 0;
    return { ok: true, message: n ? `Xonadon tashrifi saqlandi: ${v.studentName} va yana ${n} talaba` : `Tashrif saqlandi: ${v.studentName}`, id: v.id, at: Date.now() };
  } catch (e) {
    const a = coerceAppError(e);
    if (a) return { ok: false, message: a.message, fields: a.fields, at: Date.now() };
    return { ok: false, message: "Saqlab bo'lmadi. Qayta urinib ko'ring.", at: Date.now() };
  }
}
