/**
 * D-126 · Ota-ona aloqa jurnali — ruxsat qoidalari (sof funksiyalar, DB'siz, unit test qilinadi).
 *  - Yozish: faqat tyutor (`visits.create` — maydon ishi ruxsati, faqat tyutor roli) va talaba unga HOZIR biriktirilgan.
 *  - Tahrir/o'chirish: faqat muallif tyutor, yozilganidan 7 kun ichida.
 *  - O'qish: talaba scope'i (`students.read`): global; fakultet (talaba fakulteti); tyutor — o'z talabasi yoki o'z yozuvi.
 *  - Telefon: `students.read_sensitive` scope'i (global; fakultet; tyutor — o'z talabasi) + har ko'rish audit.
 */
import { hasPermission, resolveScope, type RbacContext } from "../rbac";

export const CONTACT_EDIT_WINDOW_MS = 7 * 24 * 3600_000;

export type ContactSubject = { facultyId: string | null; assignedToActor: boolean; authorTutorId?: string | null };

export function canCreateContact(actor: RbacContext): boolean {
  return hasPermission(actor, "visits.create") && !!actor.tutorId;
}

export function canReadContacts(actor: RbacContext, s: ContactSubject): boolean {
  const sc = resolveScope(actor, "students.read");
  if (sc.kind === "all") return true;
  if (sc.kind === "none") return false;
  if (sc.self && actor.tutorId && (s.assignedToActor || s.authorTutorId === actor.tutorId)) return true;
  return !!s.facultyId && sc.facultyIds.includes(s.facultyId);
}

export function canViewContactPhone(actor: RbacContext, s: ContactSubject): boolean {
  if (!hasPermission(actor, "students.read_sensitive")) return false;
  const sc = resolveScope(actor, "students.read_sensitive");
  if (sc.kind === "all") return true;
  if (sc.kind === "none") return false;
  if (sc.self && actor.tutorId && s.assignedToActor) return true;
  return !!s.facultyId && sc.facultyIds.includes(s.facultyId);
}

export function canEditContact(actor: RbacContext, entry: { tutorId: string; createdAt: Date }, now = new Date()): boolean {
  return canCreateContact(actor) && entry.tutorId === actor.tutorId && now.getTime() - entry.createdAt.getTime() <= CONTACT_EDIT_WINDOW_MS;
}

/** Telefonni maskalash: oxirgi 2 raqam ko'rinadi. */
export function maskPhone(p: string | null | undefined): string | null {
  if (!p) return null;
  const d = p.replace(/\D/g, "");
  if (d.length < 4) return "••";
  return `+${d.slice(0, 3)} •• ••• •• ${d.slice(-2)}`;
}
