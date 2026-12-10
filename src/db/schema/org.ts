/** B1 — tashkiliy tuzilma (HEMIS keshi): departments, groups, classifiers. ARCHITECTURE §6 #1–3. */
import { boolean, check, index, integer, pgTable, primaryKey, text, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
import { hemisCache, i18n, inList, pk, timestamps } from "./_shared";

export const DEPARTMENT_KINDS = ["university", "faculty", "chair", "section", "other"] as const;
export type DepartmentKind = (typeof DEPARTMENT_KINDS)[number];

/** HEMIS bo'linmalari. Fakultet FK hamma joyda `faculty_id → departments.id`. */
export const departments = pgTable(
  "departments",
  {
    id: pk(),
    ...hemisCache(),
    parentId: uuid("parent_id").references((): AnyPgColumn => departments.id, { onDelete: "set null" }),
    kind: text("kind").notNull().default("other"),
    structureTypeCode: text("structure_type_code"),
    name: i18n("name").notNull(),
    code: text("code"),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    check("departments_kind_chk", inList(t.kind, DEPARTMENT_KINDS)),
    index("departments_parent_idx").on(t.parentId),
    index("departments_kind_idx").on(t.kind),
  ],
);

/** Akademik guruhlar. */
export const groups = pgTable(
  "groups",
  {
    id: pk(),
    ...hemisCache(),
    facultyId: uuid("faculty_id").references(() => departments.id, { onDelete: "set null" }),
    specialtyCode: text("specialty_code"),
    specialtyName: text("specialty_name"),
    name: text("name").notNull(),
    levelCode: text("level_code"),
    educationFormCode: text("education_form_code"),
    educationTypeCode: text("education_type_code"),
    educationLangCode: text("education_lang_code"),
    curriculumHemisId: integer("curriculum_hemis_id"),
    ...timestamps,
  },
  (t) => [index("groups_faculty_idx").on(t.facultyId), index("groups_level_idx").on(t.levelCode)],
);

/** HEMIS klassifikatorlari (`classifier-list`): PK(classifier, code). */
export const classifiers = pgTable(
  "classifiers",
  {
    classifier: text("classifier").notNull(),
    code: text("code").notNull(),
    name: i18n("name").notNull(),
    ...timestamps,
  },
  (t) => [primaryKey({ name: "classifiers_pk", columns: [t.classifier, t.code] })],
);
