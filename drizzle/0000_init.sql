CREATE TABLE "classifiers" (
	"classifier" text NOT NULL,
	"code" text NOT NULL,
	"name" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "classifiers_pk" PRIMARY KEY("classifier","code")
);
--> statement-breakpoint
CREATE TABLE "departments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hemis_id" integer NOT NULL,
	"hemis_updated_at" timestamp with time zone,
	"synced_at" timestamp with time zone,
	"hemis_active" boolean DEFAULT true NOT NULL,
	"parent_id" uuid,
	"kind" text DEFAULT 'other' NOT NULL,
	"structure_type_code" text,
	"name" jsonb NOT NULL,
	"code" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "departments_hemis_id_unique" UNIQUE("hemis_id"),
	CONSTRAINT "departments_kind_chk" CHECK ("departments"."kind" in ('university', 'faculty', 'chair', 'section', 'other'))
);
--> statement-breakpoint
CREATE TABLE "groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hemis_id" integer NOT NULL,
	"hemis_updated_at" timestamp with time zone,
	"synced_at" timestamp with time zone,
	"hemis_active" boolean DEFAULT true NOT NULL,
	"faculty_id" uuid,
	"specialty_code" text,
	"specialty_name" text,
	"name" text NOT NULL,
	"level_code" text,
	"education_form_code" text,
	"education_type_code" text,
	"education_lang_code" text,
	"curriculum_hemis_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "groups_hemis_id_unique" UNIQUE("hemis_id")
);
--> statement-breakpoint
CREATE TABLE "employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hemis_id" integer NOT NULL,
	"hemis_updated_at" timestamp with time zone,
	"synced_at" timestamp with time zone,
	"hemis_active" boolean DEFAULT true NOT NULL,
	"employee_id_number" text,
	"pinfl_hash" text,
	"full_name" text NOT NULL,
	"gender_code" text,
	"department_id" uuid,
	"staff_position_code" text,
	"staff_position_name" text,
	"employee_status_code" text,
	"hired_at" date,
	"phone" text,
	"email" text,
	"image_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employees_hemis_id_unique" UNIQUE("hemis_id"),
	CONSTRAINT "employees_employee_id_number_unique" UNIQUE("employee_id_number"),
	CONSTRAINT "employees_pinfl_hash_unique" UNIQUE("pinfl_hash")
);
--> statement-breakpoint
CREATE TABLE "tutors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_id" uuid NOT NULL,
	"user_id" uuid,
	"hemis_tutor_id" integer,
	"faculty_id" uuid,
	"norm_min" integer DEFAULT 120 NOT NULL,
	"norm_max" integer DEFAULT 150 NOT NULL,
	"kpi_participant" boolean DEFAULT true NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tutors_employee_id_unique" UNIQUE("employee_id"),
	CONSTRAINT "tutors_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "tutors_hemis_tutor_id_unique" UNIQUE("hemis_tutor_id"),
	CONSTRAINT "tutors_norm_chk" CHECK ("tutors"."norm_min" >= 0 and "tutors"."norm_min" <= "tutors"."norm_max")
);
--> statement-breakpoint
CREATE TABLE "student_profile_ext" (
	"student_id" uuid PRIMARY KEY NOT NULL,
	"shift" smallint,
	"housing" text,
	"orphan_status" text,
	"disability_group" text,
	"disability_type" text,
	"employment" text,
	"gifted" boolean DEFAULT false NOT NULL,
	"sport_club" boolean DEFAULT false NOT NULL,
	"science_club" boolean DEFAULT false NOT NULL,
	"language_cert" text,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_profile_ext_housing_chk" CHECK ("student_profile_ext"."housing" is null or "student_profile_ext"."housing" in ('rent_contract', 'rent_no_contract', 'dorm', 'own_home', 'relative', 'acquaintance', 'orphanage'))
);
--> statement-breakpoint
CREATE TABLE "students" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hemis_id" integer NOT NULL,
	"hemis_updated_at" timestamp with time zone,
	"synced_at" timestamp with time zone,
	"hemis_active" boolean DEFAULT true NOT NULL,
	"student_id_number" text,
	"pinfl_hash" text,
	"full_name" text NOT NULL,
	"gender_code" text,
	"birth_year" smallint,
	"image_url" text,
	"group_id" uuid,
	"faculty_id" uuid,
	"level_code" text,
	"semester_code" text,
	"education_form_code" text,
	"education_type_code" text,
	"payment_form_code" text,
	"student_status_code" text,
	"living_status_code" text,
	"accommodation_code" text,
	"social_category_code" text,
	"province_code" text,
	"district_code" text,
	"current_district_code" text,
	"current_address_enc" text,
	"geo_lat" numeric(9, 6),
	"geo_lng" numeric(9, 6),
	"phone_enc" text,
	"parent_phone_enc" text,
	"roommate_count" smallint,
	"gpa" numeric(4, 2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "students_hemis_id_unique" UNIQUE("hemis_id"),
	CONSTRAINT "students_pinfl_hash_unique" UNIQUE("pinfl_hash"),
	CONSTRAINT "students_birth_year_chk" CHECK ("students"."birth_year" is null or ("students"."birth_year" between 1900 and 2100))
);
--> statement-breakpoint
CREATE TABLE "tutor_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tutor_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"education_year" text NOT NULL,
	"source" text NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tutor_groups_source_chk" CHECK ("tutor_groups"."source" in ('hemis_tutor_api', 'hemis_pin', 'manual')),
	CONSTRAINT "tutor_groups_valid_chk" CHECK ("tutor_groups"."valid_to" is null or "tutor_groups"."valid_to" >= "tutor_groups"."valid_from")
);
--> statement-breakpoint
CREATE TABLE "tutor_students" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tutor_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"source" text NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tutor_students_source_chk" CHECK ("tutor_students"."source" in ('hemis_tutor_pin', 'group', 'manual')),
	CONSTRAINT "tutor_students_valid_chk" CHECK ("tutor_students"."valid_to" is null or "tutor_students"."valid_to" >= "tutor_students"."valid_from")
);
--> statement-breakpoint
CREATE TABLE "social_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hemis_id" integer NOT NULL,
	"student_id" uuid,
	"tutor_id" uuid,
	"direction_code" text,
	"status" text NOT NULL,
	"submitted_at" timestamp with time zone,
	"evaluated_at" timestamp with time zone,
	"score" numeric(6, 2),
	"synced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_applications_hemis_id_unique" UNIQUE("hemis_id")
);
--> statement-breakpoint
CREATE TABLE "visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tutor_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"visited_at" timestamp with time zone NOT NULL,
	"kind" text NOT NULL,
	"geo_lat" numeric(9, 6),
	"geo_lng" numeric(9, 6),
	"geo_accuracy_m" integer,
	"note" text,
	"result" text,
	"source" text DEFAULT 'erp' NOT NULL,
	"hemis_visit_id" integer,
	"hemis_push_status" text,
	"editable" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "visits_hemis_visit_id_unique" UNIQUE("hemis_visit_id"),
	CONSTRAINT "visits_kind_chk" CHECK ("visits"."kind" in ('home', 'dorm', 'rent', 'online', 'other')),
	CONSTRAINT "visits_source_chk" CHECK ("visits"."source" in ('erp', 'hemis')),
	CONSTRAINT "visits_push_status_chk" CHECK ("visits"."hemis_push_status" is null or "visits"."hemis_push_status" in ('pending', 'sent', 'failed', 'skipped'))
);
--> statement-breakpoint
CREATE TABLE "sync_conflicts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"resource" text NOT NULL,
	"hemis_id" integer,
	"kind" text NOT NULL,
	"details" jsonb,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sync_conflicts_kind_chk" CHECK ("sync_conflicts"."kind" in ('no_match', 'multiple_match'))
);
--> statement-breakpoint
CREATE TABLE "sync_cursors" (
	"resource" text PRIMARY KEY NOT NULL,
	"last_success_cursor" timestamp with time zone,
	"last_full_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_errors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"page" integer,
	"hemis_id" integer,
	"code" text NOT NULL,
	"message" text,
	"payload_excerpt" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"resource" text NOT NULL,
	"mode" text NOT NULL,
	"trigger" text NOT NULL,
	"triggered_by" uuid,
	"job_id" uuid,
	"status" text DEFAULT 'queued' NOT NULL,
	"cursor_from" timestamp with time zone,
	"cursor_to" timestamp with time zone,
	"pages_done" integer DEFAULT 0 NOT NULL,
	"items_seen" integer DEFAULT 0 NOT NULL,
	"items_upserted" integer DEFAULT 0 NOT NULL,
	"items_deactivated" integer DEFAULT 0 NOT NULL,
	"errors_count" integer DEFAULT 0 NOT NULL,
	"error" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sync_runs_mode_chk" CHECK ("sync_runs"."mode" in ('full', 'incremental')),
	CONSTRAINT "sync_runs_trigger_chk" CHECK ("sync_runs"."trigger" in ('cron', 'manual', 'retry')),
	CONSTRAINT "sync_runs_status_chk" CHECK ("sync_runs"."status" in ('queued', 'running', 'success', 'partial', 'failed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "ai_summaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope" text NOT NULL,
	"input_hash" text NOT NULL,
	"text" text NOT NULL,
	"tokens_used" integer,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "anomalies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rule" text NOT NULL,
	"severity" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" uuid,
	"details" jsonb,
	"status" text DEFAULT 'open' NOT NULL,
	"detected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "anomalies_severity_chk" CHECK ("anomalies"."severity" in ('low', 'medium', 'high')),
	CONSTRAINT "anomalies_status_chk" CHECK ("anomalies"."status" in ('open', 'ack', 'resolved'))
);
--> statement-breakpoint
CREATE TABLE "metric_defs" (
	"key" text PRIMARY KEY NOT NULL,
	"name" jsonb NOT NULL,
	"unit" text,
	"tab" text,
	"higher_is_better" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monitoring_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"snapshot_date" date NOT NULL,
	"scope_type" text NOT NULL,
	"scope_id" uuid,
	"metric" text NOT NULL,
	"value" numeric(14, 4),
	"numerator" numeric(14, 4),
	"denominator" numeric(14, 4),
	"source" text,
	"run_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monitoring_snapshots_uq" UNIQUE NULLS NOT DISTINCT("snapshot_date","scope_type","scope_id","metric"),
	CONSTRAINT "monitoring_snapshots_scope_chk" CHECK ("monitoring_snapshots"."scope_type" in ('tutor', 'group', 'faculty', 'university')),
	CONSTRAINT "monitoring_snapshots_scope_id_chk" CHECK (("monitoring_snapshots"."scope_type" = 'university') = ("monitoring_snapshots"."scope_id" is null))
);
--> statement-breakpoint
CREATE TABLE "student_risk_scores" (
	"student_id" uuid PRIMARY KEY NOT NULL,
	"score" smallint NOT NULL,
	"level" text NOT NULL,
	"critical" boolean DEFAULT false NOT NULL,
	"reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_risk_scores_score_chk" CHECK ("student_risk_scores"."score" between 0 and 100),
	CONSTRAINT "student_risk_scores_level_chk" CHECK ("student_risk_scores"."level" in ('high', 'medium', 'stable'))
);
--> statement-breakpoint
CREATE TABLE "app_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feature_flags" (
	"key" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"scope" jsonb,
	"description" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"dedupe_key" text,
	"run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"max_attempts" smallint DEFAULT 5 NOT NULL,
	"locked_by" text,
	"locked_at" timestamp with time zone,
	"last_error" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jobs_status_chk" CHECK ("jobs"."status" in ('queued', 'running', 'done', 'failed')),
	CONSTRAINT "jobs_attempts_chk" CHECK ("jobs"."attempts" >= 0 and "jobs"."max_attempts" >= 1)
);
--> statement-breakpoint
CREATE TABLE "report_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid,
	"type" text NOT NULL,
	"format" text NOT NULL,
	"file_id" uuid,
	"requested_by" uuid,
	"expires_at" timestamp with time zone DEFAULT now() + interval '30 days' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "report_files_format_chk" CHECK ("report_files"."format" in ('pdf', 'xlsx', 'csv'))
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_user_id" uuid,
	"actor_label" text,
	"actor_roles" text[],
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" text,
	"faculty_id" uuid,
	"before" jsonb,
	"after" jsonb,
	"ip" text,
	"user_agent" text,
	"request_id" text
);
--> statement-breakpoint
CREATE TABLE "hemis_rate_leases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bucket" text NOT NULL,
	"acquired_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hemis_rate_state" (
	"bucket" text PRIMARY KEY NOT NULL,
	"next_slot_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paused_until" timestamp with time zone,
	"pause_reason" text,
	"last_429_at" timestamp with time zone,
	"fail_window_start" timestamp with time zone,
	"fail_count" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hemis_request_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"bucket" text NOT NULL,
	"method" text NOT NULL,
	"endpoint" text NOT NULL,
	"status" integer,
	"duration_ms" integer NOT NULL,
	"rate_limited" boolean DEFAULT false NOT NULL,
	"error_code" text,
	"attempt" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hemis_tutor_tokens" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"token_sealed" text NOT NULL,
	"refresh_sealed" text,
	"expires_at" timestamp with time zone NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "integration_secrets" (
	"key" text PRIMARY KEY NOT NULL,
	"sealed" text NOT NULL,
	"hint" text,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'unknown' NOT NULL,
	"last_checked_at" timestamp with time zone,
	"key_version" integer DEFAULT 1 NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "integration_secrets_key_chk" CHECK ("integration_secrets"."key" in ('hemis.api_token', 'hemis.oauth.employee.secret', 'hemis.oauth.student.secret', 'telegram.bot', 'smtp', 'ai.api_key')),
	CONSTRAINT "integration_secrets_status_chk" CHECK ("integration_secrets"."status" in ('unknown', 'ok', 'invalid', 'rate_limited'))
);
--> statement-breakpoint
CREATE TABLE "ip_blocks" (
	"ip" text PRIMARY KEY NOT NULL,
	"until" timestamp with time zone NOT NULL,
	"reason" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limit_hits" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "security_incidents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip" text NOT NULL,
	"kind" text NOT NULL,
	"field" text,
	"sample" text,
	"user_agent" text,
	"origin" text,
	"path" text,
	"blocked" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"auth_method" text NOT NULL,
	"sessions_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip" text,
	"user_agent" text,
	CONSTRAINT "sessions_auth_method_chk" CHECK ("sessions"."auth_method" in ('oauth_employee', 'tutor', 'local'))
);
--> statement-breakpoint
CREATE TABLE "user_identities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"last_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_identities_provider_chk" CHECK ("user_identities"."provider" in ('oauth_employee', 'oauth_student', 'tutor_api'))
);
--> statement-breakpoint
CREATE TABLE "user_roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"scope_kind" text NOT NULL,
	"faculty_id" uuid,
	"source" text DEFAULT 'admin' NOT NULL,
	"basis_doc" text,
	"valid_from" timestamp with time zone DEFAULT now() NOT NULL,
	"valid_to" timestamp with time zone,
	"granted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_roles_role_chk" CHECK ("user_roles"."role" in ('superadmin', 'admin', 'leadership', 'commission', 'commission_chair', 'prevention_inspector', 'dean', 'tutor')),
	CONSTRAINT "user_roles_scope_chk" CHECK ("user_roles"."scope_kind" in ('global', 'faculty', 'self')),
	CONSTRAINT "user_roles_source_chk" CHECK ("user_roles"."source" in ('admin', 'hemis_tutor', 'seed')),
	CONSTRAINT "user_roles_faculty_chk" CHECK (("user_roles"."scope_kind" = 'faculty') = ("user_roles"."faculty_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_id" uuid,
	"login" text NOT NULL,
	"name" text NOT NULL,
	"email" text,
	"phone" text,
	"picture_url" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"local_password_hash" text,
	"must_change_password" boolean DEFAULT false NOT NULL,
	"failed_logins" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"last_login_ip" text,
	"sessions_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_employee_id_unique" UNIQUE("employee_id"),
	CONSTRAINT "users_login_unique" UNIQUE("login"),
	CONSTRAINT "users_status_chk" CHECK ("users"."status" in ('pending', 'active', 'blocked'))
);
--> statement-breakpoint
ALTER TABLE "departments" ADD CONSTRAINT "departments_parent_id_departments_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_faculty_id_departments_id_fk" FOREIGN KEY ("faculty_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tutors" ADD CONSTRAINT "tutors_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tutors" ADD CONSTRAINT "tutors_faculty_id_departments_id_fk" FOREIGN KEY ("faculty_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_profile_ext" ADD CONSTRAINT "student_profile_ext_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "students" ADD CONSTRAINT "students_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "students" ADD CONSTRAINT "students_faculty_id_departments_id_fk" FOREIGN KEY ("faculty_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tutor_groups" ADD CONSTRAINT "tutor_groups_tutor_id_tutors_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tutor_groups" ADD CONSTRAINT "tutor_groups_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tutor_students" ADD CONSTRAINT "tutor_students_tutor_id_tutors_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tutor_students" ADD CONSTRAINT "tutor_students_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_applications" ADD CONSTRAINT "social_applications_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_applications" ADD CONSTRAINT "social_applications_tutor_id_tutors_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_tutor_id_tutors_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_errors" ADD CONSTRAINT "sync_errors_run_id_sync_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."sync_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitoring_snapshots" ADD CONSTRAINT "monitoring_snapshots_metric_metric_defs_key_fk" FOREIGN KEY ("metric") REFERENCES "public"."metric_defs"("key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_risk_scores" ADD CONSTRAINT "student_risk_scores_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_files" ADD CONSTRAINT "report_files_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hemis_tutor_tokens" ADD CONSTRAINT "hemis_tutor_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_secrets" ADD CONSTRAINT "integration_secrets_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ip_blocks" ADD CONSTRAINT "ip_blocks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_identities" ADD CONSTRAINT "user_identities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "departments_parent_idx" ON "departments" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "departments_kind_idx" ON "departments" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "groups_faculty_idx" ON "groups" USING btree ("faculty_id");--> statement-breakpoint
CREATE INDEX "groups_level_idx" ON "groups" USING btree ("level_code");--> statement-breakpoint
CREATE INDEX "employees_department_idx" ON "employees" USING btree ("department_id");--> statement-breakpoint
CREATE INDEX "employees_full_name_idx" ON "employees" USING btree ("full_name");--> statement-breakpoint
CREATE INDEX "tutors_faculty_idx" ON "tutors" USING btree ("faculty_id");--> statement-breakpoint
CREATE INDEX "students_group_idx" ON "students" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "students_faculty_idx" ON "students" USING btree ("faculty_id");--> statement-breakpoint
CREATE INDEX "students_status_idx" ON "students" USING btree ("student_status_code");--> statement-breakpoint
CREATE INDEX "students_id_number_idx" ON "students" USING btree ("student_id_number");--> statement-breakpoint
CREATE UNIQUE INDEX "tutor_groups_uq" ON "tutor_groups" USING btree ("tutor_id","group_id","education_year","valid_from");--> statement-breakpoint
CREATE INDEX "tutor_groups_group_idx" ON "tutor_groups" USING btree ("group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tutor_students_active_uq" ON "tutor_students" USING btree ("student_id") WHERE "tutor_students"."valid_to" is null;--> statement-breakpoint
CREATE INDEX "tutor_students_tutor_idx" ON "tutor_students" USING btree ("tutor_id");--> statement-breakpoint
CREATE INDEX "social_applications_tutor_idx" ON "social_applications" USING btree ("tutor_id","status");--> statement-breakpoint
CREATE INDEX "social_applications_student_idx" ON "social_applications" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "visits_tutor_at_idx" ON "visits" USING btree ("tutor_id","visited_at");--> statement-breakpoint
CREATE INDEX "visits_student_at_idx" ON "visits" USING btree ("student_id","visited_at");--> statement-breakpoint
CREATE INDEX "sync_conflicts_open_idx" ON "sync_conflicts" USING btree ("resource") WHERE "sync_conflicts"."resolved_at" is null;--> statement-breakpoint
CREATE INDEX "sync_errors_run_idx" ON "sync_errors" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "sync_runs_resource_idx" ON "sync_runs" USING btree ("resource","created_at");--> statement-breakpoint
CREATE INDEX "sync_runs_status_idx" ON "sync_runs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "ai_summaries_scope_idx" ON "ai_summaries" USING btree ("scope","generated_at");--> statement-breakpoint
CREATE INDEX "anomalies_open_idx" ON "anomalies" USING btree ("rule","entity","entity_id") WHERE "anomalies"."status" <> 'resolved';--> statement-breakpoint
CREATE INDEX "anomalies_detected_idx" ON "anomalies" USING btree ("detected_at");--> statement-breakpoint
CREATE INDEX "monitoring_snapshots_metric_idx" ON "monitoring_snapshots" USING btree ("metric","scope_type","snapshot_date");--> statement-breakpoint
CREATE INDEX "student_risk_scores_level_idx" ON "student_risk_scores" USING btree ("level","score");--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_dedupe_active_uq" ON "jobs" USING btree ("dedupe_key") WHERE "jobs"."dedupe_key" is not null and "jobs"."status" in ('queued', 'running');--> statement-breakpoint
CREATE INDEX "jobs_pick_idx" ON "jobs" USING btree ("run_at") WHERE "jobs"."status" = 'queued';--> statement-breakpoint
CREATE INDEX "jobs_kind_idx" ON "jobs" USING btree ("kind","created_at");--> statement-breakpoint
CREATE INDEX "report_files_expires_idx" ON "report_files" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "audit_at_idx" ON "audit_log" USING btree ("at");--> statement-breakpoint
CREATE INDEX "audit_entity_idx" ON "audit_log" USING btree ("entity","entity_id");--> statement-breakpoint
CREATE INDEX "audit_actor_idx" ON "audit_log" USING btree ("actor_user_id");--> statement-breakpoint
CREATE INDEX "audit_faculty_idx" ON "audit_log" USING btree ("faculty_id");--> statement-breakpoint
CREATE INDEX "hemis_rate_leases_bucket_idx" ON "hemis_rate_leases" USING btree ("bucket","expires_at");--> statement-breakpoint
CREATE INDEX "hemis_request_log_at_idx" ON "hemis_request_log" USING btree ("at");--> statement-breakpoint
CREATE INDEX "hemis_request_log_429_idx" ON "hemis_request_log" USING btree ("rate_limited","at");--> statement-breakpoint
CREATE INDEX "ip_blocks_until_idx" ON "ip_blocks" USING btree ("until");--> statement-breakpoint
CREATE INDEX "rate_limit_hits_key_at_idx" ON "rate_limit_hits" USING btree ("key","at");--> statement-breakpoint
CREATE INDEX "security_incidents_at_idx" ON "security_incidents" USING btree ("at");--> statement-breakpoint
CREATE INDEX "security_incidents_ip_idx" ON "security_incidents" USING btree ("ip","at");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "user_identities_provider_ext_uq" ON "user_identities" USING btree ("provider","external_id");--> statement-breakpoint
CREATE INDEX "user_identities_user_idx" ON "user_identities" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_roles_user_idx" ON "user_roles" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_roles_active_uq" ON "user_roles" USING btree ("user_id","role",coalesce("faculty_id", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE "user_roles"."valid_to" is null;