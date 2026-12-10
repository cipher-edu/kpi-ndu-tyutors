# SPRINT 1 — Auth + HEMIS sinxron + o'qish ekranlari

> Muallif: **Q** · Sana: 2026-12-10 · Davomiylik: ~1 hafta · Ishtirokchilar: **B1, B2, B3, F1, F2, F3 (parallel)**; D1/D2 — qo'llab-quvvatlash, O1 — server sinovi.
> Asos: `docs/ARCHITECTURE.md` v1.1 (D-01…D-55), `docs/UX.md` v1.1, `docs/DESIGN.md` v1.1, `docs/reference/BRIEF.md`. ARCH §16 dagi Sprint 1 jadvalidan **shu hujjat ustun** (D-52).
> Har vazifa ID'si (`B2-3`) board va ISSUES'da ishlatiladi. Faqat o'z papkangiz (ARCH §3.1, D-53). Sir, `.env*`, tarmoq — TEAM qoidalari.

## 0. Sprint maqsadi (demo stsenariysi — sprint oxirida Q tekshiradi)

`npm run mock:hemis` + `npm run dev` (`http://127.0.0.1:3200`) + `npm run worker`:
1. Admin **HEMIS OAuth (mock)** orqali kiradi → `/dashboard/overview` (sinxronlangan mock ma'lumoti bilan kartalar va 2+ grafik).
2. Noma'lum xodim OAuth → `/pending`; admin `/settings/users` da rol beradi → foydalanuvchi qayta kirib dashboardni ko'radi.
3. Tyutor **login/parol** (mock `tutor01`) → `/me` (talabalarim, qamrov) → `/students/[id]` → tashrif yozadi (`POST /visits`).
4. 11 marta xato parol → 6-urinishdan HEMIS'ga yuborilmaydi (`RATE_LIMIT`), UI "HEMIS (OAuth) orqali kiring".
5. `/settings/integrations` — ikki alohida karta: OAuth (callback `http://127.0.0.1:3200/api/auth/hemis/employee/callback` nusxalanadi) va Backend API token ("callback kerak emas"); `/settings/sync` — run tarixi, "Hozir ishga tushirish".
6. Mock `rate_limit` stsenariysi yoqilganda: sinxron ≥ 60 s pauza qiladi, keyin davom etadi; UI'da `rate_limited` holat va banner.
7. Yorug'/qorong'i mavzu, 390 px va 1280 px da sinmaydi.

## 1. Bog'liqlik xaritasi (kritik yo'l)

```
B1-1 FK migratsiya ──┐
B2-1 hemis client ───┼─▶ B1-2..4 sync ─▶ B1-5 metrics/snapshot ─▶ B3-3 dashboard/monitoring API ─▶ F2-2/F2-5
B2-2 auth route'lar ─┼─▶ F1-4 login/pending ─────────────────────────────────────────────────────▶ demo 1–4
B2-3 settings svc ───┴─▶ B3-5 users/settings API ─▶ F3-1..4 sozlamalar
B3-1 docs/API.md (1-kun) ─▶ F2/F3 fixture'lar (backend'ni kutmaydi)
F1-1 globals ─▶ F1-2 UI kit ─▶ F1-3 qobiq ─▶ F2/F3 sahifalari (F1-2 tayyor bo'lguncha F2/F3 vaqtinchalik `components/<domen>` ichida ishlamaydi — faqat F1 komponentlari)
```
**Qoida:** frontend backend'ni kutmaydi — `docs/API.md` shakllari bo'yicha fixture (`src/components/<domen>/__fixtures__/*.ts`) bilan boshlaydi; API tayyor bo'lgach faqat data-loader almashadi.
**1-kun e'lonlari (blokerlarni ochadi):** B3-1 `docs/API.md` (Sprint 1 endpointlari), F1-1 globals ulanishi, B2 `isFeatureEnabled/isMaintenance` imzolari, B1 `mock:hemis` skripti.

---

## 2. B1 — ma'lumot / sxema / sinxronlash

| ID | Vazifa | Fayllar | Bog'liqlik | Tugatish mezoni |
|---|---|---|---|---|
| B1-1 | Kesishgan FK'lar migratsiyasi: `tutors.user_id→users`, `users.employee_id→employees`, `user_roles.faculty_id`/`audit_log.faculty_id→departments`, `*.updated_by/resolved_by→users`; `hemis_request_log.caller`, `hemis_rate_state.consecutive_failures` (B2 bilan kelishib) | `src/db/schema/*.ts` (auth.ts — B2 yozadi, B1 generatsiya qiladi), `drizzle/0001_*.sql` | B2 auth.ts o'zgarishi | `db:migrate` 2× idempotent; `drizzle-kit check` toza; mavjud 7 test + FK testlari yashil |
| B1-2 | Sync yadrosi: `src/server/sync/index.ts` → `registerSyncJobs()`, `syncScheduleSource` (B3 imzosi, QUESTIONS); umumiy runner: cursor (`updated_at_from = last − 10 daq`), `limit=200`, sahifa = tranzaksiya, upsert `ON CONFLICT … WHERE hemis_updated_at IS DISTINCT FROM`, `sync_runs`/`sync_errors`/`sync_conflicts`, `pg_advisory_xact_lock` + `dedupe_key='sync:<resource>'` | `src/server/sync/{index,runner,cursor}.ts` | B2-1 `data.ts` (mock bilan parallel) | bitta resursga 2 parallel run bo'lmaydi (test); zod rad etgan element `sync_errors` ga, run `partial` |
| B1-3 | Resurslar: departments, groups, classifiers, employees(+tutors), students (incremental + full) — ARCH §10.2 vaqtlari (full faqat 02:00–05:00, D-49); `passport_*` hech qachon; PINFL → faqat `pinfl_hash` | `src/server/sync/resources/*.ts`, `mappers/*.ts` | B1-2 | mock (60 talaba) bilan to'liq sync; qayta run — 0 upsert; haftalik full'da ko'rilmaganlar `hemis_active=false` |
| B1-4 | Tyutor↔talaba: `tutor_pin` (PINFL faqat xotirada) → tutor API `profile/groups` → qo'lda; `tutor_groups`/`tutor_students` tarixi (`valid_to`) | `src/server/sync/resources/assignments.ts` | B1-3, B2-1 `tutor.ts` | bir talaba bir vaqtda bitta faol tyutorda (partial unique testi); `items[0]` yo'q — 0/>1 moslik `sync_conflicts` |
| B1-5 | `metric_defs` seed + `buildMetrics()` (sof) → `monitoring_snapshots` (Sprint 1 metrikalari: talabalar soni/jins/yashash, yuklama, tashrif qamrovi, GPA, davomat bor bo'lsa), `metrics:build` job | `src/server/sync/metrics.ts`, `src/db/seed/metric-defs.ts` | B1-3 | sof funksiya unit testlari (0, bo'sh, max); `sum_mismatch` uchun numerator/denominator saqlanadi |
| B1-6 | Seed: `feature_flags` (§14), `app_settings` (`sync.schedule`, `monitoring.zones` (D-51), `calendar`, `students.norm`), superadmin (`SUPERADMIN_LOGIN`, parol konsolga **bir marta**, `source=seed`), demo (3 fakultet, 10 tyutor, 300 sintetik talaba — "Demo" belgili) — idempotent | `src/db/seed.ts`, `src/db/seed/*.ts` | B1-1 | `npm run db:seed` 2× — dublikat yo'q; prod'da (`DATABASE_URL`) demo seed o'chiq |
| B1-7 | Konfiglar (D-53): `eslint.config.mjs` ga engine qoidasi (B3.md matni); `package.json`: `mock:hemis`; O1 so'rovi — `tsx` → `dependencies` yoki `worker:prod`/`db:migrate:prod` (qaror B1.md da) | `eslint.config.mjs`, `package.json` | — | `npm run lint` toza; `src/server/kpi/engine` ga `@/db` importi lint xatosi beradi (sinov) |
| B1-8 | I-25: "sport razryadi", "intizomiy chora" manbasi (OpenAPI) — natija B1.md ga | — | — | QUESTIONS javobi |

**QA nuqtalari (B1):** (1) sync jurnali va loglarda PINFL/passport yo'q (grep test); (2) to'liq sync jadvali faqat 02:00–05:00 cron'da; (3) 429 stsenariysida run `failed` emas — job ≥ 60 s keyin qayta (B3 retryPolicy); (4) `hemisFetch` dan tashqari `fetch` HEMIS'ga yo'q (`grep -r "fetch(" src/server/sync` → 0).

---

## 3. B2 — auth / xavfsizlik / HEMIS client

| ID | Vazifa | Fayllar | Bog'liqlik | Tugatish mezoni |
|---|---|---|---|---|
| B2-1 | HEMIS client to'liq: `config.ts` (`getOAuthConfig(portal)` ⟂ `getDataConfig()` — bir-birini ko'rmaydi; DB `integration_secrets` > env), `envelope.ts` (Tutor `{ok,…,data\|result}`, Backend `{success,data,error}`, 200+`ok:false` xato, CAPTCHA), `oauth.ts`, `data.ts` (`HEMIS_API_TOKEN`), `tutor.ts` (tyutor bo'yicha 1/s), `schemas/*` (zod, `passport_*` yo'q); kesh (ARCH §10.1); mock'ga `group-list`/`student-list` dan tashqari Sprint 1 resurslari (`classifier-list`, `student-gpa-list`, `attendance-stat`) | `src/server/hemis/*`, `tests/mocks/hemis/*` | — (Sprint 0 limiter/http tayyor) | barcha chaqiruvlar `hemisFetch` orqali; mock bilan integratsiya testlari; OAuth sir Data config'da ko'rinmaydi (test) |
| B2-2 | Auth route'lar (ARCH §4.1): `hemis/{employee\|student}/start`, `…/callback` (redirect_uri faqat `${APP_ORIGIN}/api/auth/hemis/${portal}/callback`, state+PKCE `te_oauth`, `Referrer-Policy: no-referrer`), `tutor/login` (lockout login 5/15, IP 8/10 → HEMIS'ga yuborilmaydi; CAPTCHA → `HEMIS_CAPTCHA`), `logout`, `me`, `login` (emergency, flag bilan); identity linking §4.4 (`items[0]` yo'q, `pending`, `not_participant`, avtomatik faqat `tutor`); `hemis_tutor_tokens` seal; talaba portali → faqat `te_survey` | `src/app/api/auth/**`, `src/server/auth/{oauth,tutor-login,linking,emergency}.ts` | B1-3 (employees jadvali to'ldirilgan bo'lishi — testda fixture) | §4 xato enumlari aynan; callback'da token URL/log/javobda yo'q; `localhost` redirect yo'q; sessiya rotatsiyasi testi |
| B2-3 | Settings servisi: `isFeatureEnabled(key)`, `isMaintenance()` (worker uchun `next/headers`siz — B3 so'rovi), `getAppSetting`, `integration_secrets` CRUD (qiymat hech qachon qaytmaydi, `hint` oxirgi 4), `testIntegration(key)` (`version-info`, 15 daqiqada ≤ 1) | `src/server/settings/*` | B2-1 | B3 worker flag resolverini ulaydi; secret javobda yo'qligi testi |
| B2-4 | Audit yozuvchi `audit(ctx, action, entity, before, after)` (redact), `resolveTutorId` (stub o'rniga `tutors.user_id`), `purgeExpiredSessions`/`purgeRateLimitHits` cleanup uchun | `src/server/security/audit.ts`, `src/server/auth/session.ts` | B1-1 | audit append-only; redact testi (`token`, `pinfl`, `password`) |
| B2-5 | Middleware: CSP nonce (`te_theme` inline skript uchun, D-51), `form-action 'self' https://hemis.nspi.uz https://student.nspi.uz`, ochiq yo'llar ro'yxati §12 (+ `/help` — sessiya talab qiladi) | `src/middleware.ts` | — | CSP header testi; nonce har so'rovda yangi |
| B2-6 | RBAC: `kpi.contest.read`, `kpi.contest.apply` (D-45, I-27); `ROLE_LABELS` UI matnlari bilan | `src/server/rbac.ts` | — | matritsa testi ARCH §5.2 jadvali bilan 1:1 (jadvaldan generatsiya qilingan fixture) |

**QA nuqtalari (B2):** (1) BRIEF rate-limit 9-band testlari yashil (50 parallel → ≤ MAX_RPS; 429 → global pauza; lockout); (2) OAuth callback e2e mock bilan: state buzilgan → `/login?error=state`; boshqa OTM (`university_id`) → `foreign`; (3) `grep -rn "localhost" src/ | grep -v test` → callback/APP_ORIGIN da yo'q; (4) `.env.example` da faqat nomlar, qiymat yo'q; (5) tyutor xato paroli hech qachon qayta yuborilmaydi (mock `__mock/stats` bilan).

---

## 4. B3 — domen servislari / `/api/v1` / fon ishlari

| ID | Vazifa | Fayllar | Bog'liqlik | Tugatish mezoni |
|---|---|---|---|---|
| B3-1 | **1-kun:** `docs/API.md` — Sprint 1 endpointlari javob shakllari (tutors, tutors/:id/*, students (ro'yxat, :id, contact), visits, applications, dashboard/overview, monitoring/:tab, users/roles, settings/{integrations,features,sync,risk-rules}, sync/{run,runs}, feature-flags, search) + namuna JSON | `docs/API.md` | — | F2/F3 shu shakllardan fixture yasaydi; o'zgarish faqat changelog bilan |
| B3-2 | Servislar + route'lar: `org`, `tutors` (`GET /tutors`, `/:id`, `/:id/students`, `/:id/groups`, `PATCH /:id`), `students` (`GET /students` filtrlar, `/:id`, `/:id/contact` + audit `student.contact.view`, `PUT /:id/profile-ext`), `visits` (`GET ?view`, `/by-tutor/:id/not-visited`, `POST` (geo, sana davr ichida), `PATCH` 24 soat), `applications` (o'qish) | `src/server/{org,students,visits,applications}/*`, `src/app/api/v1/**` | B2 rbac (tayyor), B1-3 | har endpoint: zod → requirePermission → scopeWhere → audit; **scope tashqarisi 404 testi**; tyutor faqat o'zinikini ko'radi |
| B3-3 | `dashboard/overview` va `monitoring/:tab` (9 tab, Sprint 1 da snapshotda bor metrikalar; yo'qlari `null` + `source` belgisi), `ai-summary` — flag o'chiq → 403 `feature_disabled` | `src/server/monitoring/*`, `src/server/dashboard/*` | B1-5 | sahifalar HEMIS'ni chaqirmaydi (import tekshiruvi: `server/hemis` faqat auth/sync/settings/visits); `asOf` meta har javobda |
| B3-4 | `users`/`roles` (`GET/POST/PATCH /users`, rol berish `basis_doc` komissiya uchun majburiy, `identities/:id/approve`, status → `revokeAllUserSessions`), `GET /audit-log` | `src/server/users/*` | B2-4 | admin superadmin'ga tegmaydi (test); rol o'zgarsa sessiyalar bekor |
| B3-5 | Sozlamalar API: `feature-flags` (joriy foydalanuvchi), `settings/feature-flags[/:key]`, `settings/integrations` (B2-3 orqali, sir qaytmaydi), `settings/risk-rules` (`zones`, D-51), `settings/sync`, `POST /sync/run` (202, dedupe), `GET /sync/runs[/:id]`, `GET /settings/hemis-requests`, `GET /search?q=` | `src/server/settings-api/*` yoki `src/app/api/v1/settings/**` | B2-3, B1-2 | `integrations.manage` faqat superadmin; javoblarda `sealed`/qiymat yo'q (snapshot test) |
| B3-6 | Worker: B1 `registerSyncJobs` + `syncScheduleSource` ulash; B2 flag/maintenance resolver; health `?ready=1` (DB `select 1`) + worker heartbeat (`app_settings.worker.heartbeat`); `anomaly:check` — Sprint 1 qoidalari `tutor_overload`, `sum_mismatch`, `stale_sync` | `src/worker.ts`, `src/server/jobs/handlers.ts`, `src/app/api/health/route.ts`, `src/server/anomalies/*` | B1-2, B2-3 | worker smoke: sync job → run `success`; heartbeat 2 daqiqadan eski → health `worker:"stale"` |

**QA nuqtalari (B3):** (1) `tests/api/*` — har endpoint uchun 401/403/404(scope)/400(zod)/200; (2) javob konverti `{data}`/`{data,meta}`/`{error:{code,message,requestId}}` aynan §9.1; (3) mutatsiyalarda Origin tekshiruvi; (4) talaba kontakti audit yozuvi bilan; (5) ro'yxatlar `size ≤ 200`, standart 50.

---

## 5. F1 — UI kit, qobiq, login

| ID | Vazifa | Fayllar | Bog'liqlik | Tugatish mezoni |
|---|---|---|---|---|
| F1-1 | **1-kun (I-26 blocker):** `src/app/globals.css` → `@import "tailwindcss"; @import "../styles/globals.css";`; root layout: `<html lang data-theme>` (`te_theme`/`te_lang` cookie, D-51; nonce'li inline skript), Inter (lokal) | `src/app/globals.css`, `src/app/layout.tsx`, `public/fonts/*` | B2-5 (nonce) — nonce bo'lmasa vaqtincha cookie-only | yorug'/qorong'i almashadi, miltillamaydi; Tailwind klasslari `bg-surface`, `text-muted` ishlaydi |
| F1-2 | UI kit 1-qism (DESIGN §7 nomlari va props AYNAN, D-47): `Button`, `IconButton`, `Badge`, `StatusPill` + `ui/status.ts` (DESIGN §2 STATUS_TONES, UX §3.7 matnlari), `KpiCategoryBadge` + `ui/kpi.ts`, `ZoneValue` + `ui/zone.ts`, `Avatar`, `Tooltip`, `Card`, `StatCard`, `StatGrid`, `Tabs`, `SegmentedControl`, `FilterChips`, `FilterBar`, `SearchInput`, `Select`, `Combobox`, `Input`/`Textarea`/`Checkbox`/`Switch`, `FieldRow`, `PageHeader`, `Pagination` (50/100/200), `DataTable` (§7.6 tipi: server sort/pagination, ustunlar, CSV eksport, loading/error/empty, mobil sticky ustun), `Drawer`, `Modal`, `ConfirmDialog`, `Toast`, `Alert`, `Banner`, `EmptyState` (5 variant), `Skeleton*`, `CopyField`, `SecretField`, `Progress`, `ChartCard` + `Donut` + `BarChart`, `ui/strings.ts` | `src/components/ui/**` | F1-1 | qattiq hex yo'q (`grep -rE "#[0-9a-fA-F]{3,6}" src/components` → 0); har komponent klaviatura + `aria-*` (DESIGN §4); unit testlar (`tests/unit/ui`): zoneOf, status xaritasi, DataTable sort/aria-sort |
| F1-3 | Qobiq: `AppShell`, `Sidebar` (`nav.ts` — UX §1.2 jadvali aynan, `perm` B2 rbac), `Topbar` (breadcrumb, til, mavzu, bildirishnoma qo'ng'irog'i, `UserMenu` — rol almashtirgich yo'q), `DataFreshness` (oxirgi sync), `(app)/layout.tsx` (`requirePageUser`), 403/404 sahifalari (`EmptyState`), `/help` statik | `src/components/shell/**`, `src/app/(app)/layout.tsx`, `src/app/(app)/{help,not-found}*`, `src/app/(app)/notifications/**` (bo'sh holat) | F1-2, B2 `requirePageUser` | 8 rol uchun sidebar snapshot testi UX §1.2 bilan 1:1; < 1024 px drawer menyu |
| F1-4 | `/login` (UX §4.1.1: OAuth asosiy — to'liq sahifa o'tishi; tyutor login/parol disclosure; `LOGIN_ERRORS` matnlari; 429/CAPTCHA → "HEMIS (OAuth) orqali kiring", taymer), `/pending` (3 holat, 60 s `/api/auth/me`), `/maintenance` | `src/app/{login,pending,maintenance}/**` | B2-2 (mock bilan boshlanadi) | parol hech qayerda saqlanmaydi; ikki marta bosish bloklangan; 390 px |

**QA nuqtalari (F1):** (1) DESIGN §9 kontrast: axe (Playwright `@axe-core` yo'q — qo'lda checklist + tokenlar hisobi) ikkala mavzuda login, dashboard; (2) fokus doim ko'rinadi; Tab tartibi; Drawer Esc + fokus qaytishi; (3) komponent nomlari DESIGN §7 bilan bir xil (UX §6 jadvali bo'yicha tekshiruv); (4) `"use client"` faqat interaktiv komponentlarda.

---

## 6. F2 — dashboard, tyutorlar, talabalar, tashriflar, kabinet

| ID | Vazifa | Fayllar | Bog'liqlik | Tugatish mezoni |
|---|---|---|---|---|
| F2-1 | Fixture'lar `docs/API.md` shakllari bo'yicha (tutors, students, visits, overview, monitoring) — keyin real loader | `src/components/{dashboard,tutors,visits}/__fixtures__/*` | B3-1 | fixture tiplari API tiplaridan (`import type`) |
| F2-2 | `/dashboard/overview` (UX §4.2.1: 6 StatCard, donut ×4, bar — kontrakt/davomat/yashash holati, fakultetlar; filtrlar URL query'da; segment bosish → drill-down; `sum_mismatch` ogohlantirishi; "HEMIS ma'lumoti hali yuklanmagan" holati); `/dashboard/[tab]` qolgan tablar — "Sprint 2/3" EmptyState `disabled` | `src/app/(app)/dashboard/**`, `src/components/dashboard/*` | F1-2, B3-3 | 4 holat; grafik "Jadval ko'rinishi"; `(app)/page.tsx` redirect (tyutor → `/me`) |
| F2-3 | `/tutors` (UX §4.3: kartalar, filtrlar, jadval, ⚠ > 150, sahifalash 50, CSV) va `/tutors/[id]` (Umumiy, Talabalar, Guruhlar, Tashriflar tablari; KPI/Monitoring tablari Sprint 2) | `src/app/(app)/tutors/**`, `src/components/tutors/*` | B3-2 | scope: dekan faqat o'z fakulteti (filtr qulflangan chip) |
| F2-4 | `/students/[id]` — talaba pasporti (UX §4.4; kontakt maskalangan, "Ko'rsatish" → `GET /students/:id/contact` + "jurnalga yoziladi"), `profile-ext` drawer formasi (Excel maydonlari) | `src/app/(app)/students/**`, `src/components/visits/StudentPassport.tsx` | B3-2 | `read_sensitive` yo'q → "•••• (ruxsat yo'q)"; 404 scope |
| F2-5 | `/visits` (2 ko'rinish, "Tashrif etilmaganlar" drawer, CSV) + `VisitForm` (geolokatsiya, rad etilsa "joylashuvsiz", onlayn — so'ralmaydi, sana validatsiyasi) | `src/app/(app)/visits/**`, `src/components/visits/*` | B3-2 | mobil 390 px da forma to'liq ishlaydi; `Permissions-Policy: geolocation=(self)` bilan |
| F2-6 | `/me`, `/me/students` (UX §4.8; KPI kartasi — Sprint 2 placeholder; HEMIS tokeni holati), `/me/tasks` — "Sprint 3" bo'sh holat | `src/app/(app)/me/**` | B3-2, B2 `auth/me.tutorId` | tyutor boshqa tyutor talabasini ko'ra olmaydi (e2e) |

**QA nuqtalari (F2):** (1) sahifalarda HEMIS'ga to'g'ridan-to'g'ri so'rov yo'q (faqat `/api/v1` yoki servis); (2) URL holati: tab — yo'l, filtr — query, drawer — `?tutor=`; "orqaga" ishlaydi; (3) raqam formati `1 234`, ball 2 xona, `te-num`; (4) bo'sh/yuklanish/xato/403 har sahifada.

---

## 7. F3 — sozlamalar (+ KPI panel prototipi)

| ID | Vazifa | Fayllar | Bog'liqlik | Tugatish mezoni |
|---|---|---|---|---|
| F3-1 | `/settings/*` qobig'i (chap menyu UX §1.3, ruxsat bo'yicha) | `src/app/(app)/settings/layout.tsx`, `src/components/settings/*` | F1-3 | admin/superadmin/dean ko'rinishlari farqi testi |
| F3-2 | `/settings/integrations` (UX §4.11.2): **1. OAuth** kartasi (client_id, `SecretField`, callback prod/dev — `CopyField`, `APP_ORIGIN` dan, tahrirlanmaydi, "localhost emas — 127.0.0.1") va **2. Backend API token** kartasi ("Callback kerak emas", ogohlantirish "kirish kalitidan alohida"), "Ulanishni tekshirish", HEMIS so'rovlari/daq + oxirgi 429 + circuit; Telegram/SMTP/AI kartalari — o'qish | `src/app/(app)/settings/integrations/**` | B3-5, B2-3 | sir qiymati DOM'da hech qachon yo'q (test); kalit yozish faqat superadmin; saqlangach input tozalanadi |
| F3-3 | `/settings/users` (pending birinchi, rol berish drawer — `basis_doc` komissiya uchun majburiy, bloklash, identities tasdig'i), `/settings/features` (guruhlangan switchlar, `integration.hemis` o'chirish — modal), `/settings/sync` (Resurslar, Tarix, Konfliktlar, HEMIS so'rovlari; Anomaliyalar tabi — Sprint 2) | `src/app/(app)/settings/{users,features,sync}/**` | B3-4, B3-5 | 409 (`version`) banneri; audit yozuvi har o'zgarishda (API tomonida) |
| F3-4 | `/settings/audit` (o'qish, filtrlar, diff drawer `[yashirin]`) | `src/app/(app)/settings/audit/**` | B3-4 | redakt maydonlar ko'rinmaydi |
| F3-5 | Sprint 0 qoldig'i: "Tyutor KPI tahlili" `KpiAnalysisPanel` prototipi `SAMPLE_RESULT_656` (`toKpiResultDto`) bilan, `/dev/kpi-panel` (prod'da 404) | `src/components/kpi/*`, `src/app/(app)/dev/**` | F1-2 (`KpiRing`, `KpiScaleBar`, `CriterionRow`, `BlockScoreCard`, `ThresholdList` — F1 Sprint 1 oxirida; ungacha F3 F1'ga QUESTIONS orqali so'rov) | golden 1: 79.72 "Samarali", forced holati, `not_evaluated` — vizual tekshiruv |

**QA nuqtalari (F3):** (1) `/settings/integrations` — ikki kalit hech qachon bitta formada emas (BRIEF/D-03); callback qatori aynan ARCH §0; (2) `SecretField` — `type=password`, autocomplete off, qiymat state'da saqlashdan keyin tozalanadi; (3) ruxsatsiz foydalanuvchi to'g'ridan-to'g'ri URL → 403 sahifa.

---

## 8. D1 / D2 / O1 (qo'llab-quvvatlash)
- **D1:** F1 savollariga 24 soatda javob; D-46/D-47 o'zgarishlarini ko'rib chiqish (DESIGN v1.1); ikon to'plami ro'yxati; I-22 (choropleth) — Sprint 3 gacha.
- **D2:** UX v1.1 ni ko'rib chiqish (Q tahrirlari); Sprint 2 ekranlari (KPI dalil, navbat) uchun matnlar `ui/strings.ts` kalitlari ro'yxati; I-23 (e'lonlar ekrani) taklifi.
- **O1:** serverda birinchi sinov (`docker compose build/config`, migrate, health); `deploy/*` dagi domen — Q-01 javobidan keyin.

## 9. Sprint 1 Definition of Done (ARCH §15 + quyidagilar)
1. `npm run typecheck`, `npm run lint`, `npm test` — butun loyiha bo'yicha toza (o'z modulingiz emas, **butun** — boshqaning testini buzgan bo'lsangiz ham sizning vazifangiz tugamagan).
2. §0 demo stsenariysi 1–7 mock bilan o'tadi; Q `tests/e2e/sprint1.spec.ts` (Playwright, mock :3299) yozadi va yuritadi.
3. Har agent `docs/board/<KOD>.md`: nima qilindi, **buyruq + natija**, ochiq xavflar, kimdan nima kutadi.
4. ISSUES'da Sprint 1 ga tegishli `blocker/high` ochiq yozuv yo'q (I-24 — foydalanuvchi qarori Q-17 bilan, istisno).
5. ARCH dan farq — faqat QUESTIONS → Q → DECISIONS orqali.

## 10. Q tekshiruv jadvali
| Qachon | Nima |
|---|---|
| 1-kun oxiri | B3-1 `docs/API.md`, F1-1 globals, B1-7 `mock:hemis` — bor/yo'q; yo'q bo'lsa ISSUES `high` |
| 3-kun | B2-1/B2-2 mock integratsiya testlari; B1-3 to'liq sync mock bilan; F1-2 DataTable demo |
| 5-kun | API ↔ fixture mosligi (F2/F3 loaderlar realga o'tgan); RBAC 404 testlari; BRIEF rate-limit testlari |
| Sprint oxiri | e2e `sprint1.spec.ts`, a11y checklist (ikki mavzu, 390/1280), xavfsizlik grep'lari (sir/PINFL/localhost/hex), board yangilanganligi |
