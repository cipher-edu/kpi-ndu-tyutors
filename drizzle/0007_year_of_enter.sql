ALTER TABLE "students" ADD COLUMN IF NOT EXISTS "year_of_enter" smallint;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "student_contracts_student_id_idx" ON "student_contracts" USING btree ("student_id");--> statement-breakpoint
ALTER TABLE "students" DROP CONSTRAINT IF EXISTS "students_year_of_enter_chk";--> statement-breakpoint
ALTER TABLE "students" ADD CONSTRAINT "students_year_of_enter_chk" CHECK ("students"."year_of_enter" is null or ("students"."year_of_enter" between 1950 and 2100));
