CREATE TABLE "student_absence_snapshots" (
	"student_id" uuid NOT NULL,
	"day" date NOT NULL,
	"period" text NOT NULL,
	"unexcused" integer NOT NULL,
	CONSTRAINT "student_absence_snapshots_pk" PRIMARY KEY("student_id","day")
);
--> statement-breakpoint
CREATE TABLE "student_living" (
	"student_id" uuid PRIMARY KEY NOT NULL,
	"accommodation_code" text,
	"province_code" text,
	"district_code" text,
	"address_enc" text,
	"landlord_phone_enc" text,
	"geo_lat" numeric(9, 6),
	"geo_lng" numeric(9, 6),
	"geo_accuracy_m" smallint,
	"geo_taken_at" timestamp with time zone,
	"geo_source" text,
	"geo_visit_id" uuid,
	"source" text NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_living_geo_source_chk" CHECK ("student_living"."geo_source" is null or "student_living"."geo_source" in ('device_gps', 'visit_gps')),
	CONSTRAINT "student_living_source_chk" CHECK ("student_living"."source" in ('card', 'visit_form', 'visit_adopt')),
	CONSTRAINT "student_living_geo_pair_chk" CHECK (("student_living"."geo_lat" is null) = ("student_living"."geo_lng" is null))
);
--> statement-breakpoint
CREATE TABLE "student_living_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"changed_by" uuid,
	"source" text NOT NULL,
	"changes" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "student_risk_scores" ADD COLUMN "factors" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "student_absence_snapshots" ADD CONSTRAINT "student_absence_snapshots_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_living" ADD CONSTRAINT "student_living_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_living_history" ADD CONSTRAINT "student_living_history_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "student_absence_snapshots_day_idx" ON "student_absence_snapshots" USING btree ("day");--> statement-breakpoint
CREATE INDEX "student_living_history_student_idx" ON "student_living_history" USING btree ("student_id","created_at");