# A1 — Tizim arxitekturasi va ma'lumotlar modeli (Tyutor ERP)

> Muallif: A1 (senior arxitektor — tizim va ma'lumotlar). Sana: 2026-12-10.
> Manba: `docs/reference/BRIEF.md` (yagona haqiqat), `docs/reference/hemis-openapi.json`, `~/Desktop/karvon-admin` (namuna, faqat o'qildi).
> Holat: **loyiha (draft v1)** — B1/B2/B3 implementatsiya paytida aniqlashtirishi mumkin, lekin jadval/ustun nomlarini o'zgartirishni `docs/board/DECISIONS.md` orqali kelishing.

---

## 0. Qisqa javob: HEMIS callback URL va "boshqa kalit" (foydalanuvchi savoli)

HEMIS bilan **ikki xil, bir-biridan mustaqil** ulanish bor — ularni aralashtirmang:

| # | Maqsad | HEMIS tomonda nima beriladi | Bizda qayerda ishlatiladi | Saqlash |
|---|---|---|---|---|
| 1 | **Kirish (auth, OAuth2 Authorization Code)** — xodim/tyutor va talaba "HEMIS orqali kirish" | `client_id` + `client_secret` (har portal uchun alohida: xodim `hemis.nspi.uz`, talaba `student.nspi.uz`) va **ro'yxatdan o'tkazilgan callback (redirect_uri)** | faqat `src/server/auth/hemis-oauth.ts` | `.env` (`HEMIS_EMPLOYEE_CLIENT_ID`, `HEMIS_EMPLOYEE_CLIENT_SECRET`, `HEMIS_STUDENT_CLIENT_ID`, `HEMIS_STUDENT_CLIENT_SECRET`) |
| 2 | **Ma'lumot yuklash (sinxronlash)** — `/v1/data/*` Backend API | Alohida **"API User" Bearer token** (admin panelda yaratiladigan API foydalanuvchi kaliti). Bu OAuth emas, callback kerak emas | faqat `src/server/hemis/client.ts` (server/worker) | `integration_tokens` jadvalida AES-256-GCM bilan shifrlangan (UI'da faqat "yangilash", qiymat ko'rsatilmaydi); zaxira — `.env` `HEMIS_DATA_API_TOKEN` |

**Callback URL (HEMIS OAuth client sozlamasiga aynan shunday yoziladi):**

| Muhit | Xodim portali (`hemis.nspi.uz`) client | Talaba portali (`student.nspi.uz`) client |
|---|---|---|
| Production | `https://<TYUTOR_DOMAIN>/api/auth/hemis/employee/callback` | `https://<TYUTOR_DOMAIN>/api/auth/hemis/student/callback` |
| Dev (lokal) | `http://localhost:3200/api/auth/hemis/employee/callback` | `http://localhost:3200/api/auth/hemis/student/callback` |

- `<TYUTOR_DOMAIN>` — universitet bergan domen (masalan `tyutor.nspi.uz`; yakuniy qiymatni direktor tasdiqlaydi). Production'da faqat **https**.
- `redirect_uri` **belgima-belgi** HEMIS'dagi ro'yxat bilan bir xil bo'lishi shart (oxiridagi `/`, port, http/https). U `.env` dagi `APP_URL` dan yasaladi: `${APP_URL}/api/auth/hemis/${portal}/callback` — so'rovdagi `Host` sarlavhasidan EMAS (host-header injection oldini olish).
- Agar HEMIS bitta client'ga faqat bitta callback qabul qilsa — har portal uchun alohida client yaratiladi (yuqoridagi jadval). Agar ikkala portal bitta client bilan ishlasa ham yo'llar alohida qoladi (portal `state` bilan ham tekshiriladi).
- Oqim: `GET /api/auth/hemis/{portal}/start` → `state` + PKCE `code_verifier` httpOnly cookie'ga (10 daqiqa) → HEMIS `/oauth/authorize?response_type=code&client_id&redirect_uri&state[&code_challenge]` → **callback**: `state` cookie bilan solishtiriladi → `POST /oauth/access-token` (form-urlencoded) → `GET /oauth/api/user` → bazadagi `users`/`employees` bilan **aniq** moslashtirish (`hemis_employee_id`/`login`; topilmasa — kirish rad, avtomatik rol YO'Q) → bizning sessiya cookie (httpOnly, Secure, SameSite=Lax) → `/` ga redirect. HEMIS access token frontga/URL'ga hech qachon chiqmaydi.
- Talaba portali callback faqat **anonim so'rovnoma** uchun (talaba identifikatori faqat "ovoz berdi" belgisi uchun ishlatiladi, §3.10).
- 2-kalit (Data API token) **foydalanuvchi sessiyasiga bog'liq emas**: worker uni o'zi ishlatadi; u bilan login qilinmaydi va u hech qachon brauzerga uzatilmaydi.

---

## 1. Umumiy arxitektura

```
Brauzer (RSC + client komponentlar)
   │  httpOnly sessiya cookie
   ▼
Next.js 15 (App Router, standalone, port 3200)
   ├─ src/app/(app)/**         — ekranlar (Server Components + Server Actions)
   ├─ src/app/api/v1/**        — REST (eksport, integratsiya, mobil keyin)
   ├─ src/app/api/auth/hemis/* — OAuth start/callback
   ├─ src/app/s/[token]        — anonim so'rovnoma (login shart emas)
   ▼
src/server/<domain>/*  (yagona biznes qatlami: zod → rbac/scope → service → repo(Drizzle) → audit)
   ▼
PostgreSQL (prod) / PGlite socket (dev)
   ▲
Worker jarayoni (alohida Node process, xuddi shu kod bazasi: `npm run worker`)
   ├─ HEMIS sinxronlash (cron jadval, navbat = `jobs` jadvali, SKIP LOCKED)
   ├─ KPI avtomatik hisoblash, reyting snapshot
   └─ bildirishnomalar yuborish
```

Asosiy tamoyillar:
1. **Bitta xizmat qatlami** — Server Actions va REST bir xil `src/server/<domain>/service.ts` ni chaqiradi (karvon-admin qoidasi).
2. **Scope server tomonda** — fakultet/tyutor cheklovi (`scopeFor(user)`) har repo so'rovida; UI faqat yashiradi.
3. **HEMIS — manba, biz — kesh + o'z domenimiz.** HEMIS'dan kelgan ma'lumot `hemis_*` ustunlarida, o'zimiz yaratgan (KPI, dalil, tasdiq) — alohida jadvallarda. Sinxronlash bizning ma'lumotni hech qachon o'chirmaydi.
4. **Normativ o'zgarmaslik** — KPI model versiyasi `published` bo'lgach o'zgarmaydi; o'zgarish = yangi versiya, keyingi davrdan.
5. **PII minimal** — `passport_pin`/`passport_number` saqlanmaydi (faqat moslashtirish uchun HMAC hash, §3.4).
6. **Idempotentlik** — sinxronlash, hisoblash, snapshot — qayta ishga tushirilsa natija bir xil (upsert + tabiiy kalitlar).

---

## 2. Papka tuzilmasi va egalik

```
tyutor-erp/
├─ src/
│  ├─ app/
│  │  ├─ (app)/                         # sessiya talab qiladi; layout = ERP qobig'i
│  │  │  ├─ layout.tsx                  # D1
│  │  │  ├─ page.tsx                    # Universitet dashboard (tablar: umumiy, risk, ijtimoiy, reyting, tyutor-kpi) F1
│  │  │  ├─ dashboard/[tab]/            # F1
│  │  │  ├─ monitoring/[tab]/           # Tyutor monitoringi (9 tab) F1
│  │  │  ├─ tutors/ , tutors/[id]/      # Tyutorlar ro'yxati, profil, KPI tahlili paneli F2
│  │  │  ├─ students/ , students/[id]/  # talaba kartasi (kesh) F2
│  │  │  ├─ visits/                     # Tashriflar F2
│  │  │  ├─ kpi/                        # mening KPI'm (tyutor), dalil yuklash F3
│  │  │  ├─ kpi/review/                 # komissiya/inspektor/dekan tasdiqlash navbati F3
│  │  │  ├─ kpi/rating/ , kpi/rewards/  # reyting, rag'batlantirish F3
│  │  │  ├─ surveys/                    # so'rovnomalar boshqaruvi F3
│  │  │  ├─ reports/                    # eksport (Excel/PDF) F1
│  │  │  └─ settings/                   # models, periods, weights, features, integrations, users, audit, sync F3 (+F2 users)
│  │  ├─ login/                         # login/parol + "HEMIS orqali kirish" F2 (+B2 action)
│  │  ├─ s/[token]/                     # anonim so'rovnoma sahifasi F3
│  │  └─ api/
│  │     ├─ auth/hemis/[portal]/{start,callback}/route.ts   # B2
│  │     ├─ v1/**                       # REST (B3)
│  │     └─ health/route.ts             # B3
│  ├─ server/
│  │  ├─ auth/        # sessiya, login, HEMIS OAuth, tyutor login (ver1/tutor/auth) B2
│  │  ├─ security/    # rate-limit, ids, audit, secret-box, sanitize B2
│  │  ├─ rbac.ts      # rollar → ruxsatlar, scopeFor() B2
│  │  ├─ http/        # handler, errors, response, query, validation (karvon uslubi) B3
│  │  ├─ hemis/       # client.ts (Data API + Tutor API), mappers, sync/*.ts, rate limiter B1
│  │  ├─ org/         # fakultet, kafedra, guruh, xodim, tyutor, biriktirish B3
│  │  ├─ students/    # talaba keshi, filtrlar, risk B3
│  │  ├─ visits/      # tashriflar B3
│  │  ├─ monitoring/  # snapshot o'qish, agregatlar (9 tab) B3
│  │  ├─ kpi/         # models, periods, weights, evidence, approval, scoring/*, rating, rewards B1 (scoring) + B3 (CRUD/oqim)
│  │  ├─ surveys/     # anonim so'rovnoma B3 (+B2 tokenlar xavfsizligi)
│  │  ├─ settings/    # feature flags, integration tokens B2
│  │  ├─ notify/      # bildirishnomalar B3
│  │  ├─ jobs/        # navbat (jobs jadvali), scheduler, worker entry B1
│  │  └─ upload/      # fayl saqlash (dalillar) B3
│  ├─ db/
│  │  ├─ schema/_shared.ts  org.ts  people.ts  students.ts  visits.ts  hemis.ts  monitoring.ts
│  │  │         kpi.ts  kpi-evidence.ts  rating.ts  surveys.ts  settings.ts  notify.ts  jobs.ts   # B1
│  │  ├─ schema/auth.ts      # users, sessions, user_roles, oauth, audit_log, security_*  B2
│  │  ├─ schema.ts, client.ts, migrate.ts                                                  B1
│  │  └─ seed/ (kpi-656.ts, kpi-501.ts, roles.ts, demo.ts)                                 B1
│  ├─ components/ui/*      # UI kit D1
│  ├─ components/app/*     # domen komponentlari (KPI panel, jadval, chartlar) F1/F2/F3 (D2 maketlari asosida)
│  ├─ styles/tokens.css    # D1
│  ├─ middleware.ts        # B2
│  └─ worker.ts            # worker kirish nuqtasi B1
├─ drizzle/                # migratsiyalar B1
├─ tests/unit, tests/e2e, tests/api
└─ docs/ (architecture/*, board/*, DESIGN.md D1, UX.md D2)
```

### Egalik jadvali

| Papka / fayl | Mazmuni | Egasi |
|---|---|---|
| `src/db/schema/*` (auth.ts dan tashqari), `src/db/{schema,client,migrate}.ts`, `drizzle/`, `src/db/seed/*` | sxema, migratsiya, seed (656/501 modellari) | **B1** |
| `src/server/hemis/*`, `src/server/jobs/*`, `src/worker.ts`, `src/server/kpi/scoring/*` | HEMIS klient + sinxronlash, navbat/cron, avtomatik KPI hisoblash dvigateli | **B1** |
| `src/db/schema/auth.ts`, `src/server/auth/*`, `src/server/security/*`, `src/server/rbac.ts`, `src/server/settings/*`, `src/middleware.ts`, `src/app/api/auth/**` | sessiya, HEMIS OAuth, tyutor login, RBAC/scope, rate-limit, shifrlash, audit, feature flags, integratsiya tokenlari | **B2** |
| `src/server/{org,students,visits,monitoring,surveys,notify,upload}/*`, `src/server/kpi/*` (scoring'dan tashqari), `src/server/http/*`, `src/app/api/v1/**` | domen xizmatlari, REST, fayl yuklash, eksport | **B3** |
| `src/components/ui/*`, `src/styles/*`, `src/app/(app)/layout.tsx`, `docs/DESIGN.md` | dizayn tizimi, qobiq (sidebar, topbar, mavzu) | **D1** |
| `docs/UX.md`, maketlar, `src/components/app/*` vizual spesifikatsiyasi | ekran oqimlari, KPI tahlil paneli, tasdiqlash UX | **D2** |
| `src/app/(app)/{page,dashboard,monitoring,reports}/**` | dashboard, monitoring, hisobotlar | **F1** |
| `src/app/(app)/{tutors,students,visits}/**`, `src/app/login/*`, `settings/users` | tyutorlar, talabalar, tashriflar, login ekrani | **F2** |
| `src/app/(app)/{kpi,surveys}/**`, `src/app/s/**`, `settings/*` (users'dan tashqari) | KPI, dalil, tasdiqlash, reyting, rag'bat, so'rovnoma, sozlamalar | **F3** |
| `docs/architecture/A1-*` | tizim va ma'lumotlar arxitekturasi | **A1** |

Modul chegaralari (import qoidalari):
- `app/**` → faqat `server/<domain>/index.ts` (public API) va `components/*`. `db/*` ni to'g'ridan-to'g'ri import qilmaydi.
- `server/<domain>` → boshqa domenga faqat uning `index.ts` orqali. `server/hemis` — faqat `jobs`, `auth` (tyutor login) va `settings` (token tekshirish) dan chaqiriladi; UI so'rovi vaqtida HEMIS'ga sinxron murojaat qilinmaydi (istisno: tyutor tashrifni HEMIS'ga yuborish, §4.6).
- `server/kpi/scoring/*` — toza funksiyalar (DB'siz), kirish: ko'rsatkichlar + qoida JSON, chiqish: ball + "Hisob:" izohi. Unit test 100%.

---

## 3. Ma'lumotlar modeli (Drizzle, PostgreSQL)

### 3.0 Umumiy konventsiyalar
- PK: `id uuid default gen_random_uuid()` (`pk()` — karvon `_shared.ts`). HEMIS obyektlarida qo'shimcha `hemis_id integer UNIQUE` (tabiiy kalit, upsert uchun).
- `created_at`, `updated_at` (timestamptz) hamma joyda; tahrirlanadigan obyektlarda `deleted_at`, `version` (optimistik qulf) — `editable`.
- Enum o'rniga `text` + `CHECK (... IN (...))` (`inList`) — kengaytirish oson.
- Ko'p tilli nomlar: `jsonb {uz, ru, en}` (uz majburiy; HEMIS nomlari `name_uz` sifatida `i18n` ga joylanadi).
- Ball: `numeric(6,2)`; foiz/koeffitsient: `numeric(6,4)`; sanalar: `date`; vaqt: `timestamptz`.
- HEMIS keshidagi har jadvalda: `hemis_updated_at timestamptz` (HEMIS `updated_at`), `synced_at timestamptz`, `hemis_active boolean` (HEMIS'da yo'qolsa `false`, o'chirilmaydi).
- Ro'yxat qiymatlari (HEMIS klassifikatorlari): `{code, name}` → `text code` + `classifiers` jadvalidan nom.

### 3.1 Tashkiliy tuzilma — `org.ts`

**`departments`** (fakultet, kafedra, bo'lim — HEMIS `department-list`, ierarxik)

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| hemis_id | integer UNIQUE NOT NULL | |
| parent_id | uuid FK → departments.id ON DELETE SET NULL | HEMIS `parent` |
| kind | text CHECK (`university`,`faculty`,`chair`,`section`,`other`) | `_structure_type` dan map |
| structure_type_code | text | HEMIS asl kodi |
| name | jsonb i18n NOT NULL | |
| code | text | |
| active | boolean NOT NULL default true | |
| hemis_updated_at, synced_at, hemis_active | | |
| timestamps | | |

Indekslar: `(parent_id)`, `(kind, active)`.

**`groups`** (HEMIS `group-list`)

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| hemis_id | integer UNIQUE NOT NULL | |
| faculty_id | uuid FK → departments.id NOT NULL | `_department` |
| specialty_code, specialty_name | text | |
| name | text NOT NULL | masalan "101-23" |
| level_code | text | kurs |
| education_form_code, education_type_code, education_lang_code | text | |
| curriculum_hemis_id | integer | |
| hemis_updated_at, synced_at, hemis_active, timestamps | | |

Indekslar: `(faculty_id)`, `(level_code)`.

**`classifiers`** (HEMIS `classifier-list` keshi): `PK(classifier, code)`, `name jsonb`, `synced_at`. Masalan `h_student_living_status`, `h_accommodation`, `h_social_category`, `h_gender`.

### 3.2 Xodimlar, foydalanuvchilar, tyutorlar — `people.ts` + `auth.ts`

**`employees`** (HEMIS `employee-list?type=all`)

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| hemis_id | integer UNIQUE NOT NULL | |
| employee_id_number | text UNIQUE | HEMIS xodim raqami |
| pinfl_hash | text UNIQUE | HMAC-SHA256(`PII_HASH_KEY`, pinfl) — faqat moslashtirish uchun; PINFL o'zi saqlanmaydi |
| full_name | text NOT NULL | |
| short_name | text | |
| gender_code | text | |
| department_id | uuid FK → departments.id | |
| staff_position_code, staff_position_name | text | lavozim |
| employment_form_code, employee_status_code | text | |
| hired_at | date | staj uchun (KPI panel nishoni) |
| phone, email | text | ixtiyoriy, faqat ish aloqasi |
| image_url | text | |
| hemis_updated_at, synced_at, hemis_active, timestamps | | |

Indekslar: `(department_id)`, trigram `(full_name)` qidiruv uchun (pg_trgm, PGlite'da yo'q bo'lsa `ILIKE` fallback).

**`users`** (B2, `auth.ts`) — tizimga kiradigan shaxs.

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| employee_id | uuid FK → employees.id UNIQUE NULL | HEMIS xodimi bilan bog' |
| login | text UNIQUE NOT NULL | kichik harf |
| name | text NOT NULL | |
| email, phone | text | |
| password_hash | text NULL | faqat lokal login (superadmin) uchun; HEMIS orqali kirganlarda NULL |
| status | text CHECK (`active`,`disabled`) | |
| hemis_oauth_uid | text UNIQUE NULL | `/oauth/api/user.uuid` (xodim portali) |
| failed_logins, locked_until, last_login_at, last_login_ip, must_change_password | | karvon kabi |
| timestamps | | |

**`user_roles`** (B2) — ko'p rol va scope:

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → users.id CASCADE | |
| role | text CHECK (`superadmin`,`admin`,`leadership`,`commission`,`prevention_inspector`,`dean`,`tutor`) | |
| scope_department_id | uuid FK → departments.id NULL | dekan/fakultet mas'uli uchun fakultet; NULL = butun universitet |
| granted_by | uuid FK → users.id | |
| valid_from, valid_to | date NULL | komissiya a'zoligi muddatli bo'lishi mumkin |
| created_at | | |

UNIQUE `(user_id, role, coalesce(scope_department_id, '00000000-...'))`. Rol faqat admin tomonidan beriladi — OAuth orqali avtomatik rol YO'Q.

**`sessions`**, **`audit_log`**, **`security_incidents`**, **`ip_blocks`** — karvon-admin `auth.ts` dan ko'chiriladi (B2). `audit_log.tenant_id` o'rniga `scope_department_id`.

**`oauth_states`** — ixtiyoriy (state/PKCE cookie'da saqlansa kerak emas). Tavsiya: cookie (karvon uslubi), jadval yo'q.

**`tutor_hemis_credentials`** (B2) — tyutor `ver1/tutor/auth/login` tokenlari (tashrifni HEMIS'ga yozish va tyutor kesimidagi ma'lumot uchun):

| Ustun | Tur | Izoh |
|---|---|---|
| user_id | uuid PK FK → users.id CASCADE | |
| access_token_enc | text NOT NULL | secret-box `v1:` (AES-256-GCM) |
| refresh_token_enc | text | |
| expires_at | timestamptz | (2 kun) |
| last_error | text | `CAPTCHA_REQUIRED`/429 holati |
| updated_at | | |

Parol HECH QACHON saqlanmaydi.

**`tutors`** — tyutor sifatidagi lavozim (xodimga qo'shimcha profil):

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| employee_id | uuid FK → employees.id UNIQUE NOT NULL | |
| user_id | uuid FK → users.id UNIQUE NULL | tizimga kirgan bo'lsa |
| hemis_tutor_id | integer UNIQUE NULL | `ver1/tutor/profile.tutor.id` |
| tutor_pin_hash | text UNIQUE | `student-list?tutor_pin=` uchun PINFL — bu HMAC; asl PINFL faqat sinxronlash paytida xotirada (manba: HEMIS employee-list) |
| faculty_id | uuid FK → departments.id | asosiy fakultet |
| norm_min, norm_max | integer default 120 / 150 | yuklama me'yori (656) — sozlanadi |
| kpi_participant | boolean NOT NULL default true | KPI qatnashuvchisi |
| active | boolean NOT NULL default true | |
| editable | | |

> Eslatma (B1): `student-list?tutor_pin=` PINFL talab qiladi. PINFL saqlanmasligi uchun sinxronlashda `employee-list` dan tyutor PINFL olinadi, darhol shu so'rovda ishlatiladi va faqat hash saqlanadi. Agar HEMIS `employee-list` PINFL qaytarmasa — tyutor biriktirish `ver1/tutor/profile/groups` (tyutor tokeni) yoki qo'lda biriktirish orqali (§3.3).

### 3.3 Talabalar va biriktirish — `students.ts`

**`students`** (HEMIS `student-list` keshi, PII minimal)

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| hemis_id | integer UNIQUE NOT NULL | |
| student_id_number | text UNIQUE | talaba ID |
| pinfl_hash | text UNIQUE | HMAC; PINFL/pasport saqlanmaydi |
| full_name | text NOT NULL | |
| gender_code | text | |
| birth_year | smallint | to'liq tug'ilgan sana emas |
| group_id | uuid FK → groups.id | |
| faculty_id | uuid FK → departments.id | denormalizatsiya (filtr tezligi) |
| level_code, semester_code, education_form_code, education_type_code, payment_form_code | text | kurs, shakl, grant/kontrakt |
| student_status_code | text | o'qiydi/chetlatilgan/akademik ta'til… |
| living_status_code | text | `_student_living_status` |
| accommodation_code | text | `_accommodation` (TTJ, ijara, o'z uyi…) |
| social_category_code | text | `_social_category` |
| province_code, district_code | text | doimiy manzil hududi (aniq manzil yo'q) |
| current_district_code | text | joriy yashash tumani |
| current_address | text NULL | **shifrlangan** (secret-box) — faqat tyutor va admin ochadi |
| geo_lat, geo_lng | numeric(9,6) NULL | `geo_location` — faqat tashrif uchun |
| phone_enc, parent_phone_enc | text NULL | shifrlangan; ro'yxatda ko'rsatilmaydi, kartada rol bo'yicha |
| roommate_count | smallint | |
| gpa | numeric(4,2) | oxirgi `student-gpa-list` |
| extra | jsonb | Excel ko'rsatkichlari (§3.3.1) |
| hemis_updated_at, synced_at, hemis_active, timestamps | | |

Indekslar: `(group_id)`, `(faculty_id, level_code)`, `(accommodation_code)`, `(student_status_code)`, `(hemis_updated_at)`.

**3.3.1 `student_profile_ext`** — Excel namunadagi qo'shimcha belgilar (HEMIS'da yo'qlari, tyutor kiritadi):

| Ustun | Tur |
|---|---|
| student_id | uuid PK FK → students.id CASCADE |
| shift | text CHECK (`1`,`2`,`3`) |
| housing | text CHECK (`rent_contract`,`rent_no_contract`,`dorm`,`own_home`,`relative`,`acquaintance`,`orphanage`) |
| orphan_status | text CHECK (`none`,`orphan`,`half_orphan`,`full_orphan`) |
| disability_group | smallint NULL, disability_type text NULL |
| employment | text CHECK (`none`,`official`,`unofficial`) |
| gifted, sport_club, science_club | boolean |
| language_cert | text NULL |
| updated_by | uuid FK → users.id |
| editable | |

**`tutor_groups`** — tyutor ↔ guruh

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| tutor_id | uuid FK → tutors.id CASCADE | |
| group_id | uuid FK → groups.id CASCADE | |
| education_year | text NOT NULL | "2025-2026" |
| source | text CHECK (`hemis`,`manual`) | |
| valid_from | date NOT NULL, valid_to date NULL | tarix (KPI davr bo'yicha qaysi talabalar hisoblanadi) |
| created_by | uuid FK users | |

UNIQUE `(tutor_id, group_id, education_year, valid_from)`; indeks `(group_id) WHERE valid_to IS NULL`.

**`tutor_students`** — tyutor ↔ talaba (HEMIS `tutor_pin` yoki guruh orqali hisoblangan)

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| tutor_id | uuid FK → tutors.id CASCADE | |
| student_id | uuid FK → students.id CASCADE | |
| source | text CHECK (`hemis_tutor_pin`,`group`,`manual`) | |
| valid_from date NOT NULL, valid_to date NULL | | |

UNIQUE qisman indeks `(student_id) WHERE valid_to IS NULL` — **bir talaba bir vaqtda bitta tyutorda** (validatsiya). Indeks `(tutor_id) WHERE valid_to IS NULL`.
Validatsiya qoidasi (BRIEF kuzatuvi): tyutor faol talabalari > `norm_max` (150) bo'lsa — `data_quality_issues` ga yoziladi, UI ogohlantiradi (bloklamaydi).

**`data_quality_issues`**: `id, kind text (overload|sum_mismatch|attendance_mismatch|orphan_ref…), entity, entity_id, details jsonb, detected_at, resolved_at` — monitoringda ko'rsatiladi.

### 3.4 PII siyosati (qisqa)
| Ma'lumot | Siyosat |
|---|---|
| passport_pin (PINFL), passport_number | **saqlanmaydi**; faqat `pinfl_hash` (HMAC, kalit `.env` `PII_HASH_KEY`) |
| telefon, ota-ona telefoni, joriy manzil | shifrlangan (`*_enc`), ko'rish `students.contact.read` ruxsati bilan va audit'ga yoziladi |
| tug'ilgan sana | faqat yil |
| rasm | HEMIS URL (o'zimizda saqlamaymiz) |
| so'rovnoma javoblari | anonim, shaxsga bog'lanmaydi (§3.10) |

### 3.5 Tashriflar — `visits.ts`

**`visits`**

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| tutor_id | uuid FK → tutors.id NOT NULL | |
| student_id | uuid FK → students.id NOT NULL | |
| visited_at | timestamptz NOT NULL | |
| kind | text CHECK (`home`,`dorm`,`rent`,`online`,`other`) | |
| geo_lat, geo_lng | numeric(9,6) | |
| geo_accuracy_m | integer | |
| note | text | izoh |
| result | text CHECK (`ok`,`problem`,`not_found`) | |
| attachments | jsonb `[{fileId}]` | |
| source | text CHECK (`erp`,`hemis`) | |
| hemis_visit_id | integer UNIQUE NULL | HEMIS'ga yuborilgan/olingan |
| hemis_push_status | text CHECK (`pending`,`sent`,`failed`,`skipped`) | |
| editable | | |

Indekslar: `(tutor_id, visited_at)`, `(student_id, visited_at)`. Qamrov = davr ichida ≥1 tashrif bo'lgan biriktirilgan talabalar / jami biriktirilgan (KPI 1.1, chegaraviy talab >10%).

### 3.6 HEMIS sinxronlash jurnali va snapshotlar — `hemis.ts`, `monitoring.ts`

**`sync_runs`**

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| resource | text NOT NULL | `departments`,`groups`,`employees`,`students`,`gpa`,`attendance_stat`,`absence`,`certificates`,`contracts`,`debts`,`visits`,`tutor_stats` |
| mode | text CHECK (`full`,`incremental`) | |
| trigger | text CHECK (`cron`,`manual`,`retry`) | |
| triggered_by | uuid FK users NULL | |
| status | text CHECK (`queued`,`running`,`success`,`partial`,`failed`,`cancelled`) | |
| cursor_from | timestamptz | `updated_at_from` |
| cursor_to | timestamptz | ishga tushgan payt (keyingi cursor) |
| pages_done, items_seen, items_upserted, items_deactivated, errors_count | integer | |
| error | text | qisqa (sirsiz) |
| started_at, finished_at | timestamptz | |

Indeks `(resource, started_at desc)`.

**`sync_cursors`**: `resource text PK, last_success_cursor timestamptz, last_full_at timestamptz, etag text NULL, updated_at`.

**`sync_errors`**: `id, run_id FK sync_runs CASCADE, page int, hemis_id int NULL, code text, message text, payload_excerpt jsonb (PII'siz), at`.

**`monitoring_snapshots`** — sana bo'yicha tyutor ko'rsatkichlari (9 tab va KPI avtomatik mezonlar manbai)

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| snapshot_date | date NOT NULL | |
| scope_type | text CHECK (`tutor`,`group`,`faculty`,`university`) | |
| scope_id | uuid NULL | universitet uchun NULL |
| metric | text NOT NULL | katalog §3.6.1 |
| value | numeric(14,4) NOT NULL | |
| numerator, denominator | numeric(14,4) NULL | "111/132" izohi uchun |
| source | text CHECK (`hemis`,`erp`,`computed`) | |
| run_id | uuid FK sync_runs NULL | |
| created_at | | |

UNIQUE `(snapshot_date, scope_type, scope_id, metric)` (NULL'ni `NULLS NOT DISTINCT` bilan; PGlite PG16+ qo'llaydi) → **idempotent upsert**. Indekslar: `(scope_type, scope_id, metric, snapshot_date desc)`, `(metric, snapshot_date)`.
Saqlash: kunlik 90 kun, keyin oyning oxirgi kuni (worker tozalaydi). Hajm: ~300 tyutor × ~40 metrika × 90 = ~1.1M qator — normal.

**3.6.1 Metrika katalogi** (`metric_defs` jadvali: `key PK, name jsonb, unit text (count|percent|score|ratio), tab text, higher_is_better bool`)

| Tab | Metrikalar (`key`) |
|---|---|
| Talabalar | `students.total`, `.male`, `.female`, `.home`, `.dorm`, `.rent` |
| Tizimga kirish | `login.last_at_days`, `login.month_count`, `login.semester_count` |
| System Task | `tasks.total`, `tasks.done`, `tasks.open` |
| O'zlashtirish | `academic.passed`, `academic.debtors`, `academic.gpa_avg` |
| Davomat | `attendance.daily_pct`, `attendance.monthly_pct`, `attendance.low_count` |
| Talaba holati | `status.disciplinary`, `status.expelled`, `status.academic_leave`, `status.mobility` |
| Ijtimoiy himoya | `social.orphan`, `social.disabled`, `social.no_parent_care`, `social.military_child`, `social.registry` |
| Kontrakt | `contract.total`, `contract.unpaid`, `contract.lt25`, `.p25`, `.p50`, `.p75`, `.p100` |
| Home Visit | `visits.month`, `visits.per_student`, `visits.coverage_pct`, `visits.not_visited` |
| KPI avtomatik | `kpi.surveys_score`, `kpi.spiritual_lessons`, `kpi.social_activity_pct`, `kpi.training_hours`, `kpi.system_usage` |

### 3.7 KPI: modellar → versiyalar → bloklar → mezonlar → ball qoidalari — `kpi.ts`

```
kpi_models (shablon: "VM 656", "501-ilova 2")
  └─ kpi_model_versions (draft → published → archived; o'zgarmas published)
       ├─ kpi_blocks (part A|B; 1..n)
       │    └─ kpi_criteria (1.1, 1.2 …; max_score, source, approver_role, fields_schema)
       │         └─ kpi_score_rules (oraliq/bosqich/formula; "Hisob:" shabloni)
       ├─ kpi_scales (toifalar: a'lo/yaxshi… yoki yuqori/samarali…)
       ├─ kpi_gates (chegaraviy talablar)
       └─ kpi_modifier_defs (−10%, +15 ball, +10%, ×0.95)
kpi_periods (chorak/yil) — kpi_model_version_id + kpi_weight_sets
```

**`kpi_models`**: `id, code text UNIQUE ('vm656','otfiv501'), name jsonb, legal_basis text ("VM 17.10.2025 №656"), description, active boolean (admin tanlaydi — bir vaqtda bittasi default; UNIQUE qisman indeks `WHERE is_default`), is_default boolean, editable`.

**`kpi_model_versions`**

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| model_id | uuid FK → kpi_models CASCADE | |
| version_no | integer NOT NULL | |
| status | text CHECK (`draft`,`published`,`archived`) | published bo'lgach bloklar/mezonlar o'zgarmaydi (service + trigger) |
| total_max | numeric(6,2) NOT NULL default 100 | |
| effective_from | date | |
| published_at, published_by | | |
| notes | text | |
| timestamps | | |

UNIQUE `(model_id, version_no)`.

**`kpi_blocks`**

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| version_id | uuid FK → kpi_model_versions CASCADE | |
| part | text CHECK (`A`,`B`) | A — normativ (toifa/ustama faqat A dan), B — ichki |
| code | text | "1", "I" |
| name | jsonb i18n | |
| max_score | numeric(6,2) | |
| evaluator_role | text NULL | 656: 3-blok `leadership`, 4-blok `prevention_inspector`; avtomatik bloklar NULL |
| sort_order | integer | |

UNIQUE `(version_id, code)`.

**`kpi_criteria`**

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| block_id | uuid FK → kpi_blocks CASCADE | |
| code | text | "1.1", "II.c" |
| name | jsonb i18n | |
| description | text | amal qilish mexanizmi |
| max_score | numeric(6,2) NOT NULL | |
| calc_method | text CHECK (`auto`,`manual`,`evidence`,`survey`) | |
| calc_kind | text CHECK (`range`,`competitive`,`formula`,`boolean`,`direct`) | Oraliq / Raqobatlashish (kpi-nsuni) |
| data_source | text NULL | metrika `key` (§3.6.1) yoki `visits.coverage_pct` |
| approver_role | text NULL | tasdiqlovchi |
| evidence_required | boolean default false | |
| fields_schema | jsonb NULL | dinamik forma: `[{key,label,type:'file'|'url'|'number'|'text'|'date'|'select',required,options?,max?}]` |
| frequency | text CHECK (`quarter`,`year`) | |
| visible_to_tutor | boolean default true | |
| sort_order | integer | |

UNIQUE `(block_id, code)`.

**`kpi_score_rules`**

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| criterion_id | uuid FK → kpi_criteria CASCADE | |
| priority | integer | birinchi mos kelgan qoida |
| kind | text CHECK (`range`,`step`,`linear`,`rank`,`boolean`) | |
| min_value, max_value | numeric(14,4) NULL | oraliq `[min, max)` |
| score | numeric(6,2) NULL | qat'iy ball |
| params | jsonb NULL | linear: `{from,to,scoreFrom,scoreTo}`; rank: `{top:[…]}` |
| explain_template | text | `"Qamrov {pct}% — {num}/{den} talabaga tashrif; 80%+ maksimal ball"` |

**`kpi_scales`**: `id, version_id FK, part text (A|total), code ('excellent','good','satisfactory','unsatisfactory' | 'high','effective','satisfactory','unsatisfactory'), name jsonb, min_score, max_score numeric, bonus_max_pct numeric NULL (100/50/25), color text, sort_order`. CHECK `min_score <= max_score`.

**`kpi_gates`** (chegaraviy talablar): `id, version_id FK, code ('no_grave_offense','visit_coverage_gt10'), name jsonb, metric text NULL, operator text CHECK ('>','>=','<','<=','=','none'), threshold numeric NULL, on_fail text CHECK ('force_scale','block_bonus') default 'force_scale', fail_scale_code text ('unsatisfactory')`.

**`kpi_modifier_defs`**: `id, version_id FK, code ('false_data','student_winner','over_norm','load_coef'), name jsonb, kind text CHECK ('pct_total','add_points','multiply'), value numeric (−10 / +15 / +10 / 0.95), condition jsonb ({metric:'students.total',lt:120}), applies_to text CHECK ('A','B','total'), requires_evidence boolean, approver_role text`.

**`kpi_periods`**

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| name | text NOT NULL | "2026 I chorak" |
| kind | text CHECK (`quarter`,`year`) | |
| parent_id | uuid FK → kpi_periods NULL | chorak → yil |
| starts_on, ends_on | date NOT NULL | CHECK `starts_on <= ends_on` |
| submission_deadline | date | tyutor dalil topshirish |
| review_deadline | date | +3 ish kuni (komissiya) |
| version_id | uuid FK → kpi_model_versions NOT NULL | davr boshida qotiriladi |
| weight_set_id | uuid FK → kpi_weight_sets NOT NULL | |
| status | text CHECK (`draft`,`open`,`review`,`closed`,`archived`) | |
| editable | | |

**Ustma-ust tushmaslik:** `EXCLUDE USING gist (kind WITH =, daterange(starts_on, ends_on, '[]') WITH &&) WHERE (deleted_at IS NULL)` (`btree_gist`). PGlite'da `btree_gist` bo'lmasa — service darajasida tranzaksiya ichida `SELECT … FOR UPDATE` tekshiruvi + test (B1 migratsiyada ikkalasini ham qiladi). Teskari sana — CHECK.

**`kpi_weight_sets`** (A/B og'irliklar, ichki hujjat bilan)

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| name | text | |
| w_a | numeric(5,4) NOT NULL | |
| w_b | numeric(5,4) NOT NULL | CHECK `w_a + w_b = 1`, `w_a >= 0`, `w_b >= 0` |
| doc_number | text NOT NULL | ichki tartib-qoida hujjati raqami |
| doc_date | date NOT NULL | |
| doc_file_id | uuid FK files NULL | |
| effective_from_period_id | uuid FK kpi_periods NULL | "keyingi davrdan kuchga kiradi" — service joriy ochiq davrga qo'yishni taqiqlaydi |
| approved_by | uuid FK users | |
| editable | | |

**`kpi_b_criterion_weights`** — B-blok mezonlari og'irligi (ichki hujjat bilan): `id, weight_set_id FK CASCADE, criterion_id FK, weight numeric(6,2), UNIQUE(weight_set_id, criterion_id)`.

**`kpi_participants`** — qaysi davrda kim baholanadi: `period_id FK, tutor_id FK, student_count int, load_coef numeric(4,3), included boolean, reason text, PK(period_id, tutor_id)`. Davr ochilganda snapshot qilinadi (keyin biriktirish o'zgarsa ham davr natijasi barqaror).

### 3.8 Dalillar va tasdiqlash — `kpi-evidence.ts`

**`files`**: `id, storage_key text UNIQUE (diskdagi/S3 yo'l, tasodifiy), original_name, mime, size_bytes, sha256 text, uploaded_by FK users, scanned boolean, created_at, deleted_at`. Indeks `(sha256)` — takroriy (cheat) dalilni aniqlash.

**`kpi_submissions`** — tyutor × davr × mezon bo'yicha topshiriq

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| period_id | uuid FK → kpi_periods NOT NULL | |
| tutor_id | uuid FK → tutors.id NOT NULL | |
| criterion_id | uuid FK → kpi_criteria NOT NULL | |
| status | text CHECK (`draft`,`submitted`,`in_review`,`returned`,`approved`,`rejected`) | |
| claimed_value | numeric(14,4) NULL | tyutor da'vo qilgan son |
| current_stage | smallint | |
| submitted_at | timestamptz | |
| editable | | |

UNIQUE `(period_id, tutor_id, criterion_id)`; indekslar `(status, period_id)`, `(criterion_id, status)`.

**`kpi_evidence_items`**

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| submission_id | uuid FK CASCADE | |
| kind | text CHECK (`file`,`url`,`number`,`text`) | |
| file_id | uuid FK files NULL | |
| url | text NULL | faqat http(s) (zod) |
| number_value | numeric(14,4) NULL | |
| text_value | text NULL | |
| fields | jsonb NOT NULL default '{}' | `fields_schema` bo'yicha dinamik maydonlar (server zod bilan sxemadan generatsiya qilib tekshiradi) |
| event_date | date NULL | davr ichida bo'lishi kerak |
| created_at, deleted_at | | |

CHECK: `kind` ga mos ustun to'ldirilgan.

**`kpi_approval_stages`** (versiya bo'yicha marshrut): `id, version_id FK, criterion_id FK NULL (NULL = barcha mezonlar), stage_no smallint, role text, quorum smallint default 1, deadline_days smallint (3 ish kuni), UNIQUE(version_id, coalesce(criterion_id), stage_no)`.
Standart marshrut: 1) `dean` (fakultet mas'uli) → 2) `commission` (Ishchi komissiya) ; 656 3-blok → `leadership`, 4-blok → `prevention_inspector`.

**`kpi_approvals`** (qarorlar tarixi, o'zgarmas)

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| submission_id | uuid FK CASCADE | |
| stage_no | smallint | |
| actor_id | uuid FK users NOT NULL | |
| actor_role | text | |
| decision | text CHECK (`approve`,`reject`,`return`) | |
| approved_value | numeric(14,4) NULL | komissiya tuzatgan qiymat |
| comment | text | rad/qaytarishda majburiy |
| decided_at | timestamptz | |

Indeks `(submission_id, stage_no)`. O'z topshirig'ini tasdiqlash taqiqlangan (service: `actor.user_id != tutor.user_id`).

### 3.9 Ballar, modifikatorlar, reyting, rag'batlantirish — `rating.ts`

**`kpi_scores`** — mezon bo'yicha hisoblangan ball

| Ustun | Tur | Izoh |
|---|---|---|
| id | uuid PK | |
| period_id, tutor_id, criterion_id | FK | UNIQUE uchlik |
| raw_value | numeric(14,4) | ko'rsatkich |
| numerator, denominator | numeric NULL | |
| score | numeric(6,2) NOT NULL | 0..max_score (CHECK) |
| explain | text | "Hisob: Qamrov 84% — 111/132…" |
| source | text CHECK (`auto`,`approved`,`manual_override`) | |
| rule_id | uuid FK kpi_score_rules NULL | |
| computed_at | timestamptz | |
| input_hash | text | kirish ma'lumotlari hash — qayta hisoblashda o'zgarmasa yozilmaydi (idempotent) |

**`kpi_modifiers`** (qo'llangan): `id, period_id, tutor_id, def_id FK kpi_modifier_defs, value numeric, reason text, evidence_submission_id FK NULL, applied_by FK users NULL (auto bo'lsa NULL), status CHECK ('proposed','applied','revoked'), created_at`.

**`kpi_results`** — tyutor × davr yakuni

| Ustun | Tur | Izoh |
|---|---|---|
| period_id, tutor_id | PK (composite) | |
| score_a | numeric(6,2) | A-blok yig'indisi (modifikatorlar bilan) |
| score_b | numeric(6,2) NULL | |
| total | numeric(6,2) | `A·wA + B·wB` |
| score_a_capped | numeric(6,2) | 100 dan oshish siyosati (ochiq masala → default: 100 da kesiladi, `extra_points` alohida ko'rsatiladi) |
| scale_code | text | A bo'yicha toifa (ustama faqat A dan) |
| bonus_pct_max | numeric(5,2) | |
| gates_failed | jsonb `[code]` | buzilsa `scale_code='unsatisfactory'` |
| load_coef | numeric(4,3) | |
| block_scores | jsonb `{blockCode: score}` | jadval uchun |
| status | text CHECK (`computed`,`under_review`,`final`) | |
| finalized_at, finalized_by | | Ilmiy kengashdan keyin `final` |

**`rating_snapshots`**: `id, period_id FK, taken_at, kind CHECK ('provisional','final'), scope_department_id NULL, created_by`; **`rating_snapshot_rows`**: `snapshot_id FK CASCADE, tutor_id, rank int, total numeric, score_a, score_b, scale_code, block_scores jsonb, PK(snapshot_id, tutor_id)`, indeks `(snapshot_id, rank)`. Reyting **har doim `total DESC, score_a DESC, tutor_id`** bo'yicha (kpi-nsuni xatosi takrorlanmaydi).

**`reward_groups`**: `id, period_id FK, name, basis CHECK ('rank','score'), rank_from, rank_to, score_from, score_to, bonus_pct numeric, amount integer NULL (so'm), doc_number, doc_date`. **`reward_assignments`**: `id, reward_group_id FK, tutor_id FK, bonus_pct, amount, status CHECK ('proposed','approved','paid'), approved_by, UNIQUE(reward_group_id, tutor_id)`.

**`contest_entries`** (501 3-ilova "Eng yaxshi tyutor"): `id, period_id (yil), tutor_id, stage CHECK ('faculty','university','region','republic'), score numeric, place int, notes` — v2'da kengaytiriladi.

### 3.10 So'rovnoma (anonim) — `surveys.ts`

Maqsad: 656 1.3 "talabalar so'rovi" (6) va 501 VII (5) ballari. **Anonimlik: kim ovoz berganini bilish (bir martalik) va nima deb javob berganini bilish — alohida jadvallarda, hech qanday FK/vaqt korrelyatsiyasisiz.**

| Jadval | Ustunlar | Izoh |
|---|---|---|
| `surveys` | id, title jsonb, period_id FK, status CHECK (`draft`,`open`,`closed`), opens_at, closes_at, min_responses smallint default 5 (k-anonimlik: kam bo'lsa natija ko'rsatilmaydi), editable | |
| `survey_questions` | id, survey_id FK CASCADE, code, text jsonb, kind CHECK (`likert5`,`single`,`multi`,`text`), options jsonb, weight numeric, sort_order | |
| `survey_links` | id, survey_id FK, group_id FK, tutor_id FK, token_hash text UNIQUE (sha256; token faqat QR/havolada), expires_at, max_uses int, created_by | guruhga bir martalik havola/QR |
| `survey_ballots` | id, survey_id FK, link_id FK NULL, voter_key_hash text NOT NULL, voted_on date (faqat sana, vaqt yo'q) | **"ovoz berdi" belgisi.** `voter_key_hash = HMAC(SURVEY_SALT_<survey>, student_hemis_id)` (student OAuth) yoki `HMAC(salt, link_token + device_nonce)`. UNIQUE `(survey_id, voter_key_hash)` |
| `survey_responses` | id (uuid **v4 tasodifiy**), survey_id FK, tutor_id FK (baholanayotgan tyutor), group_id FK NULL, answers jsonb `{qcode: value}`, bucket_date date (kun aniqligida) | **ballot_id YO'Q, created_at YO'Q** (vaqt bo'yicha bog'lash imkonsiz), audit_log'ga yozilmaydi |

- Ballot va response bitta tranzaksiyada yoziladi, lekin hech qanday umumiy kalit/ketma-ket ID yo'q (uuid v4). Server logida javob mazmuni yozilmaydi.
- `survey_results` (materialized): `survey_id, tutor_id, responses_count, score_pct, computed_at` → KPI `kpi.surveys_score` metrikasi.

### 3.11 Sozlamalar: funksiya kalitlari, integratsiya tokenlari — `settings.ts`

**`feature_flags`**: `key text PK, enabled boolean, scope jsonb NULL ({roles:[..]}), description jsonb, updated_by, updated_at`. Seed kalitlari: `export.excel`, `export.pdf`, `kpi.dean_approve`, `kpi.dean_edit`, `kpi.dean_reject`, `kpi.tutor_upload`, `kpi.tutor_edit`, `kpi.tutor_delete`, `integration.hemis`, `ai.summary`, `ai.risk`, `anomaly.check`, `rating.visible_to_tutors`, `notify.email`, `notify.telegram`, `jobs.nightly_recalc`, `maintenance_mode`, `visits.push_to_hemis`, `surveys.student_oauth`.

**`integration_tokens`**

| Ustun | Tur | Izoh |
|---|---|---|
| key | text PK | `hemis.data_api` (Backend API "API User" Bearer — **ma'lumot yuklash kaliti**), `telegram.bot`, `smtp`… |
| value_enc | text NOT NULL | secret-box `v1:iv:tag:data`, kalit `.env` `SECRET_BOX_KEY` |
| base_url | text NULL | `https://student.nspi.uz/rest` |
| last4 | text | UI'da faqat "••••abcd" |
| status | text CHECK (`unknown`,`ok`,`invalid`,`rate_limited`) | oxirgi `version-info` tekshiruvi |
| last_checked_at | timestamptz | |
| rotated_at, rotated_by | | |

API/UI qiymatni hech qachon qaytarmaydi; faqat "yangilash" (PUT) va "tekshirish". OAuth `client_secret`lar shu jadvalda emas — `.env` da (deploy sirlari).

**`app_settings`**: `key PK, value jsonb, updated_by, updated_at` — masalan `kpi.over_100_policy`, `kpi.zero_score_scale`, `students.norm`, `sync.schedule`.

### 3.12 Audit va bildirishnomalar — `auth.ts` (B2), `notify.ts`

**`audit_log`** — karvon bilan bir xil (actor_id, actor_label, action, entity, entity_id, scope_department_id, before/after (maxfiy maydonlar `[redacted]`), ip, user_agent, at). Qo'shimcha majburiy hodisalar: rol berish, KPI tasdiq/rad, ball qo'lda o'zgartirish, og'irlik o'zgarishi, davr holati, token yangilash, talaba kontaktini ochish, eksport. Faqat qo'shish (UPDATE/DELETE yo'q — DB rol huquqi bilan).

**`notifications`**: `id, user_id FK CASCADE, kind text ('kpi.returned','kpi.approved','period.opened','deadline.soon','sync.failed'…), title jsonb, body jsonb, link text, read_at, created_at`; indeks `(user_id, read_at, created_at desc)`.
**`notification_deliveries`**: `id, notification_id FK, channel CHECK ('inapp','email','telegram'), status CHECK ('pending','sent','failed'), attempts, last_error, sent_at`.
**`announcements`** (yuqori banner): `id, text jsonb, level, starts_at, ends_at, audience_roles text[]`.

### 3.13 Navbat — `jobs.ts`
**`jobs`**: `id, kind text, payload jsonb, dedupe_key text UNIQUE NULL, run_at timestamptz, status CHECK ('queued','running','done','failed'), attempts int, max_attempts int default 5, locked_by text, locked_at, last_error, created_at`. Indeks `(status, run_at)`. Worker: `SELECT … WHERE status='queued' AND run_at<=now() ORDER BY run_at FOR UPDATE SKIP LOCKED LIMIT 1`. Qo'shimcha infratuzilma (Redis) kerak emas.

### 3.14 ER xulosa (asosiy FK)
```
departments ─< groups ─< students ─< tutor_students >─ tutors >─ employees ─ users ─< user_roles
                 └────< tutor_groups >──────────────────┘            └─ tutor_hemis_credentials
students ─< visits >─ tutors
kpi_models ─< kpi_model_versions ─< kpi_blocks ─< kpi_criteria ─< kpi_score_rules
                  ├─< kpi_scales, kpi_gates, kpi_modifier_defs, kpi_approval_stages
kpi_periods (version_id, weight_set_id) ─< kpi_participants, kpi_submissions ─< kpi_evidence_items, kpi_approvals
kpi_periods ─< kpi_scores, kpi_modifiers, kpi_results, rating_snapshots ─< rating_snapshot_rows, reward_groups ─< reward_assignments
surveys ─< survey_questions, survey_links, survey_ballots(“kim”), survey_responses(“nima”)  — ballots ⟂ responses
sync_runs ─< sync_errors ; monitoring_snapshots (scope_type, scope_id)
```

---

## 4. HEMIS sinxronlash strategiyasi

### 4.1 Klient (`src/server/hemis/client.ts`, B1)
- Base URL: `integration_tokens['hemis.data_api'].base_url` (default `https://student.nspi.uz/rest`), Bearer = shu jadvaldagi shifrlangan token (zaxira `HEMIS_DATA_API_TOKEN`). Faqat serverda.
- Har javob: avval `res.ok` va `content-type` tekshiriladi, keyin `json()`; `{success:false}` → `HemisError(code)`. Tutor API `{ok:false}` alohida.
- `limit=200` (maksimum), `page=1..pagination.pageCount`. Sahifa bo'sh yoki `page > pageCount` — to'xtash.
- Rate-limit: token-bucket **2 so'rov/s, parallel 1** (IP rate-limit bor). 429 → `Retry-After` yoki eksponensial backoff 2s,4s,8s… (max 5 urinish, jitter). 5xx/timeout (30s) → 3 urinish. 401/403 → `integration_tokens.status='invalid'`, run `failed`, admin'ga bildirishnoma, qolgan resurslar to'xtatiladi.
- Javob to'liq logga yozilmaydi (PII); `sync_errors.payload_excerpt` faqat `id` va maydon nomlari.

### 4.2 Endpointlar, tezlik, rejim

| Resurs | HEMIS endpoint | Rejim | Jadval (Asia/Tashkent) | Bizdagi jadval |
|---|---|---|---|---|
| Tuzilma | `GET /v1/data/department-list?limit=200` | full (kichik) | kuniga 1 marta 02:00 | departments |
| Guruhlar | `GET /v1/data/group-list` | full | kuniga 1, 02:10 | groups |
| Klassifikatorlar | `GET /v1/data/classifier-list?classifier=…` | full | haftada 1 (yakshanba 03:00) | classifiers |
| Xodimlar | `GET /v1/data/employee-list?type=all` (+`_department`) | full (updated_at filtri yo'q) | kuniga 1, 02:20 | employees, tutors (tyutor lavozimi bo'yicha belgi) |
| Talabalar | `GET /v1/data/student-list?updated_at_from=<cursor>` | **incremental** + haftalik full (deaktivatsiya uchun) | har 2 soatda (07–21), full yakshanba 04:00 | students |
| Tyutor ↔ talaba | `GET /v1/data/student-list?tutor_pin=<pinfl>` (har tyutor) | full per tutor | kuniga 1, 03:00 | tutor_students |
| Talaba tarixi | `GET /v1/data/student-meta-log-list?updated_at_from=` | incremental | kuniga 1 | students (status o'zgarishi), monitoring |
| GPA | `GET /v1/data/student-gpa-list?_education_year=` | full per fakultet | kuniga 1, 04:30 | students.gpa, snapshots |
| Davomat (agregat) | `GET /v1/data/attendance-stat?group_by=group&date_from&date_to`, `GET /v1/data/daily-absence?date=` | sana oynasi | kunlik 22:00 (kun yakuni) + oylik | monitoring_snapshots |
| Qoldirilgan soat | `GET /v1/data/student-absence-count-list?date_from&date_to&group_id` | oyna | kuniga 1 | snapshots (`attendance.low_count`) |
| Qarzdorlik | `GET /v1/data/student-debtor-count`, `student-debt-stats` | full | kuniga 1 | snapshots (`academic.debtors`) |
| Sertifikatlar | `GET /v1/data/student-certificate-list?date_of_issue_from=` | incremental (sana) | kuniga 1 | student_profile_ext.language_cert |
| Kontrakt | `GET /v1/data/contract-list?_education_year=` | full | kuniga 1, 05:00 | snapshots (`contract.*`) |
| Statistika | `GET /v1/data/student-stats?group_by=…`, `student-count-by-shift` | full | kuniga 1 | snapshots (universitet/fakultet) |
| Tekshiruv | `GET /v1/data/version-info` | — | har sinxron boshida + "tekshirish" tugmasi | integration_tokens.status |
| Tashriflar | `GET /ver1/tutor/student/visit-list` (**tyutor JWT**) | per tutor, sahifali (`per_page`) | kuniga 1 (tokeni bor tyutorlar) | visits (source=hemis) |
| Tyutor statistikasi | `GET /ver1/tutor/statistics/dashboard` (tyutor JWT) | per tutor | kuniga 1 | snapshots (`login.*`, `tasks.*`) |

Eslatma: Backend Data API'da tashrif/vazifa/login ro'yxati yo'q — ular faqat **Tutor API** orqali (tyutor tokeni bilan). Shuning uchun: (1) tashriflarning asosiy manbai — **bizning ERP** (tyutor shu yerda kiritadi, `visits.push_to_hemis` yoqilgan bo'lsa `POST /ver1/tutor/student/visit-create` ga navbat orqali yuboriladi); (2) HEMIS'dagi eski tashriflar va tyutor statistikasi tyutor tizimga kirgan (tokeni amal qiladigan) paytda tortiladi. Token muddati tugasa — `refresh-token`; bo'lmasa o'tkazib yuboriladi va monitoringda "ma'lumot eskirgan" belgisi.

### 4.3 Inkremental algoritm (`students` misolida)
1. `cursor = sync_cursors.last_success_cursor` (yo'q bo'lsa full). `t0 = now()`.
2. `updated_at_from = cursor − 10 daqiqa` (soat farqi/kechikish uchun overlap), `updated_at_to = t0`.
3. Har sahifa (200) → zod mapper → `INSERT … ON CONFLICT (hemis_id) DO UPDATE SET … WHERE students.hemis_updated_at IS DISTINCT FROM excluded.hemis_updated_at` (o'zgarmagan qator yozilmaydi). Har sahifa alohida tranzaksiya; `sync_runs.pages_done` yangilanadi (qayta boshlansa shu sahifadan davom).
4. Muvaffaqiyatli tugasa `last_success_cursor = t0` (xato bo'lsa cursor surilmaydi → keyingi run o'sha joydan; overlap + upsert sabab dublikat yo'q).
5. Haftalik full: run boshida `seen_run_id` belgilanadi; oxirida shu run'da ko'rilmagan qatorlar `hemis_active=false` (o'chirilmaydi). Full run `partial` bo'lsa deaktivatsiya **bajarilmaydi**.

### 4.4 Idempotentlik va parallellik
- Bir resurs uchun bir vaqtda bitta run: `jobs.dedupe_key = 'sync:<resource>'` + `pg_advisory_xact_lock(hashtext('sync:'||resource))`.
- Tabiiy kalitlar: `hemis_id` (UNIQUE), snapshot UNIQUE `(date, scope_type, scope_id, metric)`, `kpi_scores` UNIQUE `(period, tutor, criterion)` + `input_hash`.
- Qo'lda "Hozir sinxronlash" (admin) → `jobs` ga `trigger='manual'`; navbatda bor bo'lsa yangi qo'shilmaydi.
- Bog'liqlik tartibi: departments → groups → employees/tutors → students → tutor_students → metrikalar → snapshot → KPI avtomatik hisob (03:00–06:00 oynasi, ish vaqtidan oldin).

### 4.5 Worker / cron
- `src/worker.ts` — alohida jarayon (`npm run worker`; Docker'da alohida servis, bir xil image). Next.js ichida `setInterval` ISHLATILMAYDI (serverless/standalone qayta ishga tushishlari).
- Scheduler: `sync.schedule` (`app_settings`) dagi cron ifodalari → har daqiqada tekshirib `jobs` ga qo'shadi (dedupe_key bilan). Kutubxona: `cron-parser` (B1 tanlaydi; tarmoq yo'qligi sabab hozircha faqat reja).
- Kechasi: `kpi.recompute(period)` (ochiq davrlar uchun avtomatik mezonlar), `rating.snapshot(provisional)`, eski snapshotlarni siqish, `notify.deadline_soon`.
- Kuzatish: `/settings/sync` sahifasi — oxirgi runlar, xatolar, keyingi run vaqti; 2 ketma-ket `failed` → admin'ga bildirishnoma.

### 4.6 Sinxron (UI vaqtidagi) murojaatlar — faqat ikkita
1. Tyutor login (`ver1/tutor/auth/login`) va profil — B2.
2. Tashrifni HEMIS'ga yuborish — sinxron emas, `jobs` orqali (UI darhol javob oladi, `hemis_push_status='pending'`).

---

## 5. KPI hisoblash (qisqa oqim)
1. Davr `open` → `kpi_participants` snapshot (talaba soni, `load_coef`: <120 → 0.95).
2. Avtomatik mezonlar (`calc_method='auto'`): `data_source` metrikasi davr oxiridagi (yoki davr ichidagi o'rtacha — qoida `params.aggregate`) snapshotdan → `kpi_score_rules` → `kpi_scores(source='auto')` + `explain`.
3. Qo'lda/dalil mezonlari: `kpi_submissions` → `kpi_approval_stages` → oxirgi bosqich `approve` → `kpi_scores(source='approved', score = rule(approved_value))`.
4. Modifikatorlar → gate'lar → `kpi_results` (A, B, total, toifa). 0 ball va >100 siyosati `app_settings` dan (ochiq masala, direktor qarori kutilmoqda).
5. `review` → `closed` (3 ish kuni) → `rating_snapshots(final)` → yil yakunida `final` (Ilmiy kengash).

---

## 6. Seed: 656 va 501 modellari ma'lumot tuzilmasi

Seed fayllari deklarativ TS obyekt (`src/db/seed/kpi-656.ts`, `kpi-501.ts`), idempotent: `kpi_models.code` + `version_no` bo'yicha upsert; `published` versiya mavjud bo'lsa tegilmaydi.

```ts
// src/db/seed/kpi-types.ts
type SeedRule =
  | { kind: "range"; min?: number; max?: number; score: number }         // [min, max)
  | { kind: "linear"; from: number; to: number; scoreFrom: number; scoreTo: number }
  | { kind: "boolean"; score: number };
type SeedCriterion = {
  code: string; name: string; max: number;
  method: "auto" | "manual" | "evidence" | "survey";
  calcKind: "range" | "formula" | "boolean" | "direct" | "competitive";
  source?: string;              // metric key
  approverRole?: Role;
  fields?: FieldDef[];          // dinamik forma
  rules?: SeedRule[];
  explain?: string;             // "Qamrov {pct}% — {num}/{den} …"
};
type SeedBlock = { code: string; part: "A" | "B"; name: string; max: number; evaluatorRole?: Role; criteria: SeedCriterion[] };
type SeedModel = {
  code: "vm656" | "otfiv501"; name: string; legalBasis: string; isDefault: boolean;
  version: { no: 1; totalMax: 100; blocks: SeedBlock[];
    scales: { part: "A" | "total"; code: string; name: string; min: number; max: number; bonusMaxPct?: number }[];
    gates: { code: string; name: string; metric?: string; op: string; threshold?: number }[];
    modifiers: { code: string; name: string; kind: "pct_total" | "add_points" | "multiply"; value: number; condition?: object; appliesTo: "A" | "B" | "total" }[];
    approval: { stageNo: number; role: Role; blockCode?: string }[];
  };
};
```

### 6.1 `vm656` (VM 17.10.2025 №656) — 5 blok / 13 mezon / 100, part = A

| Blok | Max | Baholovchi | Mezon | Max | Usul | Manba (metric) |
|---|---|---|---|---|---|---|
| 1 Qamrov, ma'naviyat darslari, talabalar bahosi | 25 | auto | 1.1 Tashrif qamrovi | 12 | auto/range (80%+ → 12) | `visits.coverage_pct` |
| | | | 1.2 Ma'naviyat darslari | 7 | auto | `kpi.spiritual_lessons` |
| | | | 1.3 Talabalar so'rovi | 6 | survey | `kpi.surveys_score` |
| 2 Natijalar dinamikasi | 25 | auto | 2.1 Davomat | 9 | auto | `attendance.monthly_pct` (dinamika) |
| | | | 2.2 O'zlashtirish | 9 | auto | `academic.gpa_avg` / `academic.debtors` |
| | | | 2.3 Ijtimoiy faollik | 7 | auto | `kpi.social_activity_pct` |
| 3 Ijtimoiy-psixologik muhit | 20 | `leadership` | 3.1 Muhit | 8 | manual | — |
| | | | 3.2 Tadbir/tashriflar | 7 | evidence | — |
| | | | 3.3 Yillik hisobot | 5 | evidence (yil) | — |
| 4 Profilaktika | 15 | `prevention_inspector` | 4.1 Oldini olish | 9 | manual | — |
| | | | 4.2 Hamkorlik tadbirlari | 6 | evidence | — |
| 5 Malaka oshirish va tizim faolligi | 15 | auto | 5.1 Malaka | 8 | auto (+dalil) | `kpi.training_hours` |
| | | | 5.2 Tizimdan foydalanish | 7 | auto | `kpi.system_usage` |

Shkala (`part=total`): unsatisfactory 0–49.99, satisfactory 50–69.99, effective 70–84.99, high 85–100.
Gate'lar: `no_grave_offense` (metric `status.grave_offense` = 0), `visit_coverage_gt10` (`visits.coverage_pct` > 10) → buzilsa `unsatisfactory`.
Modifikator: `load_coef` multiply 0.95, condition `{metric:'students.total', lt:120}`, appliesTo `total`. Me'yor 120–150 `tutors.norm_*`.
Oraliq ball qoidalarining aniq chegaralari (masalan 1.1: 80%+ → 12, 60–80 → 9, …) qaror matnida bo'lsa — o'sha; bo'lmasa B1 `linear` qoida bilan seed qiladi va `docs/board/QUESTIONS.md` ga belgilaydi (tasdiqlash kerak).

### 6.2 `otfiv501` (OTFIV 10.12.2025 №501, 2-ilova) — 7 yo'nalish / 19 mezon / 100, part = A

| Blok | Max | Mezonlar (code: max) | Usul |
|---|---|---|---|
| I Normativ hujjatlardan xabardorlik | 10 | I.a 5, I.b 5 | evidence |
| II Darsdan tashqari vaqt | 20 | II.a 5, II.b 4, II.c 5, II.d 6 | evidence (+auto: `visits.*` qaerda mos) |
| III Ma'naviy-ma'rifiy tadbirlar | 16 | III.a 5, III.b 6, III.c 5 | evidence |
| IV Profilaktika | 15 | IV.a 5, IV.b 5, IV.c 5 | evidence, approver `prevention_inspector` |
| V Turar joy va holidan xabar | 20 | V.a 4, V.b 4, V.c 12 | V.c auto (`visits.coverage_pct`) + evidence |
| VI Mahalla/ota-ona/ijtimoiy himoya | 14 | VI.a 5, VI.b 5, VI.c 4 | evidence |
| VII Talabalar anonim so'rovnomasi | 5 | VII 5 | survey |

(Mezon nomlari to'liq matni `501-ilova2-kpi-nizom.pdf` dan B1 tomonidan ko'chiriladi.)
Shkala (`part=A`): excellent 86–100 (bonus ≤100%), good 71–85 (≤50%), satisfactory 56–70 (≤25%), unsatisfactory 1–55 (intizomiy taklif); 0 ball — ochiq masala (`app_settings.kpi.zero_score_scale`, default `unsatisfactory`).
Modifikatorlar: `false_data` pct_total −10 (komissiya qo'llaydi, dalil majburiy); `student_winner` add_points +15 (dalil: diplom); `over_norm` pct_total +10, condition `{metric:'students.total', gt: norm_max}`.
Tasdiqlash: 1) `dean` 2) `commission` (3 ish kuni); yil yakuni `final` — Ilmiy kengash.

### 6.3 B-blok (ichki) seed
Bo'sh `part='B'` blok shabloni + Excel ko'rsatkichlariga asoslangan namunaviy mezonlar (`draft` versiyada): ijara/TTJ talabalar bilan ishlash, ijtimoiy himoyadagilar, iqtidorli talabalar. Og'irliklar: `kpi_weight_sets` default `w_a=1.0, w_b=0.0` (hujjat raqami kiritilmaguncha B ta'sir qilmaydi).

### 6.4 Boshqa seedlar
`roles.ts` (superadmin bitta, `.env` dagi login bilan, parol birinchi kirishda almashtiriladi), `feature-flags.ts` (§3.11), `metric-defs.ts` (§3.6.1), `app-settings.ts` (sinxron jadvali), `demo.ts` (faqat dev: 3 fakultet, 10 tyutor, 300 sintetik talaba — real PII yo'q).

---

## 7. Ochiq savollar (direktor/boshqalarga)
1. Production domen (`<TYUTOR_DOMAIN>`) — HEMIS OAuth client'ga callback yozish uchun kerak.
2. HEMIS `employee-list` PINFL qaytaradimi? (Yo'q bo'lsa tyutor↔talaba biriktirish tyutor tokeni/qo'lda.)
3. 656 qarorida mezon ichidagi oraliq chegaralar (1.1 dan tashqari) rasmiy matni.
4. A-blok 100 dan oshishi va 0 ball toifasi siyosati.
5. Fayl saqlash: lokal disk (Docker volume) yoki S3-mos — B3 bilan.
