-- D-121: ikki bosqichli kirish (2FA) foydalanuvchi qarori bilan bekor qilindi. Dev bazada avvalgi 0011 varianti bilan
-- yaratilgan 2FA jadvallari va sessions.mfa_pending ustuni olib tashlanadi (yangi bazada — hech narsa qilmaydi).
DROP TABLE IF EXISTS "mfa_challenges";--> statement-breakpoint
DROP TABLE IF EXISTS "mfa_backup_codes";--> statement-breakpoint
DROP TABLE IF EXISTS "mfa_trusted_devices";--> statement-breakpoint
DROP TABLE IF EXISTS "user_mfa";--> statement-breakpoint
ALTER TABLE "sessions" DROP COLUMN IF EXISTS "mfa_pending";
