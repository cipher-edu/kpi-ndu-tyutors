/**
 * K2 — anonim talaba so'rovnomalari (ARCHITECTURE §6 #54–#58; 501 VII / 656 1.3; D-37, D-64, D-105).
 * Anonimlik: `survey_ballots` ("kim" — faqat HMAC kalit + sana) ⟂ `survey_responses` ("nima" — ballot_id YO'Q, created_at YO'Q).
 * Yozuvlar faqat admin UI orqali yaratiladi (D-62d).
 */
import { sql } from "drizzle-orm";
import { check, date, index, integer, jsonb, numeric, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { inList, pk, timestamps, tstz, versioned } from "./_shared";
import { kpiPeriods } from "./kpi";
import { groups } from "./org";
import { tutors } from "./people";

export const SURVEY_STATUSES = ["draft", "open", "closed"] as const;
export type SurveyStatus = (typeof SURVEY_STATUSES)[number];
export const SURVEY_QUESTION_KINDS = ["likert5"] as const;

export const surveys = pgTable(
  "surveys",
  {
    id: pk(),
    title: text("title").notNull(),
    periodId: uuid("period_id").references(() => kpiPeriods.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("draft"),
    opensAt: date("opens_at"),
    closesAt: date("closes_at"),
    minResponses: integer("min_responses").notNull().default(5),
    minShare: numeric("min_share", { precision: 3, scale: 2, mode: "number" }).notNull().default(0.3),
    createdBy: uuid("created_by"),
    ...timestamps,
    ...versioned,
  },
  (t) => [
    check("surveys_status_chk", inList(t.status, SURVEY_STATUSES)),
    check("surveys_min_chk", sql`${t.minResponses} >= 1 and ${t.minShare} >= 0 and ${t.minShare} <= 1`),
    check("surveys_dates_chk", sql`${t.opensAt} is null or ${t.closesAt} is null or ${t.opensAt} <= ${t.closesAt}`),
  ],
);

export const surveyQuestions = pgTable(
  "survey_questions",
  {
    id: pk(),
    surveyId: uuid("survey_id")
      .notNull()
      .references(() => surveys.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    text: text("text").notNull(),
    kind: text("kind").notNull().default("likert5"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [check("survey_questions_kind_chk", inList(t.kind, SURVEY_QUESTION_KINDS)), uniqueIndex("survey_questions_code_uq").on(t.surveyId, t.code)],
);

/** Guruh havolasi: token faqat yaratilganda bir marta ko'rsatiladi, DB'da faqat HMAC (`token_hash`). `max_uses ≤ guruh hajmi`. */
export const surveyLinks = pgTable(
  "survey_links",
  {
    id: pk(),
    surveyId: uuid("survey_id")
      .notNull()
      .references(() => surveys.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "restrict" }),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutors.id, { onDelete: "restrict" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: date("expires_at"),
    maxUses: integer("max_uses").notNull(),
    usedCount: integer("used_count").notNull().default(0),
    revokedAt: tstz("revoked_at"),
    createdBy: uuid("created_by"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("survey_links_uses_chk", sql`${t.maxUses} >= 1 and ${t.usedCount} >= 0 and ${t.usedCount} <= ${t.maxUses}`),
    index("survey_links_survey_idx").on(t.surveyId, t.groupId),
  ],
);

/** "Kim": `HMAC(SURVEY_HMAC_KEY, survey_id + ":" + qurilma kaliti)` va sana — javob bilan bog'lanmaydi. */
export const surveyBallots = pgTable(
  "survey_ballots",
  {
    id: pk(),
    surveyId: uuid("survey_id")
      .notNull()
      .references(() => surveys.id, { onDelete: "cascade" }),
    voterKeyHash: text("voter_key_hash").notNull(),
    votedOn: date("voted_on").notNull(),
  },
  (t) => [uniqueIndex("survey_ballots_voter_uq").on(t.surveyId, t.voterKeyHash)],
);

/** "Nima": ballot_id YO'Q, created_at YO'Q; `bucket_date` — hafta boshi (dushanba). */
export const surveyResponses = pgTable(
  "survey_responses",
  {
    id: pk(),
    surveyId: uuid("survey_id")
      .notNull()
      .references(() => surveys.id, { onDelete: "cascade" }),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutors.id, { onDelete: "restrict" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "restrict" }),
    answers: jsonb("answers").$type<Record<string, number>>().notNull(),
    bucketDate: date("bucket_date").notNull(),
  },
  (t) => [index("survey_responses_survey_tutor_idx").on(t.surveyId, t.tutorId)],
);
