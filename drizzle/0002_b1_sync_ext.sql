CREATE TABLE "attendance_group_daily" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_hemis_id" integer NOT NULL,
	"department_hemis_id" integer,
	"day" date NOT NULL,
	"students" integer,
	"lessons" integer,
	"absent_on" integer,
	"absent_off" integer,
	"on_percent" numeric(6, 2),
	"off_percent" numeric(6, 2),
	"total_percent" numeric(6, 2),
	"synced_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "student_absence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_hemis_id" integer NOT NULL,
	"student_id" uuid,
	"group_hemis_id" integer,
	"education_year" text NOT NULL,
	"semester" text DEFAULT '' NOT NULL,
	"absent_excused" integer DEFAULT 0 NOT NULL,
	"absent_unexcused" integer DEFAULT 0 NOT NULL,
	"total_absences" integer DEFAULT 0 NOT NULL,
	"synced_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "student_academic" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hemis_id" integer,
	"student_hemis_id" integer NOT NULL,
	"student_id" uuid,
	"education_year" text NOT NULL,
	"level_code" text,
	"gpa" numeric(4, 2),
	"credit_sum" numeric(7, 2),
	"subjects" smallint,
	"debt_subjects" smallint,
	"method" text,
	"synced_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "student_contracts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hemis_id" integer NOT NULL,
	"student_hemis_id" integer NOT NULL,
	"student_id" uuid,
	"education_year" text NOT NULL,
	"contract_type_code" text,
	"amount" numeric(14, 2),
	"paid" numeric(14, 2),
	"debt" numeric(14, 2),
	"hemis_updated_at" timestamp with time zone,
	"synced_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_contracts_hemis_id_unique" UNIQUE("hemis_id")
);
--> statement-breakpoint
CREATE TABLE "student_status_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hemis_id" integer NOT NULL,
	"student_hemis_id" integer NOT NULL,
	"student_id" uuid,
	"education_year" text,
	"semester_code" text,
	"level_code" text,
	"group_hemis_id" integer,
	"department_hemis_id" integer,
	"payment_form_code" text,
	"status_code" text NOT NULL,
	"reason_code" text,
	"occurred_at" timestamp with time zone,
	"synced_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_status_events_hemis_id_unique" UNIQUE("hemis_id")
);
--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "poverty_level_code" text;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "terrain_code" text;--> statement-breakpoint
ALTER TABLE "student_absence" ADD CONSTRAINT "student_absence_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_academic" ADD CONSTRAINT "student_academic_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_contracts" ADD CONSTRAINT "student_contracts_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_status_events" ADD CONSTRAINT "student_status_events_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "attendance_group_daily_uq" ON "attendance_group_daily" USING btree ("group_hemis_id","day");--> statement-breakpoint
CREATE INDEX "attendance_group_daily_day_idx" ON "attendance_group_daily" USING btree ("day");--> statement-breakpoint
CREATE UNIQUE INDEX "student_absence_uq" ON "student_absence" USING btree ("student_hemis_id","education_year","semester");--> statement-breakpoint
CREATE INDEX "student_absence_student_idx" ON "student_absence" USING btree ("student_id");--> statement-breakpoint
CREATE UNIQUE INDEX "student_academic_uq" ON "student_academic" USING btree ("student_hemis_id","education_year");--> statement-breakpoint
CREATE INDEX "student_academic_student_idx" ON "student_academic" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "student_contracts_student_idx" ON "student_contracts" USING btree ("student_hemis_id","education_year");--> statement-breakpoint
CREATE INDEX "student_status_events_student_idx" ON "student_status_events" USING btree ("student_hemis_id");--> statement-breakpoint
CREATE INDEX "student_status_events_status_idx" ON "student_status_events" USING btree ("status_code","education_year");