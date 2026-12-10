/**
 * K2 — rag'bat/ustama (ARCHITECTURE §6 #51–#52; 501-ilova2 §8) va "Eng yaxshi tyutor" tanlovi (#53, 3-ilova, D-45).
 * Ustama — bazaviy oylik foizi (ERP summa hisoblamaydi), foiz ≤ toifa chegarasi (DB CHECK). Taklif qiluvchi ≠ tasdiqlovchi (D-106 B-5).
 */
import { sql } from "drizzle-orm";
import { check, date, index, integer, jsonb, numeric, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { inList, pk, timestamps, tstz, versioned } from "./_shared";
import { kpiPeriods } from "./kpi";
import { tutors } from "./people";

const pct = (name: string) => numeric(name, { precision: 5, scale: 2, mode: "number" });

export const INCENTIVE_STATUSES = ["proposed", "approved"] as const;
export const CONTEST_STATUSES = ["draft", "nomination", "judging", "finished"] as const;
export type ContestStatus = (typeof CONTEST_STATUSES)[number];
export const CONTEST_MEMBER_KINDS = ["organizer", "jury"] as const;
export const CONTEST_STAGES = ["faculty", "university"] as const;
export const CONTEST_CANDIDATE_STATUSES = ["applied", "accepted", "rejected", "advanced", "winner"] as const;

/** Mukofot qoidasi: davr × toifa → taklif foizi (≤ toifa chegarasi `cap_pct`). "Toifa bo'yicha to'ldirish" manbai. */
export const incentiveRules = pgTable(
  "incentive_rules",
  {
    id: pk(),
    periodId: uuid("period_id")
      .notNull()
      .references(() => kpiPeriods.id, { onDelete: "cascade" }),
    categoryCode: text("category_code").notNull(),
    percent: pct("percent").notNull(),
    capPct: pct("cap_pct"),
    createdBy: uuid("created_by"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("incentive_rules_uq").on(t.periodId, t.categoryCode),
    check("incentive_rules_pct_chk", sql`${t.percent} >= 0 and (${t.capPct} is null or ${t.percent} <= ${t.capPct})`),
  ],
);

export const incentives = pgTable(
  "incentives",
  {
    id: pk(),
    periodId: uuid("period_id")
      .notNull()
      .references(() => kpiPeriods.id, { onDelete: "cascade" }),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutors.id, { onDelete: "restrict" }),
    categoryCode: text("category_code").notNull(),
    bonusCapPct: pct("bonus_cap_pct"),
    percent: pct("percent").notNull(),
    status: text("status").notNull().default("proposed"),
    orderNo: text("order_no"),
    orderDate: date("order_date"),
    proposedBy: uuid("proposed_by"),
    approvedBy: uuid("approved_by"),
    approvedAt: tstz("approved_at"),
    ...timestamps,
    ...versioned,
  },
  (t) => [
    uniqueIndex("incentives_period_tutor_uq").on(t.periodId, t.tutorId),
    check("incentives_status_chk", inList(t.status, INCENTIVE_STATUSES)),
    check("incentives_pct_chk", sql`${t.percent} >= 0 and (${t.bonusCapPct} is null or ${t.percent} <= ${t.bonusCapPct})`),
    check("incentives_approved_chk", sql`${t.status} = 'proposed' or (${t.orderNo} is not null and ${t.approvedBy} is not null)`),
  ],
);

/* ─────────────── "Eng yaxshi tyutor" tanlovi (flag `contest.enabled`) ─────────────── */

export const contests = pgTable(
  "contests",
  {
    id: pk(),
    year: integer("year").notNull().unique(),
    title: text("title").notNull(),
    status: text("status").notNull().default("draft"),
    applyDeadline: date("apply_deadline"),
    facultyStageFrom: date("faculty_stage_from"),
    facultyStageTo: date("faculty_stage_to"),
    universityStageFrom: date("university_stage_from"),
    universityStageTo: date("university_stage_to"),
    createdBy: uuid("created_by"),
    ...timestamps,
    ...versioned,
  },
  (t) => [check("contests_status_chk", inList(t.status, CONTEST_STATUSES))],
);

export const contestNominations = pgTable(
  "contest_nominations",
  {
    id: pk(),
    contestId: uuid("contest_id")
      .notNull()
      .references(() => contests.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    /** Baholash varaqasi `[{code, name, max}]`. */
    criteria: jsonb("criteria").$type<{ code: string; name: string; max: number }[]>().notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [uniqueIndex("contest_nominations_code_uq").on(t.contestId, t.code)],
);

/** Tashkiliy guruh / hakamlar (D-45) — alohida rol emas. */
export const contestMembers = pgTable(
  "contest_members",
  {
    id: pk(),
    contestId: uuid("contest_id")
      .notNull()
      .references(() => contests.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    kind: text("kind").notNull(),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [check("contest_members_kind_chk", inList(t.kind, CONTEST_MEMBER_KINDS)), uniqueIndex("contest_members_uq").on(t.contestId, t.userId, t.kind)],
);

export const contestCandidates = pgTable(
  "contest_candidates",
  {
    id: pk(),
    contestId: uuid("contest_id")
      .notNull()
      .references(() => contests.id, { onDelete: "cascade" }),
    nominationId: uuid("nomination_id")
      .notNull()
      .references(() => contestNominations.id, { onDelete: "cascade" }),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutors.id, { onDelete: "restrict" }),
    stage: text("stage").notNull().default("faculty"),
    status: text("status").notNull().default("applied"),
    note: text("note"),
    createdBy: uuid("created_by"),
    ...timestamps,
  },
  (t) => [
    check("contest_candidates_stage_chk", inList(t.stage, CONTEST_STAGES)),
    check("contest_candidates_status_chk", inList(t.status, CONTEST_CANDIDATE_STATUSES)),
    uniqueIndex("contest_candidates_uq").on(t.contestId, t.nominationId, t.tutorId),
    index("contest_candidates_contest_idx").on(t.contestId),
  ],
);

export const contestScores = pgTable(
  "contest_scores",
  {
    id: pk(),
    candidateId: uuid("candidate_id")
      .notNull()
      .references(() => contestCandidates.id, { onDelete: "cascade" }),
    juryUserId: uuid("jury_user_id").notNull(),
    scores: jsonb("scores").$type<Record<string, number>>().notNull(),
    total: numeric("total", { precision: 6, scale: 2, mode: "number" }).notNull(),
    comment: text("comment"),
    finalizedAt: tstz("finalized_at"),
    ...timestamps,
  },
  (t) => [uniqueIndex("contest_scores_uq").on(t.candidateId, t.juryUserId)],
);
