ALTER TABLE "integration_secrets" DROP CONSTRAINT IF EXISTS "integration_secrets_key_chk";--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN IF NOT EXISTS "geo_taken_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN IF NOT EXISTS "geo_flags" jsonb;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN IF NOT EXISTS "photo_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "integration_secrets" ADD CONSTRAINT "integration_secrets_key_chk" CHECK ("integration_secrets"."key" in ('hemis.api_token', 'hemis.oauth.employee.secret', 'hemis.oauth.student.secret', 'telegram.bot', 'smtp', 'ai.api_key', 'yandex.maps'));