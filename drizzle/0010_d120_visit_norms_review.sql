CREATE TABLE "student_zones" (
	"student_id" uuid PRIMARY KEY NOT NULL,
	"living_status_code" text NOT NULL,
	"set_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "visit_norm_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"match" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "visit_norms" (
	"category_id" uuid NOT NULL,
	"period_id" uuid NOT NULL,
	"required_count" smallint DEFAULT 0 NOT NULL,
	"offline_required" boolean DEFAULT true NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "visit_norms_category_id_period_id_pk" PRIMARY KEY("category_id","period_id"),
	CONSTRAINT "visit_norms_count_chk" CHECK ("visit_norms"."required_count" between 0 and 10)
);
--> statement-breakpoint
DROP INDEX "visit_files_file_uq";--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "review_status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "reviewed_by" uuid;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "review_note" text;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "auto_approved" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "review_flags" jsonb;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "household_id" uuid;--> statement-breakpoint
ALTER TABLE "student_zones" ADD CONSTRAINT "student_zones_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_norms" ADD CONSTRAINT "visit_norms_category_id_visit_norm_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."visit_norm_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_norms" ADD CONSTRAINT "visit_norms_period_id_kpi_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."kpi_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "visit_norm_categories_code_uq" ON "visit_norm_categories" USING btree ("code") WHERE "visit_norm_categories"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "visit_norms_period_idx" ON "visit_norms" USING btree ("period_id");--> statement-breakpoint
CREATE UNIQUE INDEX "visit_files_visit_file_uq" ON "visit_files" USING btree ("visit_id","file_id");--> statement-breakpoint
CREATE INDEX "visit_files_file_idx" ON "visit_files" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "visits_review_idx" ON "visits" USING btree ("review_status","visited_at");--> statement-breakpoint
CREATE INDEX "visits_household_idx" ON "visits" USING btree ("household_id");--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_review_status_chk" CHECK ("visits"."review_status" in ('pending', 'approved', 'rejected'));--> statement-breakpoint
-- D-120: standart kategoriyalar (admin Sozlamalar → Tashrif normalari'da o'zgartiradi). Normalar (soni) — admin belgilaydi, urug' YO'Q.
INSERT INTO "visit_norm_categories" ("code", "name", "match", "sort_order") VALUES
  ('dorm', 'TTJ (yotoqxona)', '{"accommodation":["15"]}', 1),
  ('rent', 'Ijara', '{"accommodation":["14"]}', 2),
  ('own_home', 'O''z uyi', '{"accommodation":["11"]}', 3),
  ('relative', 'Qarindosh uyi', '{"accommodation":["12","13"]}', 4),
  ('zone_green', 'Yashil hudud', '{"livingStatus":["11"]}', 5),
  ('zone_yellow', 'Sariq hudud', '{"livingStatus":["12"]}', 6),
  ('zone_red', 'Qizil hudud', '{"livingStatus":["13"]}', 7),
  ('unknown', 'Noma''lum (ma''lumot yo''q)', '{"fallback":true}', 8);--> statement-breakpoint
INSERT INTO "metric_defs" ("key", "name", "unit", "tab", "higher_is_better") VALUES ('visits.norm_fulfillment_pct', '{"uz":"Tashrif normasi bajarilishi"}', 'pct', 'kpi', true) ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
-- D-120: mavjud tashriflar standart avto-qabul shartlari bo'yicha qayta baholanadi (aniqlik ≤ 100 m, talaba manzilidan ≤ far_km,
-- manzil koordinatasi yo'q → pending, photo_required bo'lsa jonli surat, geo/capture belgilari yo'q). Boshqa maydonlar o'zgarmaydi.
WITH cfg AS (
  SELECT coalesce((SELECT CASE WHEN jsonb_typeof(value) = 'number' THEN (value)::text::numeric ELSE (value->>'km')::numeric END FROM app_settings WHERE key = 'visits.far_km'), 3) AS far_km
), s AS (
  SELECT v.id, array_remove(ARRAY[
      CASE WHEN v.geo_lat IS NULL OR v.geo_lng IS NULL THEN 'geo_missing' END,
      CASE WHEN v.geo_lat IS NOT NULL AND (v.geo_accuracy_m IS NULL OR v.geo_accuracy_m > 100) THEN 'geo_accuracy' END,
      CASE WHEN v.geo_lat IS NOT NULL AND (st.geo_lat IS NULL OR st.geo_lng IS NULL) THEN 'no_student_geo' END,
      CASE WHEN v.geo_lat IS NOT NULL AND st.geo_lat IS NOT NULL AND st.geo_lng IS NOT NULL
        AND 2 * 6371 * asin(least(1, sqrt(power(sin(radians((st.geo_lat - v.geo_lat)::float8) / 2), 2)
          + cos(radians(v.geo_lat::float8)) * cos(radians(st.geo_lat::float8)) * power(sin(radians((st.geo_lng - v.geo_lng)::float8) / 2), 2)))) > (SELECT far_km FROM cfg)
        THEN 'far' END,
      CASE WHEN v.photo_required AND NOT EXISTS (
        SELECT 1 FROM visit_files vf JOIN files f ON f.id = vf.file_id AND f.deleted_at IS NULL
         WHERE vf.visit_id = v.id AND vf.kind = 'photo' AND vf.source = 'live_camera') THEN 'no_photo' END,
      CASE WHEN coalesce(jsonb_array_length(v.geo_flags), 0) > 0 THEN 'geo_flags' END,
      CASE WHEN EXISTS (SELECT 1 FROM visit_files vf WHERE vf.visit_id = v.id AND coalesce(jsonb_array_length(vf.capture_flags), 0) > 0) THEN 'capture_flags' END
    ]::text[], NULL) AS flags
  FROM visits v JOIN students st ON st.id = v.student_id
)
UPDATE "visits" v SET
  review_flags = to_jsonb(s.flags),
  review_status = CASE WHEN cardinality(s.flags) = 0 THEN 'approved' ELSE 'pending' END,
  auto_approved = cardinality(s.flags) = 0,
  reviewed_at = CASE WHEN cardinality(s.flags) = 0 THEN now() END
FROM s WHERE s.id = v.id AND v.reviewed_by IS NULL;
