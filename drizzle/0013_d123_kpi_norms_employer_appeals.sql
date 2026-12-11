CREATE TABLE "kpi_period_norms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period_id" uuid NOT NULL,
	"part" text DEFAULT 'A' NOT NULL,
	"criterion_code" text NOT NULL,
	"norm" jsonb NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "kpi_period_norms_part_chk" CHECK ("kpi_period_norms"."part" in ('A', 'B'))
);
--> statement-breakpoint
ALTER TABLE "kpi_submissions" DROP CONSTRAINT "kpi_submissions_type_chk";--> statement-breakpoint
ALTER TABLE "kpi_rating_snapshots" DROP CONSTRAINT "kpi_rating_snapshots_reason_chk";--> statement-breakpoint
ALTER TABLE "kpi_model_versions" ADD COLUMN "approver_position" text;--> statement-breakpoint
ALTER TABLE "kpi_model_versions" ADD COLUMN "approver_name" text;--> statement-breakpoint
ALTER TABLE "kpi_model_versions" ADD COLUMN "approval_doc_file_id" uuid;--> statement-breakpoint
ALTER TABLE "kpi_results" ADD COLUMN "input" jsonb;--> statement-breakpoint
ALTER TABLE "kpi_period_norms" ADD CONSTRAINT "kpi_period_norms_period_id_kpi_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."kpi_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "kpi_period_norms_uq" ON "kpi_period_norms" USING btree ("period_id","part","criterion_code");--> statement-breakpoint
ALTER TABLE "kpi_submissions" ADD CONSTRAINT "kpi_submissions_type_chk" CHECK ("kpi_submissions"."type" in ('evidence', 'dispute', 'appeal'));--> statement-breakpoint
ALTER TABLE "kpi_rating_snapshots" ADD CONSTRAINT "kpi_rating_snapshots_reason_chk" CHECK ("kpi_rating_snapshots"."reason" in ('close', 'manual', 'appeal'));--> statement-breakpoint
-- D-123: mavjud B-model versiyalari eski og'irlikli formulada qoladi (ma'lumot buzilmaydi); yangi ish beruvchi modellari — 100 ballik yig'indi.
UPDATE "kpi_model_versions" SET "policy" = coalesce("policy", '{}'::jsonb) || '{"bScoring":"weighted"}'::jsonb WHERE "model_id" IN (SELECT "id" FROM "kpi_models" WHERE "part" = 'B') AND ("policy"->>'bScoring') IS NULL;
