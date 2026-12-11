CREATE TABLE "visit_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"visit_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"taken_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "visit_files_kind_chk" CHECK ("visit_files"."kind" in ('photo', 'act'))
);
--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "client_request_id" uuid;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "living_check" jsonb;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "deleted_reason" text;--> statement-breakpoint
ALTER TABLE "visit_files" ADD CONSTRAINT "visit_files_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_files" ADD CONSTRAINT "visit_files_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "visit_files_file_uq" ON "visit_files" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "visit_files_visit_idx" ON "visit_files" USING btree ("visit_id");--> statement-breakpoint
CREATE UNIQUE INDEX "visits_tutor_client_req_uq" ON "visits" USING btree ("tutor_id","client_request_id");