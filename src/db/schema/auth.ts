/**
 * B2 — auth, xavfsizlik va HEMIS chiquvchi limitator jadvallari (ARCHITECTURE §6 #6–13 + BRIEF "HEMIS rate-limit").
 *
 * users, user_identities, sessions, user_roles, hemis_tutor_tokens, integration_secrets, audit_log,
 * security_incidents, ip_blocks — §6 bo'yicha.
 * Qo'shimcha (BRIEF direktor qoidalari, §6 da nomi yo'q — B2.md / QUESTIONS orqali Q ga e'lon qilingan):
 *   rate_limit_hits      — kiruvchi rate-limit (login lockout) — jarayonlararo, Postgres'da.
 *   hemis_rate_state     — HEMIS chiquvchi limitator holati (keyingi slot, circuit breaker pauzasi).
 *   hemis_rate_leases    — HEMIS parallel so'rovlar (concurrency) ijarasi, muddati bilan (jarayon o'lsa ham bo'shaydi).
 *   hemis_request_log    — har HEMIS chaqiruvi jurnali (token/PII yo'q).
 *
 * FK'lar B1 jadvallariga (`employees`, `departments`) Sprint 1 da qo'shiladi (B1 people.ts/org.ts barqaror bo'lgach) —
 * hozircha ustunlar uuid, FK'siz (parallel ishda typecheck sinmasligi uchun).
 */
import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { inList, pk, timestamps, tstz } from "./_shared";

// ---------------------------------------------------------------------------------------------
// Konstantalar (rbac.ts va servislar shu yerdan oladi — bitta manba)
// ---------------------------------------------------------------------------------------------

export const ROLES = [
  "superadmin",
  "admin",
  "leadership",
  "commission",
  "commission_chair",
  "prevention_inspector",
  "dean",
  "tutor",
] as const;
export type Role = (typeof ROLES)[number];

export const SCOPE_KINDS = ["global", "faculty", "self"] as const;
export type ScopeKind = (typeof SCOPE_KINDS)[number];

export const ROLE_SOURCES = ["admin", "hemis_tutor", "seed"] as const;
export type RoleSource = (typeof ROLE_SOURCES)[number];

