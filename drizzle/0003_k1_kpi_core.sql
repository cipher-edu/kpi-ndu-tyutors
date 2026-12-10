CREATE TABLE "kpi_approval_stages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"block_id" uuid,
	"stage_no" integer DEFAULT 1 NOT NULL,
	"role" text NOT NULL,
	"deadline_work_days" integer DEFAULT 3 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kpi_blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" jsonb NOT NULL,
	"max_score" numeric(6, 2) NOT NULL,
	"evaluator_role" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kpi_criteria" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"block_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" jsonb NOT NULL,
	"description" text,
	"validity" text,
	"max_score" numeric(6, 2) NOT NULL,
	"kind" text NOT NULL,
	"config" jsonb NOT NULL,
	"data_source" text,
	"evaluator_role" text,
	"evidence_required" boolean DEFAULT true NOT NULL,
	"fields_schema" jsonb,
	"frequency" text DEFAULT 'quarter' NOT NULL,
	"weight" numeric(6, 4),
	"visible_to_tutor" boolean DEFAULT true NOT NULL,
	"explain" jsonb,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kpi_criteria_kind_chk" CHECK ("kpi_criteria"."kind" in ('auto_metric', 'range', 'manual_scale', 'boolean', 'quantity_capped', 'survey', 'competitive')),
	CONSTRAINT "kpi_criteria_freq_chk" CHECK ("kpi_criteria"."frequency" in ('quarter', 'year'))
);
--> statement-breakpoint
CREATE TABLE "kpi_model_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"model_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"total_max" numeric(6, 2) DEFAULT 100 NOT NULL,
	"effective_from" date,
	"approval_doc_number" text,
	"approval_doc_date" date,
	"policy" jsonb,
	"load_norm" jsonb,
	"model_hash" text,
	"published_at" timestamp with time zone,
	"published_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "kpi_model_versions_status_chk" CHECK ("kpi_model_versions"."status" in ('draft', 'published', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "kpi_models" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"part" text NOT NULL,
	"name" jsonb NOT NULL,
	"legal_basis" text,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "kpi_models_code_unique" UNIQUE("code"),
	CONSTRAINT "kpi_models_part_chk" CHECK ("kpi_models"."part" in ('A', 'B'))
);
--> statement-breakpoint
CREATE TABLE "kpi_modifier_defs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"code" text NOT NULL,
	"kind" text NOT NULL,
	"value" numeric(6, 4) NOT NULL,
	"condition" jsonb NOT NULL,
	"order_no" integer NOT NULL,
	"requires_evidence" boolean DEFAULT false NOT NULL,
	"explain" jsonb
);
--> statement-breakpoint
CREATE TABLE "kpi_participants" (
	"period_id" uuid NOT NULL,
	"tutor_id" uuid NOT NULL,
	"student_count" integer DEFAULT 0 NOT NULL,
	"load_coef" numeric(6, 4),
	"included" boolean DEFAULT true NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kpi_participants_period_id_tutor_id_pk" PRIMARY KEY("period_id","tutor_id")
);
--> statement-breakpoint
CREATE TABLE "kpi_periods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'quarter' NOT NULL,
	"parent_id" uuid,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"submit_deadline" timestamp with time zone,
	"a_version_id" uuid,
	"b_version_id" uuid,
	"weight_set_id" uuid,
	"status" text DEFAULT 'draft' NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "kpi_periods_kind_chk" CHECK ("kpi_periods"."kind" in ('quarter', 'year')),
	CONSTRAINT "kpi_periods_status_chk" CHECK ("kpi_periods"."status" in ('draft', 'open', 'review', 'closed', 'archived')),
	CONSTRAINT "kpi_periods_dates_chk" CHECK ("kpi_periods"."starts_on" <= "kpi_periods"."ends_on")
);
--> statement-breakpoint
CREATE TABLE "kpi_scales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" jsonb NOT NULL,
	"min_score" numeric(6, 2) NOT NULL,
	"bonus_cap_pct" numeric(6, 2),
	"color" text,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kpi_thresholds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"code" text NOT NULL,
	"source" jsonb NOT NULL,
	"op" text NOT NULL,
	"value" jsonb NOT NULL,
	"effect" text DEFAULT 'force_lowest_category' NOT NULL,
	"explain" jsonb
);
--> statement-breakpoint
CREATE TABLE "kpi_weight_sets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"w_a" numeric(6, 4) NOT NULL,
	"w_b" numeric(6, 4) NOT NULL,
	"doc_number" text NOT NULL,
	"doc_date" date NOT NULL,
	"doc_file_id" uuid,
	"approved_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kpi_weight_sets_sum_chk" CHECK ("kpi_weight_sets"."w_a" + "kpi_weight_sets"."w_b" = 1)
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"storage_key" text NOT NULL,
	"original_name" text NOT NULL,
	"mime" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"sha256" text NOT NULL,
	"scan_status" text DEFAULT 'pending' NOT NULL,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "files_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "files_scan_chk" CHECK ("files"."scan_status" in ('pending', 'clean', 'infected', 'skipped'))
);
--> statement-breakpoint
CREATE TABLE "kpi_evidence_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"file_id" uuid,
	"url" text,
	"number_value" numeric(12, 2),
	"text_value" text,
	"event_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kpi_evidence_items_kind_chk" CHECK ("kpi_evidence_items"."kind" in ('file', 'url', 'number', 'text'))
);
--> statement-breakpoint
CREATE TABLE "kpi_flags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period_id" uuid NOT NULL,
	"tutor_id" uuid NOT NULL,
	"flag" text NOT NULL,
	"value" integer DEFAULT 1 NOT NULL,
	"evidence_submission_id" uuid,
	"status" text DEFAULT 'proposed' NOT NULL,
	"proposed_by" uuid,
	"confirmed_by" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "kpi_flags_flag_chk" CHECK ("kpi_flags"."flag" in ('false_data', 'serious_offense', 'student_winner')),
	CONSTRAINT "kpi_flags_status_chk" CHECK ("kpi_flags"."status" in ('proposed', 'confirmed', 'revoked'))
);
--> statement-breakpoint
CREATE TABLE "kpi_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"stage_no" integer DEFAULT 1 NOT NULL,
	"actor_id" uuid NOT NULL,
	"actor_role" text NOT NULL,
	"decision" text NOT NULL,
	"score" numeric(6, 2),
	"approved_quantity" integer,
	"comment" text,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kpi_reviews_decision_chk" CHECK ("kpi_reviews"."decision" in ('approve', 'reject', 'return', 'precheck_note')),
	CONSTRAINT "kpi_reviews_comment_chk" CHECK ("kpi_reviews"."decision" not in ('reject','return') or length(coalesce("kpi_reviews"."comment", '')) > 0)
);
--> statement-breakpoint
CREATE TABLE "kpi_submission_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"actor_id" uuid,
	"from_status" text,
	"to_status" text NOT NULL,
	"comment" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kpi_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period_id" uuid NOT NULL,
	"tutor_id" uuid NOT NULL,
	"criterion_id" uuid NOT NULL,
	"type" text DEFAULT 'evidence' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"claimed_value" numeric(12, 2),
	"quantity" integer,
	"fields" jsonb,
	"note" text,
	"current_stage" integer DEFAULT 1 NOT NULL,
	"reviewer_id" uuid,
	"taken_at" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	"due_at" timestamp with time zone,
	"attempt" integer DEFAULT 1 NOT NULL,
	"approved_score" numeric(6, 2),
	"approved_quantity" integer,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "kpi_submissions_status_chk" CHECK ("kpi_submissions"."status" in ('draft', 'submitted', 'in_review', 'returned', 'approved', 'rejected')),
	CONSTRAINT "kpi_submissions_type_chk" CHECK ("kpi_submissions"."type" in ('evidence', 'dispute'))
);
--> statement-breakpoint
CREATE TABLE "kpi_result_diffs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period_id" uuid NOT NULL,
	"tutor_id" uuid NOT NULL,
	"old_engine_version" text,
	"new_engine_version" text NOT NULL,
	"old_total" numeric(6, 2),
	"new_total" numeric(6, 2) NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kpi_results" (
	"period_id" uuid NOT NULL,
	"tutor_id" uuid NOT NULL,
	"score_a" numeric(6, 2) NOT NULL,
	"raw_a" numeric(6, 2) NOT NULL,
	"overflow" numeric(6, 2) DEFAULT 0 NOT NULL,
	"score_b" numeric(6, 2),
	"total" numeric(6, 2) NOT NULL,
	"category_code" text,
	"category_forced" boolean DEFAULT false NOT NULL,
	"bonus_cap_pct" numeric(6, 2),
	"thresholds_failed" jsonb,
	"block_scores" jsonb,
	"result" jsonb NOT NULL,
	"input_hash" text NOT NULL,
	"model_hash" text NOT NULL,
	"engine_version" text NOT NULL,
	"status" text DEFAULT 'provisional' NOT NULL,
	"finalized_at" timestamp with time zone,
	"finalized_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kpi_results_period_id_tutor_id_pk" PRIMARY KEY("period_id","tutor_id"),
	CONSTRAINT "kpi_results_status_chk" CHECK ("kpi_results"."status" in ('provisional', 'final'))
);
--> statement-breakpoint
CREATE TABLE "kpi_scores" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period_id" uuid NOT NULL,
	"tutor_id" uuid NOT NULL,
	"criterion_code" text NOT NULL,
	"block_code" text NOT NULL,
	"part" text DEFAULT 'A' NOT NULL,
	"raw_value" numeric(6, 2),
	"numerator" numeric(6, 2),
	"denominator" numeric(6, 2),
	"score" numeric(6, 2),
	"status" text NOT NULL,
	"explain" text,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kpi_approval_stages" ADD CONSTRAINT "kpi_approval_stages_version_id_kpi_model_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."kpi_model_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_approval_stages" ADD CONSTRAINT "kpi_approval_stages_block_id_kpi_blocks_id_fk" FOREIGN KEY ("block_id") REFERENCES "public"."kpi_blocks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_blocks" ADD CONSTRAINT "kpi_blocks_version_id_kpi_model_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."kpi_model_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_criteria" ADD CONSTRAINT "kpi_criteria_block_id_kpi_blocks_id_fk" FOREIGN KEY ("block_id") REFERENCES "public"."kpi_blocks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_model_versions" ADD CONSTRAINT "kpi_model_versions_model_id_kpi_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."kpi_models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_modifier_defs" ADD CONSTRAINT "kpi_modifier_defs_version_id_kpi_model_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."kpi_model_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_participants" ADD CONSTRAINT "kpi_participants_period_id_kpi_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."kpi_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_participants" ADD CONSTRAINT "kpi_participants_tutor_id_tutors_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_periods" ADD CONSTRAINT "kpi_periods_a_version_id_kpi_model_versions_id_fk" FOREIGN KEY ("a_version_id") REFERENCES "public"."kpi_model_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_periods" ADD CONSTRAINT "kpi_periods_b_version_id_kpi_model_versions_id_fk" FOREIGN KEY ("b_version_id") REFERENCES "public"."kpi_model_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_periods" ADD CONSTRAINT "kpi_periods_weight_set_id_kpi_weight_sets_id_fk" FOREIGN KEY ("weight_set_id") REFERENCES "public"."kpi_weight_sets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_scales" ADD CONSTRAINT "kpi_scales_version_id_kpi_model_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."kpi_model_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_thresholds" ADD CONSTRAINT "kpi_thresholds_version_id_kpi_model_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."kpi_model_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_evidence_items" ADD CONSTRAINT "kpi_evidence_items_submission_id_kpi_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."kpi_submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_evidence_items" ADD CONSTRAINT "kpi_evidence_items_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_flags" ADD CONSTRAINT "kpi_flags_period_id_kpi_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."kpi_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_flags" ADD CONSTRAINT "kpi_flags_tutor_id_tutors_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_flags" ADD CONSTRAINT "kpi_flags_evidence_submission_id_kpi_submissions_id_fk" FOREIGN KEY ("evidence_submission_id") REFERENCES "public"."kpi_submissions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_reviews" ADD CONSTRAINT "kpi_reviews_submission_id_kpi_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."kpi_submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_submission_events" ADD CONSTRAINT "kpi_submission_events_submission_id_kpi_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."kpi_submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_submissions" ADD CONSTRAINT "kpi_submissions_period_id_kpi_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."kpi_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_submissions" ADD CONSTRAINT "kpi_submissions_tutor_id_tutors_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_submissions" ADD CONSTRAINT "kpi_submissions_criterion_id_kpi_criteria_id_fk" FOREIGN KEY ("criterion_id") REFERENCES "public"."kpi_criteria"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_result_diffs" ADD CONSTRAINT "kpi_result_diffs_period_id_kpi_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."kpi_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_result_diffs" ADD CONSTRAINT "kpi_result_diffs_tutor_id_tutors_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_results" ADD CONSTRAINT "kpi_results_period_id_kpi_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."kpi_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_results" ADD CONSTRAINT "kpi_results_tutor_id_tutors_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_scores" ADD CONSTRAINT "kpi_scores_period_id_kpi_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."kpi_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kpi_scores" ADD CONSTRAINT "kpi_scores_tutor_id_tutors_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "kpi_blocks_uq" ON "kpi_blocks" USING btree ("version_id","code");--> statement-breakpoint
