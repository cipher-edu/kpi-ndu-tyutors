CREATE TABLE "kpi_rating_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period_id" uuid NOT NULL,
	"seq" integer DEFAULT 1 NOT NULL,
	"reason" text DEFAULT 'close' NOT NULL,
	"taken_at" timestamp with time zone DEFAULT now() NOT NULL,
	"taken_by" uuid,
	"engine_version" text NOT NULL,
	"model_hash" text,
	"n" integer NOT NULL,
	"not_evaluated" integer DEFAULT 0 NOT NULL,
	"stats" jsonb,
	"rows" jsonb NOT NULL,
	CONSTRAINT "kpi_rating_snapshots_reason_chk" CHECK ("kpi_rating_snapshots"."reason" in ('close', 'manual'))
);
--> statement-breakpoint
ALTER TABLE "kpi_flags" DROP CONSTRAINT "kpi_flags_flag_chk";--> statement-breakpoint
ALTER TABLE "kpi_flags" ADD COLUMN "decision_ref" text;--> statement-breakpoint
ALTER TABLE "kpi_flags" ADD COLUMN "evidence_url" text;--> statement-breakpoint
ALTER TABLE "kpi_flags" ADD COLUMN "details" jsonb;--> statement-breakpoint
ALTER TABLE "kpi_flags" ADD COLUMN "confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "kpi_flags" ADD COLUMN "revoked_by" uuid;--> statement-breakpoint
ALTER TABLE "kpi_flags" ADD COLUMN "revoke_reason" text;--> statement-breakpoint
ALTER TABLE "kpi_rating_snapshots" ADD CONSTRAINT "kpi_rating_snapshots_period_id_kpi_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."kpi_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "kpi_rating_snapshots_uq" ON "kpi_rating_snapshots" USING btree ("period_id","seq");--> statement-breakpoint
ALTER TABLE "kpi_flags" ADD CONSTRAINT "kpi_flags_flag_chk" CHECK ("kpi_flags"."flag" in ('false_data', 'serious_offense', 'student_winner', 'over_norm'));