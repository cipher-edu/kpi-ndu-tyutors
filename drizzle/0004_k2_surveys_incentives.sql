CREATE TABLE "survey_ballots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"survey_id" uuid NOT NULL,
	"voter_key_hash" text NOT NULL,
	"voted_on" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "survey_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"survey_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"tutor_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" date,
	"max_uses" integer NOT NULL,
	"used_count" integer DEFAULT 0 NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "survey_links_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "survey_links_uses_chk" CHECK ("survey_links"."max_uses" >= 1 and "survey_links"."used_count" >= 0 and "survey_links"."used_count" <= "survey_links"."max_uses")
);
--> statement-breakpoint
CREATE TABLE "survey_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"survey_id" uuid NOT NULL,
	"code" text NOT NULL,
	"text" text NOT NULL,
	"kind" text DEFAULT 'likert5' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "survey_questions_kind_chk" CHECK ("survey_questions"."kind" in ('likert5'))
);
--> statement-breakpoint
CREATE TABLE "survey_responses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"survey_id" uuid NOT NULL,
	"tutor_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"answers" jsonb NOT NULL,
	"bucket_date" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "surveys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"period_id" uuid,
	"status" text DEFAULT 'draft' NOT NULL,
	"opens_at" date,
	"closes_at" date,
	"min_responses" integer DEFAULT 5 NOT NULL,
	"min_share" numeric(3, 2) DEFAULT 0.3 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "surveys_status_chk" CHECK ("surveys"."status" in ('draft', 'open', 'closed')),
	CONSTRAINT "surveys_min_chk" CHECK ("surveys"."min_responses" >= 1 and "surveys"."min_share" >= 0 and "surveys"."min_share" <= 1),
	CONSTRAINT "surveys_dates_chk" CHECK ("surveys"."opens_at" is null or "surveys"."closes_at" is null or "surveys"."opens_at" <= "surveys"."closes_at")
);
--> statement-breakpoint
CREATE TABLE "contest_candidates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contest_id" uuid NOT NULL,
	"nomination_id" uuid NOT NULL,
	"tutor_id" uuid NOT NULL,
	"stage" text DEFAULT 'faculty' NOT NULL,
	"status" text DEFAULT 'applied' NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contest_candidates_stage_chk" CHECK ("contest_candidates"."stage" in ('faculty', 'university')),
	CONSTRAINT "contest_candidates_status_chk" CHECK ("contest_candidates"."status" in ('applied', 'accepted', 'rejected', 'advanced', 'winner'))
);
--> statement-breakpoint
CREATE TABLE "contest_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contest_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contest_members_kind_chk" CHECK ("contest_members"."kind" in ('organizer', 'jury'))
);
--> statement-breakpoint
CREATE TABLE "contest_nominations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contest_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"criteria" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contest_scores" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL,
	"jury_user_id" uuid NOT NULL,
	"scores" jsonb NOT NULL,
	"total" numeric(6, 2) NOT NULL,
	"comment" text,
	"finalized_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" integer NOT NULL,
	"title" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"apply_deadline" date,
	"faculty_stage_from" date,
	"faculty_stage_to" date,
	"university_stage_from" date,
	"university_stage_to" date,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "contests_year_unique" UNIQUE("year"),
	CONSTRAINT "contests_status_chk" CHECK ("contests"."status" in ('draft', 'nomination', 'judging', 'finished'))
);
--> statement-breakpoint
CREATE TABLE "incentive_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period_id" uuid NOT NULL,
	"category_code" text NOT NULL,
	"percent" numeric(5, 2) NOT NULL,
	"cap_pct" numeric(5, 2),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "incentive_rules_pct_chk" CHECK ("incentive_rules"."percent" >= 0 and ("incentive_rules"."cap_pct" is null or "incentive_rules"."percent" <= "incentive_rules"."cap_pct"))
);
--> statement-breakpoint
CREATE TABLE "incentives" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period_id" uuid NOT NULL,
	"tutor_id" uuid NOT NULL,
	"category_code" text NOT NULL,
	"bonus_cap_pct" numeric(5, 2),
	"percent" numeric(5, 2) NOT NULL,
	"status" text DEFAULT 'proposed' NOT NULL,
	"order_no" text,
	"order_date" date,
	"proposed_by" uuid,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "incentives_status_chk" CHECK ("incentives"."status" in ('proposed', 'approved')),
	CONSTRAINT "incentives_pct_chk" CHECK ("incentives"."percent" >= 0 and ("incentives"."bonus_cap_pct" is null or "incentives"."percent" <= "incentives"."bonus_cap_pct")),
	CONSTRAINT "incentives_approved_chk" CHECK ("incentives"."status" = 'proposed' or ("incentives"."order_no" is not null and "incentives"."approved_by" is not null))
);
--> statement-breakpoint
ALTER TABLE "survey_ballots" ADD CONSTRAINT "survey_ballots_survey_id_surveys_id_fk" FOREIGN KEY ("survey_id") REFERENCES "public"."surveys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "survey_links" ADD CONSTRAINT "survey_links_survey_id_surveys_id_fk" FOREIGN KEY ("survey_id") REFERENCES "public"."surveys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "survey_links" ADD CONSTRAINT "survey_links_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "survey_links" ADD CONSTRAINT "survey_links_tutor_id_tutors_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "survey_questions" ADD CONSTRAINT "survey_questions_survey_id_surveys_id_fk" FOREIGN KEY ("survey_id") REFERENCES "public"."surveys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "survey_responses" ADD CONSTRAINT "survey_responses_survey_id_surveys_id_fk" FOREIGN KEY ("survey_id") REFERENCES "public"."surveys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "survey_responses" ADD CONSTRAINT "survey_responses_tutor_id_tutors_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "survey_responses" ADD CONSTRAINT "survey_responses_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surveys" ADD CONSTRAINT "surveys_period_id_kpi_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."kpi_periods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_candidates" ADD CONSTRAINT "contest_candidates_contest_id_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."contests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_candidates" ADD CONSTRAINT "contest_candidates_nomination_id_contest_nominations_id_fk" FOREIGN KEY ("nomination_id") REFERENCES "public"."contest_nominations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_candidates" ADD CONSTRAINT "contest_candidates_tutor_id_tutors_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_members" ADD CONSTRAINT "contest_members_contest_id_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."contests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_nominations" ADD CONSTRAINT "contest_nominations_contest_id_contests_id_fk" FOREIGN KEY ("contest_id") REFERENCES "public"."contests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contest_scores" ADD CONSTRAINT "contest_scores_candidate_id_contest_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."contest_candidates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incentive_rules" ADD CONSTRAINT "incentive_rules_period_id_kpi_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."kpi_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incentives" ADD CONSTRAINT "incentives_period_id_kpi_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."kpi_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incentives" ADD CONSTRAINT "incentives_tutor_id_tutors_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "survey_ballots_voter_uq" ON "survey_ballots" USING btree ("survey_id","voter_key_hash");--> statement-breakpoint
CREATE INDEX "survey_links_survey_idx" ON "survey_links" USING btree ("survey_id","group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "survey_questions_code_uq" ON "survey_questions" USING btree ("survey_id","code");--> statement-breakpoint
CREATE INDEX "survey_responses_survey_tutor_idx" ON "survey_responses" USING btree ("survey_id","tutor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contest_candidates_uq" ON "contest_candidates" USING btree ("contest_id","nomination_id","tutor_id");--> statement-breakpoint
CREATE INDEX "contest_candidates_contest_idx" ON "contest_candidates" USING btree ("contest_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contest_members_uq" ON "contest_members" USING btree ("contest_id","user_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "contest_nominations_code_uq" ON "contest_nominations" USING btree ("contest_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "contest_scores_uq" ON "contest_scores" USING btree ("candidate_id","jury_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "incentive_rules_uq" ON "incentive_rules" USING btree ("period_id","category_code");--> statement-breakpoint
CREATE UNIQUE INDEX "incentives_period_tutor_uq" ON "incentives" USING btree ("period_id","tutor_id");