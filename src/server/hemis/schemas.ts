/**
 * HEMIS javob sxemalari (zod, §10.1): kerakli maydonlar qat'iy, qolgani `strip` (zod object standarti).
 * `passport_*`, PINFL (`tutor_pin`) bu sxemalarda YO'Q — ular hech qachon DB/log/frontga o'tmaydi
 * (sync PINFL'ni faqat xotirada HMAC qiladi — B1 o'z sxemasida).
 */
import { z } from "zod";

const idLike = z.union([z.number().int(), z.string().regex(/^\d+$/)]).transform((v) => Number(v));
const optStr = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => (v === null || v === undefined || v === "" ? null : String(v)));

// ---------------------------------------------------------------------------- OAuth

export const oauthTokenSchema = z.object({
  access_token: z.string().min(8).max(4096),
  token_type: z.string().optional(),
  expires_in: z.coerce.number().optional(),
});
export type OAuthToken = z.infer<typeof oauthTokenSchema>;

export const oauthUserSchema = z.object({
  id: idLike,
  uuid: optStr,
  // HEMIS ba'zan `type`ni bermaydi yoki katta harf bilan beradi (shablon: views.py:435) — portal bo'yicha to'ldiriladi.
  type: z.preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() : v), z.enum(["employee", "student"])).optional(),
  name: z.string().max(300).optional(),
  login: z.union([z.string(), z.number()]).transform((v) => String(v)).optional(),
  picture: optStr,
  email: optStr,
  phone: optStr,
  university_id: idLike.optional().nullable(),
  /** Talaba portali (so'rovnoma guruhi). */
  groups: z.array(z.object({ id: idLike, name: z.string().optional() })).optional(),
});
export type OAuthUser = z.infer<typeof oauthUserSchema>;

// ---------------------------------------------------------------------------- Tutor API

export const tutorLoginSchema = z.object({
  token: z.string().min(8).max(8192),
  refresh_token: z.string().min(8).max(8192).optional().nullable(),
});
export type TutorLoginResult = z.infer<typeof tutorLoginSchema>;

export const tutorGroupSchema = z.object({
  id: idLike,
  name: z.string().max(200),
  department: z.object({ id: idLike, name: z.string().optional() }).optional().nullable(),
});

export const tutorProfileSchema = z.object({
  tutor: z.object({
    id: idLike,
    full_name: z.string().min(1).max(300),
    email: optStr,
    telephone: optStr,
  }),
  groups: z.array(tutorGroupSchema).default([]),
  statistics: z.record(z.string(), z.unknown()).optional(),
});
export type TutorProfile = z.infer<typeof tutorProfileSchema>;

// ---------------------------------------------------------------------------- Backend API (B1 sync uchun bazaviy)

/** Ro'yxat elementi — kamida `id`; qolgan maydonlar B1 o'z sxemasi bilan tekshiradi (`passthrough` emas — B1 parse qiladi). */
export const backendItemSchema = z.object({ id: idLike }).loose();
export type BackendItem = z.infer<typeof backendItemSchema>;
