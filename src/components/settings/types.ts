/**
 * F3 · Sozlamalar DTO'lari — ARCHITECTURE §9.2 "Sozlamalar" / "Foydalanuvchi" shartnomasi (`{data}` konverti ichidagi `T`).
 * B3 `docs/API.md` e'lon qilgach shu fayl moslashtiriladi; UI faqat shu tiplarni biladi.
 */
import type { FeatureFlagKey } from "@/server/settings";

export type { FeatureFlagKey };

/* ── Integratsiyalar: `GET /settings/integrations` — sir HECH QACHON qaytmaydi ── */
export type IntegrationKey = "hemis_oauth_employee" | "hemis_oauth_student" | "hemis_api" | "telegram" | "smtp" | "ai" | "yandex_maps" | "yandex_geocoder";
export type SecretStatus = "unknown" | "ok" | "invalid" | "rate_limited";

export type IntegrationDto = {
  key: IntegrationKey;
  configured: boolean;
  /** Oxirgi 4 belgi (yoki null). To'liq qiymat hech qachon. */
  hint: string | null;
  source: "env" | "db" | null;
  updatedAt: string | null;
  updatedBy: string | null;
  status: SecretStatus;
  lastCheck: { at: string; ok: boolean; ms: number | null; message: string | null } | null;
  /** Ochiq (sir bo'lmagan) sozlamalar: OAuth client_id, Telegram chat nomi va h.k. */
  publicConfig?: { clientId?: string | null; label?: string | null };
  /** OAuth: oxirgi muvaffaqiyatli kirish. */
  lastLoginAt?: string | null;
};

/* ── HEMIS so'rovlari: `GET /settings/hemis-requests?minutes=60` (BRIEF qoida 8, §10.1) — B3 servisi shakli ── */
export type { HemisRequestsDto } from "@/server/monitoring";

/* ── Funksiya kalitlari: `GET /settings/feature-flags`, `PUT /settings/feature-flags/:key` ── */
export type FeatureFlagDto = {
  key: FeatureFlagKey;
  enabled: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
  /** Optimistik qulf (409). */
  version: number;
};

/* ── Foydalanuvchilar: B3 `docs/API.md` §5 (amalga oshirilgan) — tiplar B3 servisidan (`import type`) ── */
import type { RoleDto as ApiRoleDto, UserDto as ApiUserDto } from "@/server/org/users";

export type UserStatus = "pending" | "active" | "blocked";
export type RoleCode = "superadmin" | "admin" | "leadership" | "commission" | "commission_chair" | "prevention_inspector" | "dean" | "tutor";
export type UserRoleDto = ApiRoleDto;
export type UserDto = ApiUserDto;
/** `GET /users/:id` — qo'shimcha maydonlar. */
export type UserDetailDto = UserDto & {
  roleHistory: UserRoleDto[];
  identities: { id: string; provider: string; externalId: string; lastSeenAt: string | null; createdAt: string }[];
};
export type FacultyOption = { id: string; label: string };

/* ── Sinxronlash: `GET /api/v1/sync/status` (B3 `getSyncStatus`, to'liq javob — `integrations.read`/`sync.run`) ── */
import type { SyncStatusDto } from "@/server/monitoring";

export type SyncFullDto = Extract<SyncStatusDto, { scope: "full" }>;
export type SyncResourceDto = SyncFullDto["resources"][number];
export type SyncRunDto = SyncFullDto["runs"][number];
export type SyncErrorDto = SyncFullDto["errors"][number];
export type SyncConflictDto = SyncFullDto["conflicts"]["items"][number];
export type SyncResourceState = SyncResourceDto["state"];
/** Sahifa uchun: holat + HEMIS integratsiyasi flagi (o'chiq bo'lsa tugmalar o'chiq). */
export type SyncOverviewDto = SyncFullDto & { hemisEnabled: boolean };

/** Yuklash natijasi (4 holat: ma'lumot / bo'sh — `data` bo'sh massiv / xato). */
export type Loaded<T> = { ok: true; data: T; asOf: string } | { ok: false; status: number; message: string; requestId?: string };
