/** B1 — tashriflar va ijtimoiy faollik arizalari. ARCHITECTURE §6 #18–19. */
import { boolean, check, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { geo, inList, pk, score, timestamps, tstz, editable } from "./_shared";
import { tutors } from "./people";
import { students } from "./students";

export const VISIT_KINDS = ["home", "dorm", "rent", "online", "other"] as const;
export const VISIT_SOURCES = ["erp", "hemis"] as const;
export const VISIT_PUSH_STATUSES = ["pending", "sent", "failed", "skipped"] as const;

/** Tashriflar. Asosiy manba — ERP; HEMIS'dagilar `source='hemis'` bilan import qilinadi. */
export const visits = pgTable(
  "visits",
  {
    id: pk(),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutors.id, { onDelete: "restrict" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    visitedAt: tstz("visited_at").notNull(),
    kind: text("kind").notNull(),
    geoLat: geo("geo_lat"),
    geoLng: geo("geo_lng"),
    geoAccuracyM: integer("geo_accuracy_m"),
    note: text("note"),
    result: text("result"),
    source: text("source").notNull().default("erp"),
    hemisVisitId: integer("hemis_visit_id").unique(),
    hemisPushStatus: text("hemis_push_status"),
    editable: boolean("editable").notNull().default(true),
    ...editable,
  },
  (t) => [
    check("visits_kind_chk", inList(t.kind, VISIT_KINDS)),
    check("visits_source_chk", inList(t.source, VISIT_SOURCES)),
    check(
      "visits_push_status_chk",
      sql`${t.hemisPushStatus} is null or ${inList(t.hemisPushStatus, VISIT_PUSH_STATUSES)}`,
    ),
    index("visits_tutor_at_idx").on(t.tutorId, t.visitedAt),
    index("visits_student_at_idx").on(t.studentId, t.visitedAt),
  ],
);

/** Ijtimoiy faollik arizalari (HEMIS `/v1/tutor/social-activity/*`), arizalar monitoringi uchun. */
export const socialApplications = pgTable(
  "social_applications",
  {
    id: pk(),
    hemisId: integer("hemis_id").notNull().unique(),
    studentId: uuid("student_id").references(() => students.id, { onDelete: "set null" }),
    tutorId: uuid("tutor_id").references(() => tutors.id, { onDelete: "set null" }),
    directionCode: text("direction_code"),
    status: text("status").notNull(),
    submittedAt: tstz("submitted_at"),
    evaluatedAt: tstz("evaluated_at"),
    score: score("score"),
    syncedAt: tstz("synced_at"),
    ...timestamps,
  },
  (t) => [
    index("social_applications_tutor_idx").on(t.tutorId, t.status),
    index("social_applications_student_idx").on(t.studentId),
  ],
);
