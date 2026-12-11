ALTER TABLE "integration_secrets" DROP CONSTRAINT IF EXISTS "integration_secrets_key_chk";--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "geo_address_enc" text;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "geo_address_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "integration_secrets" ADD CONSTRAINT "integration_secrets_key_chk" CHECK ("integration_secrets"."key" in ('hemis.api_token', 'hemis.oauth.employee.secret', 'hemis.oauth.student.secret', 'telegram.bot', 'smtp', 'ai.api_key', 'yandex.maps', 'yandex.geocoder'));