export const USER_STATUSES = ["pending", "active", "blocked"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const IDENTITY_PROVIDERS = ["oauth_employee", "oauth_student", "tutor_api"] as const;
export type IdentityProvider = (typeof IDENTITY_PROVIDERS)[number];

export const AUTH_METHODS = ["oauth_employee", "tutor", "local"] as const;
export type AuthMethod = (typeof AUTH_METHODS)[number];

export const SECRET_STATUSES = ["unknown", "ok", "invalid", "rate_limited"] as const;
export type SecretStatus = (typeof SECRET_STATUSES)[number];

export const INTEGRATION_SECRET_KEYS = [
  "hemis.api_token",
  "hemis.oauth.employee.secret",
  "hemis.oauth.student.secret",
  "telegram.bot",
  "smtp",
  "ai.api_key",
  "yandex.maps",
  /** D-127: Yandex Geocoder HTTP API (akt — tashrif nuqtasi manzili; server-side). */
  "yandex.geocoder",
] as const;
export type IntegrationSecretKey = (typeof INTEGRATION_SECRET_KEYS)[number];

// ---------------------------------------------------------------------------------------------
// §6 #6 users
// ---------------------------------------------------------------------------------------------

export const users = pgTable(
  "users",
  {
    id: pk(),
    /** B1 `employees.id` (FK Sprint 1 da). */
    employeeId: uuid("employee_id").unique(),
    /** Kichik harfda (normalizeLogin). OAuth: HEMIS login; tyutor: HEMIS login; local: superadmin login. */
    login: text("login").notNull().unique(),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    pictureUrl: text("picture_url"),
    status: text("status").$type<UserStatus>().notNull().default("pending"),
    /** Faqat favqulodda lokal kirish (scrypt). Hech qachon API/logga chiqmaydi. */
    localPasswordHash: text("local_password_hash"),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    failedLogins: integer("failed_logins").notNull().default(0),
    lockedUntil: tstz("locked_until"),
    lastLoginAt: tstz("last_login_at"),
    lastLoginIp: text("last_login_ip"),
    /** Rol/status o'zgarsa +1 (revokeAllUserSessions bilan birga). */
    sessionsVersion: integer("sessions_version").notNull().default(1),
    ...timestamps,
  },
  (t) => [check("users_status_chk", inList(t.status, USER_STATUSES))],
);

// ---------------------------------------------------------------------------------------------
// §6 #7 user_identities — items[0] taqiqlangan: (provider, external_id) UNIQUE
// ---------------------------------------------------------------------------------------------

export const userIdentities = pgTable(
  "user_identities",
  {
    id: pk(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").$type<IdentityProvider>().notNull(),
    /** HEMIS `user.id` (OAuth) yoki `tutor.id` (Tutor API) — matn sifatida. */
    externalId: text("external_id").notNull(),
    lastSeenAt: tstz("last_seen_at"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("user_identities_provider_ext_uq").on(t.provider, t.externalId),
    index("user_identities_user_idx").on(t.userId),
    check("user_identities_provider_chk", inList(t.provider, IDENTITY_PROVIDERS)),
  ],
);

// ---------------------------------------------------------------------------------------------
// §6 #8 sessions — id = sha256(token) hex; token faqat cookie'da
// ---------------------------------------------------------------------------------------------

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authMethod: text("auth_method").$type<AuthMethod>().notNull(),
    /** Yaratilgan paytdagi users.sessions_version — mos kelmasa sessiya bekor. */
    sessionsVersion: integer("sessions_version").notNull().default(1),
    createdAt: tstz("created_at").notNull().defaultNow(),
    expiresAt: tstz("expires_at").notNull(),
    lastSeenAt: tstz("last_seen_at").notNull().defaultNow(),
    ip: text("ip"),
    userAgent: text("user_agent"),
  },
  (t) => [
    index("sessions_user_idx").on(t.userId),
    index("sessions_expires_idx").on(t.expiresAt),
    check("sessions_auth_method_chk", inList(t.authMethod, AUTH_METHODS)),
  ],
);

// ---------------------------------------------------------------------------------------------
// §6 #9 user_roles — scope har rol uchun alohida; bir nechta fakultet = bir nechta qator
// ---------------------------------------------------------------------------------------------

export const userRoles = pgTable(
  "user_roles",
  {
    id: pk(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<Role>().notNull(),
    scopeKind: text("scope_kind").$type<ScopeKind>().notNull(),
    /** B1 `departments.id` (fakultet; FK Sprint 1 da). scope_kind='faculty' bo'lsa majburiy. */
    facultyId: uuid("faculty_id"),
    source: text("source").$type<RoleSource>().notNull().default("admin"),
    /** Buyruq № va sana (komissiya, rais). */
    basisDoc: text("basis_doc"),
    validFrom: tstz("valid_from").notNull().defaultNow(),
    /** null — amalda. */
    validTo: tstz("valid_to"),
    grantedBy: uuid("granted_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("user_roles_user_idx").on(t.userId),
    uniqueIndex("user_roles_active_uq")
      .on(t.userId, t.role, sql`coalesce(${t.facultyId}, '00000000-0000-0000-0000-000000000000'::uuid)`)
      .where(sql`${t.validTo} is null`),
    check("user_roles_role_chk", inList(t.role, ROLES)),
    check("user_roles_scope_chk", inList(t.scopeKind, SCOPE_KINDS)),
    check("user_roles_source_chk", inList(t.source, ROLE_SOURCES)),
    check(
      "user_roles_faculty_chk",
      sql`(${t.scopeKind} = 'faculty') = (${t.facultyId} is not null)`,
    ),
  ],
);

// ---------------------------------------------------------------------------------------------
// §6 #10 hemis_tutor_tokens — seal() bilan (aad = tutor_token:<userId>)
// ---------------------------------------------------------------------------------------------

export const hemisTutorTokens = pgTable("hemis_tutor_tokens", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenSealed: text("token_sealed").notNull(),
  refreshSealed: text("refresh_sealed"),
  expiresAt: tstz("expires_at").notNull(),
  lastError: text("last_error"),
  ...timestamps,
});

// ---------------------------------------------------------------------------------------------
// §6 #11 integration_secrets — qiymat faqat yoziladi; UI'da faqat hint (oxirgi 4)
// ---------------------------------------------------------------------------------------------

export const integrationSecrets = pgTable(
  "integration_secrets",
  {
    key: text("key").$type<IntegrationSecretKey>().primaryKey(),
    sealed: text("sealed").notNull(),
    hint: text("hint"),
    /** client_id, base_url kabi sir bo'lmagan sozlamalar. */
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").$type<SecretStatus>().notNull().default("unknown"),
    lastCheckedAt: tstz("last_checked_at"),
    keyVersion: integer("key_version").notNull().default(1),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("integration_secrets_key_chk", inList(t.key, INTEGRATION_SECRET_KEYS)),
    check("integration_secrets_status_chk", inList(t.status, SECRET_STATUSES)),
  ],
);

// ---------------------------------------------------------------------------------------------
// §6 #12 audit_log — append-only
// ---------------------------------------------------------------------------------------------

export const auditLog = pgTable(
  "audit_log",
  {
    id: pk(),
    at: tstz("at").notNull().defaultNow(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorLabel: text("actor_label"),
    actorRoles: text("actor_roles").array(),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    facultyId: uuid("faculty_id"),
    before: jsonb("before").$type<Record<string, unknown>>(),
    after: jsonb("after").$type<Record<string, unknown>>(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    requestId: text("request_id"),
  },
  (t) => [
    index("audit_at_idx").on(t.at),
    index("audit_entity_idx").on(t.entity, t.entityId),
    index("audit_actor_idx").on(t.actorUserId),
    index("audit_faculty_idx").on(t.facultyId),
  ],
);

// ---------------------------------------------------------------------------------------------
// §6 #13 security_incidents, ip_blocks (karvon'dan)
// ---------------------------------------------------------------------------------------------

export const securityIncidents = pgTable(
  "security_incidents",
  {
    id: pk(),
    at: tstz("at").notNull().defaultNow(),
    ip: text("ip").notNull(),
    kind: text("kind").notNull(),
    field: text("field"),
    sample: text("sample"),
    userAgent: text("user_agent"),
    origin: text("origin"),
    path: text("path"),
    blocked: boolean("blocked").notNull().default(false),
  },
  (t) => [index("security_incidents_at_idx").on(t.at), index("security_incidents_ip_idx").on(t.ip, t.at)],
);

export const ipBlocks = pgTable(
  "ip_blocks",
  {
    ip: text("ip").primaryKey(),
    until: tstz("until").notNull(),
    reason: text("reason").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("ip_blocks_until_idx").on(t.until)],
);

// ---------------------------------------------------------------------------------------------
// Kiruvchi rate-limit (jarayonlararo): sirpanuvchi oyna — har urinish bitta qator.
// Kalit: `tutor_login:ip:<ip>`, `tutor_login:login:<login>`, `oauth:ip:<ip>` ... (login kichik harfda).
// ---------------------------------------------------------------------------------------------

export const rateLimitHits = pgTable(
  "rate_limit_hits",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    key: text("key").notNull(),
    at: tstz("at").notNull().defaultNow(),
  },
  (t) => [index("rate_limit_hits_key_at_idx").on(t.key, t.at)],
);

// ---------------------------------------------------------------------------------------------
// HEMIS chiquvchi limitator (BRIEF: yagona, jarayonlararo, Postgres). Kalit: 'hemis' (limit IP bo'yicha — bitta holat)
// ---------------------------------------------------------------------------------------------

export const hemisRateState = pgTable("hemis_rate_state", {
  bucket: text("bucket").primaryKey(),
  /** Keyingi so'rov boshlanishi mumkin bo'lgan eng erta vaqt (slot rejalashtirish, 1000/MAX_RPS ms qadam). */
  nextSlotAt: tstz("next_slot_at").notNull().defaultNow(),
  /** Circuit breaker: shu vaqtgacha bucket'dagi BARCHA chaqiruvlar to'xtatiladi (429 → ≥ 60 s). */
  pausedUntil: tstz("paused_until"),
  pauseReason: text("pause_reason"),
  last429At: tstz("last_429_at"),
  /** Oxirgi oynadagi 5xx/timeout soni (1 daqiqada 10 → 60 s pauza). */
  failWindowStart: tstz("fail_window_start"),
  failCount: integer("fail_count").notNull().default(0),
  updatedAt: tstz("updated_at").notNull().defaultNow(),
});

export const hemisRateLeases = pgTable(
  "hemis_rate_leases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bucket: text("bucket").notNull(),
    acquiredAt: tstz("acquired_at").notNull().defaultNow(),
    /** Jarayon o'lib qolsa ijara shu vaqtda o'z-o'zidan bo'shaydi. */
    expiresAt: tstz("expires_at").notNull(),
  },
  (t) => [index("hemis_rate_leases_bucket_idx").on(t.bucket, t.expiresAt)],
);

/** Har HEMIS chaqiruvi. Query'dan maxfiy parametrlar olib tashlanadi; token/sarlavha/tana YOZILMAYDI. */
export const hemisRequestLog = pgTable(
  "hemis_request_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: tstz("at").notNull().defaultNow(),
    bucket: text("bucket").notNull(),
    method: text("method").notNull(),
    /** Yo'l + tozalangan query (passport_*, tutor_pin, pinfl, token, password, code, client_secret olib tashlangan). */
    endpoint: text("endpoint").notNull(),
    /** null — tarmoq xatosi/timeout. */
    status: integer("status"),
    durationMs: integer("duration_ms").notNull(),
    rateLimited: boolean("rate_limited").notNull().default(false),
    /** HemisError kodi (RATE_LIMITED, CAPTCHA_REQUIRED, TIMEOUT, ...). */
    errorCode: text("error_code"),
    attempt: integer("attempt").notNull().default(1),
  },
  (t) => [index("hemis_request_log_at_idx").on(t.at), index("hemis_request_log_429_idx").on(t.rateLimited, t.at)],
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type UserIdentity = typeof userIdentities.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type UserRole = typeof userRoles.$inferSelect;
export type HemisTutorToken = typeof hemisTutorTokens.$inferSelect;
export type IntegrationSecret = typeof integrationSecrets.$inferSelect;
export type AuditEntry = typeof auditLog.$inferSelect;
export type SecurityIncident = typeof securityIncidents.$inferSelect;
export type IpBlock = typeof ipBlocks.$inferSelect;
export type HemisRequestLog = typeof hemisRequestLog.$inferSelect;
