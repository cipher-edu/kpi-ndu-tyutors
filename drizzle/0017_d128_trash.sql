ALTER TABLE "visits" ADD COLUMN "deleted_by" uuid;--> statement-breakpoint
ALTER TABLE "kpi_model_versions" ADD COLUMN "deleted_by" uuid;--> statement-breakpoint
ALTER TABLE "kpi_model_versions" ADD COLUMN "deleted_reason" text;--> statement-breakpoint
ALTER TABLE "kpi_model_versions" ADD COLUMN "deleted_with_model" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "deleted_by" uuid;--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "deleted_reason" text;--> statement-breakpoint
ALTER TABLE "kpi_submissions" ADD COLUMN "deleted_by" uuid;--> statement-breakpoint
ALTER TABLE "kpi_submissions" ADD COLUMN "deleted_reason" text;--> statement-breakpoint
ALTER TABLE "parent_contacts" ADD COLUMN "deleted_by" uuid;--> statement-breakpoint
ALTER TABLE "parent_contacts" ADD COLUMN "deleted_reason" text;