CREATE INDEX "kpi_criteria_block_idx" ON "kpi_criteria" USING btree ("block_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kpi_model_versions_uq" ON "kpi_model_versions" USING btree ("model_id","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "kpi_models_active_part_uq" ON "kpi_models" USING btree ("part") WHERE "kpi_models"."is_active" and "kpi_models"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "kpi_periods_status_idx" ON "kpi_periods" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "kpi_scales_uq" ON "kpi_scales" USING btree ("version_id","code");--> statement-breakpoint
CREATE INDEX "files_sha256_idx" ON "files" USING btree ("sha256");--> statement-breakpoint
CREATE INDEX "kpi_evidence_items_sub_idx" ON "kpi_evidence_items" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "kpi_flags_period_idx" ON "kpi_flags" USING btree ("period_id","tutor_id");--> statement-breakpoint
CREATE INDEX "kpi_reviews_sub_idx" ON "kpi_reviews" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "kpi_submission_events_sub_idx" ON "kpi_submission_events" USING btree ("submission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kpi_submissions_uq" ON "kpi_submissions" USING btree ("period_id","tutor_id","criterion_id","type") WHERE "kpi_submissions"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "kpi_submissions_queue_idx" ON "kpi_submissions" USING btree ("period_id","status","due_at");--> statement-breakpoint
CREATE INDEX "kpi_result_diffs_idx" ON "kpi_result_diffs" USING btree ("period_id","tutor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "kpi_scores_uq" ON "kpi_scores" USING btree ("period_id","tutor_id","part","criterion_code");--> statement-breakpoint
CREATE INDEX "kpi_scores_period_idx" ON "kpi_scores" USING btree ("period_id");