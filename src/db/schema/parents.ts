/**
 * D-126 · Ota-ona bilan aloqa jurnali (talaba bo'yicha). Tyutor yozadi (o'ziga biriktirilgan talaba), ko'rish — talaba scope'i
 * (`students.read`). Aloqa telefoni (ixtiyoriy) — secret-box (`phone_enc`), ko'rish `students.read_sensitive` + audit.
 * KPI: `parents.contacts_count` — davrdagi yozuvlar soni (501-son nizom VI.a "Ota-onalar bilan aloqa…" mezoni uchun).
 */
import { check, date, index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { editable, inList, pk } from "./_shared";
import { tutors } from "./people";
import { students } from "./students";

export const PARENT_CONTACT_KINDS = ["call", "meeting", "parents_meeting", "message", "online"] as const;
export type ParentContactKind = (typeof PARENT_CONTACT_KINDS)[number];
export const PARENT_CONTACT_WITH = ["father", "mother", "guardian"] as const;
export type ParentContactWith = (typeof PARENT_CONTACT_WITH)[number];

export const parentContacts = pgTable(
  "parent_contacts",
  {
    id: pk(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutors.id, { onDelete: "restrict" }),
    kind: text("kind").notNull(),
    contactedOn: date("contacted_on").notNull(),
    contactWith: text("contact_with").notNull(),
    topic: text("topic").notNull(),
    result: text("result"),
    nextStep: text("next_step"),
    phoneEnc: text("phone_enc"),
    createdBy: uuid("created_by"),
    /** D-128: savat — kim o'chirgan va sabab. */
    deletedBy: uuid("deleted_by"),
    deletedReason: text("deleted_reason"),
    ...editable,
  },
  (t) => [
    check("parent_contacts_kind_chk", inList(t.kind, PARENT_CONTACT_KINDS)),
    check("parent_contacts_with_chk", inList(t.contactWith, PARENT_CONTACT_WITH)),
    index("parent_contacts_student_idx").on(t.studentId, t.contactedOn),
    index("parent_contacts_tutor_idx").on(t.tutorId, t.contactedOn),
  ],
);
