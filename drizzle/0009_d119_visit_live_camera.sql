ALTER TABLE "visit_files" ADD COLUMN IF NOT EXISTS "source" text;--> statement-breakpoint
ALTER TABLE "visit_files" ADD COLUMN IF NOT EXISTS "capture_lat" numeric(9, 6);--> statement-breakpoint
ALTER TABLE "visit_files" ADD COLUMN IF NOT EXISTS "capture_lng" numeric(9, 6);--> statement-breakpoint
ALTER TABLE "visit_files" ADD COLUMN IF NOT EXISTS "capture_accuracy_m" integer;--> statement-breakpoint
ALTER TABLE "visit_files" ADD COLUMN IF NOT EXISTS "capture_flags" jsonb;--> statement-breakpoint
ALTER TABLE "visit_files" ADD COLUMN IF NOT EXISTS "capture_nonce" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "visit_files_nonce_idx" ON "visit_files" USING btree ("capture_nonce");--> statement-breakpoint
ALTER TABLE "visit_files" DROP CONSTRAINT IF EXISTS "visit_files_source_chk";--> statement-breakpoint
ALTER TABLE "visit_files" ADD CONSTRAINT "visit_files_source_chk" CHECK ("visit_files"."source" is null or "visit_files"."source" in ('live_camera'));