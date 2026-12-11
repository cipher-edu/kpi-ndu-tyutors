CREATE TABLE "visit_acts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject_key" uuid NOT NULL,
	"visit_id" uuid NOT NULL,
	"faculty_id" uuid,
	"year" smallint NOT NULL,
	"faculty_part" text NOT NULL,
	"seq" integer NOT NULL,
	"number" text NOT NULL,
	"verify_nonce" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "parent_contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"tutor_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"contacted_on" date NOT NULL,
	"contact_with" text NOT NULL,
	"topic" text NOT NULL,
	"result" text,
	"next_step" text,
	"phone_enc" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "parent_contacts_kind_chk" CHECK ("parent_contacts"."kind" in ('call', 'meeting', 'parents_meeting', 'message', 'online')),
	CONSTRAINT "parent_contacts_with_chk" CHECK ("parent_contacts"."contact_with" in ('father', 'mother', 'guardian'))
);
--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "offline_recorded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "visit_acts" ADD CONSTRAINT "visit_acts_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parent_contacts" ADD CONSTRAINT "parent_contacts_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parent_contacts" ADD CONSTRAINT "parent_contacts_tutor_id_tutors_id_fk" FOREIGN KEY ("tutor_id") REFERENCES "public"."tutors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "visit_acts_subject_uq" ON "visit_acts" USING btree ("subject_key");--> statement-breakpoint
CREATE UNIQUE INDEX "visit_acts_number_uq" ON "visit_acts" USING btree ("number");--> statement-breakpoint
CREATE UNIQUE INDEX "visit_acts_seq_uq" ON "visit_acts" USING btree ("year","faculty_part","seq");--> statement-breakpoint
CREATE UNIQUE INDEX "visit_acts_nonce_uq" ON "visit_acts" USING btree ("verify_nonce");--> statement-breakpoint
CREATE INDEX "visit_acts_visit_idx" ON "visit_acts" USING btree ("visit_id");--> statement-breakpoint
CREATE INDEX "parent_contacts_student_idx" ON "parent_contacts" USING btree ("student_id","contacted_on");--> statement-breakpoint
CREATE INDEX "parent_contacts_tutor_idx" ON "parent_contacts" USING btree ("tutor_id","contacted_on");