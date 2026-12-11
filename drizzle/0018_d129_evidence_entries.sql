CREATE TABLE "kpi_evidence_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"title" text NOT NULL,
	"note" text,
	"event_date" date,
	"sort" integer DEFAULT 0 NOT NULL,
	"counted" boolean,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	CONSTRAINT "kpi_evidence_entries_title_chk" CHECK (char_length("kpi_evidence_entries"."title") between 1 and 150)
);
--> statement-breakpoint
ALTER TABLE "kpi_evidence_items" ADD COLUMN "entry_id" uuid;--> statement-breakpoint
-- D-129 ma'lumot ko'chirish: mavjud dalil (type = evidence) fayl elementlarining HAR BIRI o'z yozuviga (sarlavha = tavsif/text_value,
-- bo'sh bo'lsa asl fayl nomi; sana, yaratilgan vaqt, yuklagan foydalanuvchi saqlanadi). Savatdagi fayl yozuvi ham savatda (deleted_at/by).
-- Fayl qatorlari, text_value (fayl sarlavhasi) va boshqa elementlar O'ZGARMAYDI — ma'lumot yo'qolmaydi.
UPDATE "kpi_evidence_items" i SET "entry_id" = gen_random_uuid()
  FROM "kpi_submissions" s
  WHERE s."id" = i."submission_id" AND s."type" = 'evidence' AND i."kind" = 'file' AND i."file_id" IS NOT NULL AND i."entry_id" IS NULL;--> statement-breakpoint
INSERT INTO "kpi_evidence_entries" ("id", "submission_id", "title", "event_date", "sort", "created_by", "created_at", "updated_at", "deleted_at", "deleted_by")
  SELECT i."entry_id", i."submission_id",
    left(coalesce(nullif(btrim(regexp_replace(coalesce(i."text_value", ''), '\s+', ' ', 'g')), ''), nullif(btrim(f."original_name"), ''), 'Hujjat'), 150),
    i."event_date",
    (row_number() OVER (PARTITION BY i."submission_id" ORDER BY i."created_at", i."id"))::int,
    f."uploaded_by", i."created_at", i."updated_at", f."deleted_at", f."deleted_by"
  FROM "kpi_evidence_items" i LEFT JOIN "files" f ON f."id" = i."file_id"
  WHERE i."entry_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "kpi_evidence_entries" ADD CONSTRAINT "kpi_evidence_entries_submission_id_kpi_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."kpi_submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "kpi_evidence_entries_sub_idx" ON "kpi_evidence_entries" USING btree ("submission_id","sort");--> statement-breakpoint
ALTER TABLE "kpi_evidence_items" ADD CONSTRAINT "kpi_evidence_items_entry_id_kpi_evidence_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."kpi_evidence_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "kpi_evidence_items_entry_idx" ON "kpi_evidence_items" USING btree ("entry_id");