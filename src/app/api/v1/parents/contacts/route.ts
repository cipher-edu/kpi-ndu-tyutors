/**
 * D-126 · Ota-ona aloqa jurnali: `GET ?student=<id>` (talaba scope'i) yoki `?tutor=<id>&from&to`, `POST` (tyutor, o'z talabasi).
 * Telefon javobda HECH QACHON qaytmaydi — faqat `hasPhone`; ochish: `GET /api/v1/parents/contacts/:id/phone` (audit).
 */
import { apiRoute, created, ok, readJson, ValidationError } from "@/server/http";
import { requestMeta } from "@/server/http/service";
import { createContact, listStudentContacts, listTutorContacts } from "@/server/parents";

export const dynamic = "force-dynamic";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const GET = apiRoute(async ({ url, actor }) => {
  const student = url.searchParams.get("student");
  const tutor = url.searchParams.get("tutor");
  if (student) return ok(await listStudentContacts(actor, student));
  if (tutor) {
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    return ok(await listTutorContacts(actor, tutor, from && to && DAY.test(from) && DAY.test(to) ? { from, to } : undefined));
  }
  throw new ValidationError("student yoki tutor parametri kerak", { student: "Majburiy" });
});

export const POST = apiRoute(async ({ req, actor, requestId }) => created(await createContact(actor, await readJson(req), requestMeta(req, requestId))));
