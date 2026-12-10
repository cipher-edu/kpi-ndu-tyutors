# Tyutor ERP — ARXITEKTURA (yagona haqiqat)

> Muallif: **Q (QA lead)** · Sana: 2026-12-10 · Holat: **v1, amalda**.
> Manba: `docs/reference/BRIEF.md` (talablar). Bu hujjat `docs/architecture/A1-system-data.md`, `A2-auth-security-integration.md`,
> `A3-domain-api.md` ning **o'rnini bosadi**: ular tarix sifatida qoladi. Ziddiyat bo'lsa — **shu hujjat ustun**.
> O'zgartirish faqat `docs/board/DECISIONS.md` ga yozuv + Q tasdig'i bilan. Qarorlar sabablari: `docs/board/DECISIONS.md` (D-01 … D-55).
> v1.1 (2026-12-10, Q): BRIEF yangilanishi (domen, `127.0.0.1`, HEMIS rate-limit qoidalari), UX/DESIGN va Sprint 0 kodi bilan moslash — D-41 … D-55.
> v1.2 (2026-12-10, Q): O1/N1/S1 natijalari qabul qilindi — KPI talqinlari (§7), xavfsizlik qarorlari (§5.2, §6, §10.1, §12, §13), yangi rollar egaligi (§3.1) — D-56 … D-68.

---

## 0. HEMIS: callback URL va ikki xil kalit (foydalanuvchi savoliga yakuniy javob)

HEMIS bilan **ikki mustaqil ulanish** bor. Ular **hech qachon** bir-birining kalitini ishlatmaydi.

| | 1) Kirish (auth) — OAuth2 Authorization Code | 2) Ma'lumot yuklash (sync) — Backend API |
|---|---|---|
| HEMIS tomoni | xodim: `https://hemis.nspi.uz/oauth/*`; talaba: `https://student.nspi.uz/oauth/*` | `https://student.nspi.uz/rest/v1/data/*` |
| Kalit | OAuth client: `client_id` + `client_secret` (har portalga **alohida client**) | **"API User" Bearer token** — HEMIS admin beradigan **boshqa kalit** |
| Callback kerakmi | **Ha** — `redirect_uri` HEMIS client sozlamasida ro'yxatga olinadi | **Yo'q** — server → HEMIS, callback yo'q |
| Kim ishlatadi | faqat `src/app/api/auth/hemis/**` (→ `src/server/hemis/oauth.ts`) | faqat worker/sync (→ `src/server/hemis/data.ts`), brauzer hech qachon |
| Env | `HEMIS_OAUTH_EMPLOYEE_CLIENT_ID/_SECRET`, `HEMIS_OAUTH_STUDENT_CLIENT_ID/_SECRET` | `HEMIS_API_TOKEN` |

**HEMIS OAuth client'ga yoziladigan callback (redirect_uri) — aynan shunday:**

| Muhit | Xodim portali client'i (`hemis.nspi.uz`) — **majburiy** | Talaba portali client'i (`student.nspi.uz`) — ixtiyoriy (so'rovnoma) |
|---|---|---|
| Production | `https://<ERP_DOMEN>/api/auth/hemis/employee/callback` | `https://<ERP_DOMEN>/api/auth/hemis/student/callback` |
| Lokal dev | `http://127.0.0.1:3200/api/auth/hemis/employee/callback` | `http://127.0.0.1:3200/api/auth/hemis/student/callback` |

- `<ERP_DOMEN>` — hali tasdiqlanmagan (taklif: `tyutor.nsuni.uz` — universitet loyihalari `*.nsuni.uz` da, BRIEF; QUESTIONS Q-01). Prod'da faqat `https`, oxirida `/` yo'q, query yo'q, wildcard yo'q — belgima-belgi mos.
- Kod redirect_uri ni **faqat** `APP_ORIGIN` + qat'iy yo'ldan yig'adi (`${APP_ORIGIN}/api/auth/hemis/${portal}/callback`); `Host` sarlavhasidan olinmaydi. Env'da alohida `REDIRECT_URI` yo'q.
- HEMIS OAuth client bir nechta redirect URI'ni **vergul bilan** qabul qiladi: prod va dev callback'ni bitta client'ga birga yozish mumkin
  (`https://<ERP_DOMEN>/api/auth/hemis/employee/callback,http://127.0.0.1:3200/api/auth/hemis/employee/callback`).
  HEMIS `localhost`ni **rad etadi**, `http://127.0.0.1:<port>` ni qabul qiladi → dev'da brauzerda ham faqat `http://127.0.0.1:3200` ochiladi (cookie mosligi).
- Tyutor ERP uchun HEMIS'da **alohida** OAuth client so'raladi (boshqa universitet loyihalari bilan secret ulashilmaydi).
- Sozlamalar → Integratsiyalar sahifasida ikkala callback "faqat o'qish + Nusxalash" ko'rinishida ko'rsatiladi.

---

## 1. Maqsad va doira

NDPI (HEMIS: `hemis.nspi.uz` / `student.nspi.uz`) uchun tyutorlar faoliyatini boshqarish ERP: monitoring (HEMIS keshi),
KPI baholash (versiyalanadigan model: 501-ilova va VM 656 seed), dalil yuklash va komissiya tasdig'i, reyting, rag'batlantirish,
anonim so'rovnoma, hisobotlar. `tyutor.hemis.uz` — faqat ilhom; arxitektura o'zimizniki.

**Doira tashqarisida (v1):** mobil ilova, ko'p OTM (lekin `HEMIS_UNIVERSITY_ID` tekshiruvi bor), HEMIS'ga yozish (faqat tashrif push, flag bilan).

## 2. Stek (qat'iy)

Next.js 15 (App Router, `output: standalone`, Route Handlers + Server Actions) · TypeScript strict · Drizzle ORM + PostgreSQL 16
(dev: PGlite socket) · Tailwind 4 + CSS tokenlar · zod · vitest · Playwright. **Dev port 3200**, HEMIS mock **3299**.
Navbat — PostgreSQL `jobs` jadvali (Redis yo'q). Worker — alohida Node jarayoni (`npm run worker`), xuddi shu kod bazasi.
Namuna: `~/Desktop/karvon-admin` (faqat o'qish; `.env*` OCHILMAYDI).

```
Brauzer (RSC + client) ──httpOnly te_session──▶ Next.js 15 (:3200)
   src/app/(app)/**  ekranlar (RSC + Server Actions)
   src/app/api/auth/**   auth (OAuth start/callback, tutor login, logout, me)
   src/app/api/v1/**     REST (JSON) + /api/v1/public/** (so'rovnoma)
        ▼
   src/server/<domain>/service.ts   zod → requirePermission → scopeWhere → repo (Drizzle) → audit
        ▼
   PostgreSQL / PGlite      ◀── worker (src/worker.ts): scheduler + jobs (sync, KPI hisob, SLA, notify, report)
                                       └── src/server/hemis/* (server-only HEMIS client) ──▶ HEMIS
```

Tamoyillar: (1) bitta xizmat qatlami — Server Action va Route Handler bir xil servisni chaqiradi; (2) scope **serverda** har so'rovda;
(3) HEMIS — manba, biz — kesh + o'z domenimiz (sync bizning ma'lumotni o'chirmaydi, faqat `hemis_active=false`);
(4) nashr qilingan KPI versiyasi o'zgarmaydi; (5) PII minimal; (6) idempotentlik (upsert + tabiiy kalit + hash).
UI so'rovi vaqtida HEMIS'ga sinxron murojaat **faqat**: OAuth callback va tyutor login.

---

## 3. Papka tuzilmasi va egalik

```
tyutor-erp/
├─ src/
│  ├─ app/
│  │  ├─ (app)/layout.tsx              F1  qobiq: sidebar, topbar, mavzu, til, bildirishnoma qo'ng'irog'i, banner
│  │  ├─ (app)/page.tsx                F2  → redirect /dashboard (tyutor → /me)
│  │  ├─ (app)/dashboard/[tab]/        F2  overview|risk|social|rating|tutor-kpi
│  │  ├─ (app)/monitoring/[tab]/       F2  9 tab + AI xulosa kartasi
│  │  ├─ (app)/tutors/, tutors/[id]/   F2
│  │  ├─ (app)/students/[id]/          F2
│  │  ├─ (app)/visits/                 F2
│  │  ├─ (app)/applications/           F2  arizalar monitoringi
│  │  ├─ (app)/me/                     F2  tyutor kabineti (talabalarim, tashriflarim, KPI qisqa)
│  │  ├─ (app)/kpi/**                  F3  my, review, results, rating, incentives, models, periods, surveys, contest
│  │  ├─ (app)/reports/                F3
│  │  ├─ (app)/settings/**             F3  features, integrations, participants, users, calendar, risk-rules, sync, audit, security (Sprint 4)
│  │  ├─ (app)/notifications/          F1
│  │  ├─ (app)/help/                   F1  "Yordam va yo'riqnoma" (statik, D-43)
│  │  ├─ login/, pending/, maintenance/ F1 (B2 server action/route'larini chaqiradi)
│  │  ├─ s/[token]/                    F3  anonim so'rovnoma (login'siz)
│  │  └─ api/
│  │     ├─ auth/**                    B2
│  │     ├─ v1/**                      B3  (route fayllari yupqa; servislar chaqiriladi)
│  │     └─ health/route.ts            B3
│  ├─ components/
│  │  ├─ ui/*                          F1  (D1 spesifikatsiyasi bo'yicha: Button, Table, Card, Tabs, Chip, Drawer, Chart…)
│  │  ├─ shell/*                       F1
│  │  ├─ dashboard/*, monitoring/*, tutors/*, visits/*   F2
│  │  └─ kpi/*, settings/*, reports/*, survey/*          F3  (KPI tahlil paneli — F3, F2 dashboardda qayta ishlatadi)
│  ├─ styles/tokens.css, globals.css   D1
│  ├─ server/
│  │  ├─ auth/        B2  sessiya, OAuth oqimi, tyutor login, identity linking, emergency login
│  │  ├─ security/    B2  secret-box, rate-limit, audit, ip, scanner, pii-hash, upload-guard (magic bytes)
│  │  ├─ rbac.ts      B2  rollar → ruxsatlar, requirePermission, scopeWhere
│  │  ├─ hemis/       B2  server-only HEMIS client: config, http, envelope, oauth, data, tutor, schemas/*, errors
│  │  ├─ settings/    B2  feature flags, integration_secrets, app_settings, maintenance
│  │  ├─ sync/        B1  sync job handlerlari, mapperlar (HEMIS → DB), cursorlar, metrikalar builder (snapshot)
│  │  ├─ http/        B3  handler, errors, response, query, validation (karvon uslubi)
│  │  ├─ jobs/        B3  navbat, scheduler, job registry (B1 sync handlerlarini ro'yxatga oladi)
│  │  ├─ kpi/engine/  B3  SOF dvigatel (DB/Next importi taqiqlangan)
│  │  ├─ kpi/*        B3  models, periods, submissions/evidence, review, results, rating, incentives, flags, contest
│  │  ├─ org/ students/ visits/ monitoring/ applications/ surveys/ notify/ reports/ anomalies/ upload/ ai/   B3
│  ├─ db/
│  │  ├─ schema/*.ts (auth.ts dan tashqari), schema.ts, client.ts, migrate.ts, seed/*   B1
│  │  └─ schema/auth.ts                B2 (users, user_identities, sessions, user_roles, hemis_tutor_tokens,
│  │                                       integration_secrets, audit_log, security_incidents, ip_blocks)
│  ├─ middleware.ts                    B2
│  └─ worker.ts                        B3
├─ drizzle/                            B1 migratsiyalar
├─ tests/unit/<egasi papkasi>, tests/api, tests/e2e   — har kim o'z modulining testi; e2e — Q
├─ tests/fixtures/kpi/                N1  normativ golden fiksturalar (o'zgartirish N1 + Q; B3 faqat o'qiydi, D-56)
├─ tests/mocks/hemis/                  B2  HEMIS mock server (:3299, OAuth + Data + Tutor API)
└─ docs/
   ├─ ARCHITECTURE.md, TEAM.md, board/{DECISIONS,ISSUES,QUESTIONS}.md   Q
   ├─ board/<KOD>.md                   har kim o'ziniki
   ├─ DESIGN.md                        D1
   ├─ UX.md                            D2
   └─ API.md                           B3 (shu hujjat §9 dan kengaytirilgan, endpointlar ro'yxati)
```

### 3.1 Egalik jadvali

| Kod | Rol | Egasi bo'lgan yo'llar | Asosiy natija |
|---|---|---|---|
| **B1** | Backend — ma'lumot / sxema / sinxronlash | `src/db/**` (auth.ts'dan tashqari), `drizzle/`, `src/server/sync/**`, seed (656, 501, metric_defs, flags, demo), loyiha konfiglari (`package.json`, `tsconfig`, `eslint.config.mjs`, `next.config`, `drizzle.config.ts`, `vitest.config`, D-53) | sxema+migratsiya, PGlite tekshiruvi, HEMIS→DB sinxronlash, monitoring snapshotlari, `kpi_input_snapshots` builder |
| **B2** | Backend — auth / xavfsizlik / RBAC / HEMIS client | `src/server/{auth,security,hemis,settings}/**`, `src/server/rbac.ts`, `src/db/schema/auth.ts`, `src/middleware.ts`, `src/app/api/auth/**`, `tests/mocks/hemis/**` | OAuth (2 portal), tyutor login, sessiya, RBAC+scope, secret-box, rate-limit, audit, upload-guard, HEMIS client (barcha 3 API), feature flags |
| **B3** | Backend — KPI dvigateli / xizmatlar / API / fon ishlari | `src/server/{http,jobs,kpi,org,students,visits,monitoring,applications,surveys,notify,reports,anomalies,upload,ai}/**`, `src/app/api/v1/**`, `src/app/api/health`, `src/worker.ts`, `docs/API.md` | domen servislari, `/api/v1`, KPI dvigateli + golden testlar, dalil holat mashinasi, SLA, worker/scheduler, hisobotlar |
| **F1** | Frontend — dizayn tizimi komponentlari va qobiq | `src/components/{ui,shell}/**`, `src/app/(app)/layout.tsx`, `src/app/layout.tsx`, `src/app/globals.css`, `src/app/{login,pending,maintenance}/**`, `src/app/(app)/{notifications,help}/**` | UI kit, qobiq (sidebar/topbar/mavzu/til), login ekrani |
| **F2** | Frontend — dashboard / monitoring / tyutorlar / tashriflar | `src/app/(app)/{page.tsx,dashboard,monitoring,tutors,students,visits,applications,me}/**`, `src/components/{dashboard,monitoring,tutors,visits}/**` | 5 tabli dashboard, 9 tabli monitoring, tyutorlar, talaba kartasi, tashriflar, arizalar, tyutor kabineti |
| **F3** | Frontend — KPI / tasdiqlash / sozlamalar / hisobot | `src/app/(app)/{kpi,reports,settings}/**`, `src/app/s/**`, `src/components/{kpi,settings,reports,survey}/**` | mezon konstruktori, davrlar, dalil yuklash, review navbati, natijalar/reyting/rag'bat, "Tyutor KPI tahlili" paneli, sozlamalar, hisobotlar, so'rovnoma |
| **D1** | Dizayner — dizayn tizimi | `docs/DESIGN.md`, `src/styles/**` | tokenlar (yorug'/qorong'i), tipografiya, komponent spesifikatsiyalari, chart palitrasi |
| **D2** | Dizayner — UX | `docs/UX.md` (+ `docs/ux/*` maketlar) | ekran oqimlari, holatlar (bo'sh/yuklanmoqda/xato/ruxsat yo'q), KPI tahlil paneli, tasdiqlash UX |
| **Q** | QA lead | `docs/ARCHITECTURE.md`, `docs/TEAM.md`, `docs/board/{DECISIONS,ISSUES,QUESTIONS}.md`, `tests/e2e/**` | ziddiyatlarni hal qilish, DoD tekshiruvi, e2e |
| **O1** | DevOps / SRE | `Dockerfile`, `docker-compose*.yml`, `.dockerignore`, `deploy/**`, `.github/**`, `docs/DEPLOY.md` | prod konteynerlar, backup/restore, CI (D-53) |
| **N1** | Normativ ekspert / KPI auditori | `docs/kpi/**`, `tests/fixtures/kpi/**` (D-56) | normativ spetsifikatsiya (501/656 band → qoida), golden fiksturalar, huquqiy savollar (Q-18) |
| **S1** | AppSec — xavfsizlik arxitektori | `docs/security/**` | tahdid modeli, `SR-*` talablar, audit ro'yxati, kod ko'rigi → ISSUES `I-S*` (kodni o'zi tahrirlamaydi) |
| S2, E1, P1–P3, W1 | keyinroq ishga tushadi (TEAM.md) | ishga tushganda Q belgilaydi (D-68) | S2 — pentest/audit, E1 — e2e (`tests/e2e/**` Q bilan), P1–P3 — personalar, W1 — foydalanuvchi hujjatlari |
| A1–A3 | Arxitektorlar (yakunlangan) | `docs/architecture/*` (tarix, faqat o'qish) | — |

**Import qoidalari:** `app/**` → faqat `server/<domain>/index.ts` va `components/*` (`db/*` ni to'g'ridan-to'g'ri emas).
`server/<domain>` → boshqa domenga faqat `index.ts` orqali. `server/hemis` ni faqat `auth`, `sync`, `settings` (ulanish testi), `visits` (push job) chaqiradi.
`server/kpi/engine` → hech narsa import qilmaydi (zod va o'z tiplaridan tashqari) — ESLint `no-restricted-imports`.

---

## 4. Auth

### 4.1 Endpointlar (hammasi `/api/auth/*`, versiyasiz)

| Metod | Yo'l | Kirish | Vazifa |
|---|---|---|---|
| GET | `/api/auth/hemis/{employee\|student}/start?next=/yo'l` | ochiq | state + PKCE → shifrlangan `te_oauth` cookie (10 daq) → 302 HEMIS `/oauth/authorize` |
| GET | `/api/auth/hemis/{employee\|student}/callback?code&state` | ochiq (state cookie) | **redirect_uri**. state tekshiruvi → token almashish → userinfo → bog'lash → sessiya → 302 `next` |
| POST | `/api/auth/tutor/login` | ochiq, Origin + rate-limit | `{login,password}` → HEMIS `/ver1/tutor/auth/login` + `profile/index` → sessiya |
| POST | `/api/auth/logout` | sessiya, Origin | sessiya o'chadi, cookie tozalanadi, tyutor HEMIS tokeni best-effort logout |
| GET | `/api/auth/me` | sessiya | `{user, roles[], scopes[], permissions[], tutorId?}` (token yo'q) |
| POST | `/api/auth/login` | faqat `EMERGENCY_LOGIN_ENABLED=1` (aks holda 404) | lokal superadmin favqulodda kirish (scrypt, lockout, sessiya 2 soat, IP allowlist ixtiyoriy) |

### 4.2 OAuth oqimi
1. `start`: `portal` zod enum; `next` faqat ichki nisbiy yo'l (`safeNextPath`). `te_oauth = seal({state, verifier, portal, next, iat})`,
   httpOnly, Secure, SameSite=Lax, `Path=/api/auth/hemis`, Max-Age 600. 302 → `{portalUrl}/oauth/authorize?response_type=code&client_id&redirect_uri&state&code_challenge&code_challenge_method=S256`.
2. `callback`: cookie ochiladi va **darhol o'chiriladi**; `portal` yo'ldan va cookie'dan — ikkalasi teng bo'lishi shart; `timingSafeEqual(state)`;
   `?error=` → `/login?error=denied`.
3. `POST {portal}/oauth/access-token` — `application/x-www-form-urlencoded` (grant_type, client_id, client_secret, code, redirect_uri, code_verifier); timeout 8 s, retry yo'q.
4. `GET {portal}/oauth/api/user` (Bearer). Har ikki javobda: `res.ok` → content-type JSON → `json()` → `unwrap({data})` → zod. `passport_*` sxemada yo'q.
5. `type` portalga mos; `university_id === HEMIS_UNIVERSITY_ID` (aks holda `foreign`).
6. Bog'lash (§4.4) → `createSession` (eski sessiya revoke) → audit `auth.login` → 302 `next` (default `/dashboard`, tyutor `/me`).
   Callback javobi `Referrer-Policy: no-referrer`. HEMIS access token saqlanmaydi, URL/log/frontga chiqmaydi.
- **Talaba portali**: sessiya OCHILMAYDI; faqat 30 daqiqalik imzoli `te_survey` cookie (`HMAC(student hemis id)` + guruh) → `/s/...` ga qaytadi.

### 4.3 Tyutor login/parol (zaxira)
`POST /ver1/tutor/auth/login` → `{ok, data:{token, refresh_token}}` (ba'zan `result`) → `GET /ver1/tutor/profile/index`.
Token (~2 kun) `hemis_tutor_tokens` da **seal()** bilan (aad=`tutor_token:<userId>`); <6 soat qolsa refresh; refresh xato → token o'chiriladi,
ERP sessiyasi davom etadi. Parol hech qayerda saqlanmaydi/loglanmaydi. 429 yoki `CAPTCHA_REQUIRED` → `429 HEMIS_CAPTCHA`
+ UI: "HEMIS qo'shimcha tekshiruv so'ramoqda. **HEMIS (OAuth) orqali kiring**" tugmasi.

### 4.4 Identity linking (`items[0]` taqiqlangan)
Kalit: `user_identities(provider, external_id)` UNIQUE; provider ∈ `oauth_employee | oauth_student | tutor_api`.

| Holat | Harakat |
|---|---|
| identity bor, user `active` | kirish; profil maydonlari yangilanadi |
| identity bor, `blocked` | rad `/login?error=blocked` |
| identity yo'q, `employees.hemis_id` aniq mos (1 ta) | yangi `users(status=pending)` **rollarsiz** + identity → `/pending`; adminlarga bildirishnoma |
| admin oldindan foydalanuvchi yaratgan (employee tanlab) | birinchi kirishda identity bog'lanadi, status admin qo'ygan |
| `employees` da mos yozuv yo'q | rad `/login?error=not_participant` ("Admin bilan bog'laning") |
| tyutor login, profil `groups` bo'sh emas | `tutor` roli `source=hemis_tutor`, scope `self` (yagona avtomatik rol; guruhlar bo'shasa `valid_to` bilan yopiladi) |

OAuth `user.id` va Tutor API `tutor.id` bir xilmi — integratsiya testida (Q-03); farq qilsa ikkinchi identity admin tasdig'i bilan qo'shiladi.

### 4.5 Sessiya
karvon `session.ts` asosida: 32 bayt token faqat cookie'da, DB'da `sha256`. Cookie `te_session` (prod: `__Host-te_session`), httpOnly, Secure,
SameSite=Lax, Path=/. Harakatsizlik 8 soat, mutlaq 7 kun (`local` — 2 soat), touch 5 daq. Login'da rotatsiya; rol/status o'zgarsa
`revokeAllUserSessions`. Token hech qachon URL/localStorage/log/audit/javobda emas. Auth javoblari `Cache-Control: no-store`.

### 4.6 Xato kodlari (auth)
`/login?error=` enum: `state | denied | oauth | hemis_down | foreign | not_participant | blocked | rate`. JSON: `INVALID_CREDENTIALS 401`,
`HEMIS_CAPTCHA 429` (+`Retry-After`), `RATE_LIMIT 429`, `HEMIS_UNAVAILABLE 502`, `LOCKED 429`. HEMIS xom xabari ko'rsatilmaydi.

---

## 5. RBAC

### 5.1 Rollar (kodlar — inglizcha, UI nomi o'zbekcha)

| Kod | UI nomi | Scope | Kim beradi |
|---|---|---|---|
| `superadmin` | Superadmin | global | seed/CLI; UI'da faqat boshqa superadmin |
| `admin` | Administrator (Yoshlar bilan ishlash bo'limi / 1-prorektor) | global | superadmin |
| `leadership` | Rahbariyat | global, o'qish (+656 3-blok baholash) | admin |
| `commission` | Komissiya a'zosi | global yoki fakultet(lar) | admin (buyruq № va sana — `basis_doc`) |
| `commission_chair` | Komissiya raisi | global | admin (`basis_doc`) |
| `prevention_inspector` | Profilaktika inspektori | global yoki fakultet | admin |
| `dean` | Dekan / fakultet mas'uli | o'z fakulteti(lari) | admin |
| `tutor` | Tyutor | `self` (o'z guruhlari/talabalari) | HEMIS tutor API guruhlaridan avtomatik yoki admin |

Talaba — rol emas (login yo'q, faqat so'rovnoma). Bir foydalanuvchida bir nechta rol: ruxsatlar **union**, scope har rol uchun alohida.
OAuth orqali avtomatik rol **yo'q** (faqat `tutor` — §4.4).

### 5.2 Ruxsatlar matritsasi
Belgilar: **A** — hamma; **R** — o'qish (global); **S** — o'z scope'i ichida; **O** — faqat o'ziniki; **—** — yo'q.

| Ruxsat | superadmin | admin | leadership | commission | commission_chair | prevention_inspector | dean | tutor |
|---|---|---|---|---|---|---|---|---|
| `dashboard.read` | A | A | R | S | R | S | S | — (o'rniga `/me`) |
| `monitoring.read` | A | A | R | S | R | S | S | — |
| `tutors.read` | A | A | R | S | R | S | S | O |
| `tutors.manage` (me'yor, qatnashuv, qo'lda biriktirish) | A | A | — | — | — | — | — | — |
| `students.read` | A | A | R | S | R | S | S | O |
| `students.read_sensitive` (telefon, ota-ona tel., manzil, ijtimoiy toifa) — audit qilinadi | A | A | — | — | — | S | S | O |
| `students.profile_ext.edit` (Excel belgilari) | A | A | — | — | — | — | — | O |
| `visits.read` | A | A | R | S | R | S | S | O |
| `visits.create` | — | — | — | — | — | — | — | O |
| `applications.read` | A | A | R | — | R | — | S | O |
| `kpi.read` (modellar, natijalar) | A | A | R | S | R | S | S | O |
| `kpi.evidence.manage_own` | — | — | — | — | — | — | — | O (davr `open`, holat `draft/returned`) |
| `kpi.evidence.review` (o'z bloki) | — | — | S (656 3-blok) | S (A-blok qolgani) | A | S (656 4-blok, 501 IV) | S (faqat precheck, flag bilan) | — |
| `kpi.evidence.reopen` | A | — | — | — | A | — | — | — |
| `kpi.flags.propose` (soxta ma'lumot, og'ir huquqbuzarlik, g'olib) | — | A | A | S | A | S | S | — |
| `kpi.flags.confirm` | — | — | — | — | A | — | — | — |
| `kpi.models.manage`, `kpi.periods.manage` | A | A | — | — | — | — | — | — |
| `kpi.periods.close` | A | — | — | — | A | — | — | — |
| `kpi.periods.reopen` (yopilgan) | A | — | — | — | — | — | — | — |
| `kpi.results.recalculate` | A | A | — | — | — | — | — | — |
| `kpi.rating.read` | A | A | R | R | R | R | S | O (+hamma, `rating.visible_to_tutors` yoqilsa) |
| `kpi.incentives.read` / `.manage` | A / A | A / A | R / — | — | R / A | — | S / — | O / — |
| `kpi.contest.manage` | A | A | — | — | A | — | — | — |
| `kpi.contest.read` | A | A | R | — | R | — | S | O (`contest.enabled`) |
| `kpi.contest.apply` (ariza topshirish) | — | — | — | — | — | — | — | O (`contest.enabled`) |
| `surveys.manage` | A | A | — | — | — | — | S | — |
| `reports.export` | A | A | A | S | A | S | S | O |
| `users.read` | A | A | — | — | — | — | S | — |
| `users.manage`, `roles.assign` | A | A (superadmin'ga tegmaydi; `admin`/`commission_chair` bera olmaydi, o'ziga ham — D-61) | — | — | — | — | — | — |
| `integrations.read` | A | A | — | — | — | — | — | — |
| `integrations.manage` (kalitlar) | A | — | — | — | — | — | — | — |
| `sync.run` | A | A | — | — | — | — | — | — |
| `settings.manage` (flaglar, kalendar, risk qoidalari) | A | A | — | — | — | — | — | — |
| `maintenance.manage` | A | — | — | — | — | — | — | — |
| `audit.read` | A | A | — | — | — | — | — | — |
| `security.manage` | A | — | — | — | — | — | — | — |

Qoidalar: o'z dalilini baholash taqiqlangan (`reviewer.user_id ≠ tutor.user_id`). Scope'dan tashqari obyekt → **404**.
"Eng yaxshi tyutor" hakamlari va Tashkiliy ishchi guruh a'zolari — **alohida rol emas**: `contest_members(contest_id, user_id, kind: organizer|jury, nomination_code NULL)`
jadvali (Sprint 4); baholash huquqi = `kpi.contest.read` + a'zolik (servisda tekshiriladi), o'z nomzodligini baholash taqiqlangan (D-45).
Implementatsiya: karvon `rbac.ts` uslubi — statik `ROLE_PERMISSIONS`, `Permission` union tipi, DB importsiz;
`requirePermission(ctx, p)` + `scopeWhere(ctx, permission, { facultyId?, tutorId? })` (global → shartsiz; faculty → `faculty_id IN (…)`; self → `tutor_id = ctx.tutorId`; ruxsat yo'q → `false`), bilvosita scope — `resolveScope(ctx, p)` + subquery (D-55).

---

## 6. Ma'lumot modeli (Drizzle, PostgreSQL) — to'liq jadval ro'yxati

**Konventsiyalar:** PK `id uuid default gen_random_uuid()`; HEMIS obyektlarida `hemis_id integer UNIQUE NOT NULL`; `created_at/updated_at timestamptz`;
tahrirlanadiganlarda `deleted_at`, `version int` (optimistik qulf, 409). Enum o'rniga `text + CHECK`. Ko'p tilli nom `jsonb {uz, ru?, en?}`.
Ball `numeric(6,2)` (dvigatel ichida centi-butun), foiz/koef `numeric(6,4)`. HEMIS keshida: `hemis_updated_at`, `synced_at`, `hemis_active`.
Fakultet FK hamma joyda `faculty_id → departments.id`. Egasi: `auth.ts` — B2, qolgani — B1.

| # | Jadval | Fayl | Asosiy ustunlar / cheklovlar |
|---|---|---|---|
| 1 | `departments` | org.ts | hemis_id, parent_id, kind (`university,faculty,chair,section,other`), structure_type_code, name jsonb, code, active |
| 2 | `groups` | org.ts | hemis_id, faculty_id, specialty_code/name, name, level_code, education_form/type/lang_code, curriculum_hemis_id |
| 3 | `classifiers` | org.ts | PK(classifier, code), name jsonb |
| 4 | `employees` | people.ts | hemis_id, employee_id_number UNIQUE, pinfl_hash UNIQUE NULL (HMAC `PII_HASH_KEY`), full_name, gender_code, department_id, staff_position_code/name, employee_status_code, hired_at, phone, email, image_url |
| 5 | `tutors` | people.ts | employee_id UNIQUE, user_id UNIQUE NULL, hemis_tutor_id UNIQUE NULL, faculty_id, norm_min 120, norm_max 150, kpi_participant bool, active |
| 6 | `users` | auth.ts | employee_id UNIQUE NULL, login UNIQUE, name, email, phone, picture_url, status (`pending,active,blocked`), local_password_hash NULL, must_change_password, failed_logins, locked_until, last_login_at/ip, sessions_version |
| 7 | `user_identities` | auth.ts | user_id, provider (`oauth_employee,oauth_student,tutor_api`), external_id; UNIQUE(provider, external_id) |
| 8 | `sessions` | auth.ts | id = sha256(token), user_id, auth_method (`oauth_employee,tutor,local`), created_at, expires_at, last_seen_at, ip, user_agent |
| 9 | `user_roles` | auth.ts | user_id, role (§5.1), scope_kind (`global,faculty,self`), faculty_id NULL, source (`admin,hemis_tutor,seed`), basis_doc, valid_from, valid_to, granted_by; UNIQUE aktiv (user_id, role, coalesce(faculty_id)) |
| 10 | `hemis_tutor_tokens` | auth.ts | user_id PK, token_sealed, refresh_sealed, expires_at, last_error |
| 11 | `integration_secrets` | auth.ts | key PK (`hemis.api_token`, `hemis.oauth.employee.secret`, `hemis.oauth.student.secret`, `telegram.bot`, `smtp`, `ai.api_key`), sealed, hint (oxirgi 4), meta jsonb (client_id, base_url), status (`unknown,ok,invalid,rate_limited`), last_checked_at, key_version, updated_by, updated_at |
| 12 | `audit_log` | auth.ts | at, actor_user_id, actor_label, actor_roles, action, entity, entity_id, faculty_id, before, after (redact), ip, user_agent, request_id — append-only |
| 13 | `security_incidents`, `ip_blocks`, `rate_limit_hits` | auth.ts | karvon'dan; `rate_limit_hits` — kiruvchi rate-limit hisoblagichi (login xatolari ham) |
| 13a | `hemis_rate_state`, `hemis_rate_leases` | auth.ts | **jarayonlararo** HEMIS chiquvchi limitator holati (`next_slot_at`, `paused_until`, ijaralar) — B2 egaligida (D-41) |
| 13b | `hemis_request_log` | auth.ts | har HEMIS chaqiruvi: bucket, endpoint (query'siz), status, ms, 429 belgisi, caller (`web,worker`); token/PII yo'q. Admin "so'rovlar/daq" manbai |
| 14 | `students` | students.ts | hemis_id, student_id_number, pinfl_hash, full_name, gender_code, birth_year, group_id, faculty_id, level/semester/education_form/type/payment_form_code, student_status_code, living_status_code, accommodation_code, social_category_code, province/district/current_district_code, current_address_enc, geo_lat/lng (2 xonagacha yaxlitlangan ≈1 km, aniq koordinata saqlanmaydi — D-63), phone_enc, parent_phone_enc, roommate_count, gpa |
| 15 | `student_profile_ext` | students.ts | student_id PK, shift, housing (`rent_contract,rent_no_contract,dorm,own_home,relative,acquaintance,orphanage`), orphan_status, disability_group/type, employment, gifted, sport_club, science_club, language_cert, updated_by |
| 16 | `tutor_groups` | students.ts | tutor_id, group_id, education_year, source (`hemis_tutor_api,hemis_pin,manual`), valid_from, valid_to; UNIQUE(tutor_id, group_id, education_year, valid_from) |
| 17 | `tutor_students` | students.ts | tutor_id, student_id, source (`hemis_tutor_pin,group,manual`), valid_from, valid_to; UNIQUE (student_id) WHERE valid_to IS NULL — biriktirish **tarixi** |
| 18 | `visits` | visits.ts | tutor_id, student_id, visited_at, kind (`home,dorm,rent,online,other`), geo_lat/lng/accuracy_m, note, result, source (`erp,hemis`), hemis_visit_id UNIQUE NULL, hemis_push_status (`pending,sent,failed,skipped`), editable |
| 19 | `social_applications` | visits.ts | hemis_id, student_id, tutor_id, direction_code, status, submitted_at, evaluated_at, score (arizalar monitoringi) |
| 20 | `sync_runs` | hemis.ts | resource, mode (`full,incremental`), trigger (`cron,manual,retry`), triggered_by, status (`queued,running,success,partial,failed,cancelled`), cursor_from/to, pages_done, items_seen/upserted/deactivated, errors_count, error, started_at, finished_at |
| 21 | `sync_cursors` | hemis.ts | resource PK, last_success_cursor, last_full_at |
| 22 | `sync_errors` | hemis.ts | run_id, page, hemis_id, code, message, payload_excerpt (PII'siz) — zod rad etilgan yozuvlar ham shu yerda |
| 23 | `sync_conflicts` | hemis.ts | resource, hemis_id, kind (0/>1 moslik), details, resolved_by, resolved_at |
| 24 | `metric_defs` | monitoring.ts | key PK, name jsonb, unit, tab, higher_is_better |
| 25 | `monitoring_snapshots` | monitoring.ts | snapshot_date, scope_type (`tutor,group,faculty,university`), scope_id NULL, metric, value, numerator, denominator, source, run_id; UNIQUE NULLS NOT DISTINCT (snapshot_date, scope_type, scope_id, metric) |
| 26 | `anomalies` | monitoring.ts | rule, severity (`low,medium,high`), entity, entity_id, details, status (`open,ack,resolved`), detected_at, resolved_by/at |
| 27 | `student_risk_scores` | monitoring.ts | student_id PK, score 0–100, level (`high,medium,stable`), critical bool, reasons jsonb, computed_at |
| 28 | `ai_summaries` | monitoring.ts | scope, input_hash, text, generated_at |
| 29 | `kpi_models` | kpi.ts | code UNIQUE (`otfiv501`,`vm656`,`internal_b`), part (`A,B`), name, legal_basis, is_active (A uchun UNIQUE partial — bittasi faol) |
| 30 | `kpi_model_versions` | kpi.ts | model_id, version_no, status (`draft,published,archived`), total_max 100, effective_from, approval_doc_number, approval_doc_date, policy jsonb (cap, missing, zero), model_hash, published_at/by; UNIQUE(model_id, version_no) |
| 31 | `kpi_blocks` | kpi.ts | version_id, code, name, max_score, evaluator_role NULL, sort_order; UNIQUE(version_id, code) |
| 32 | `kpi_criteria` | kpi.ts | block_id, code, name, description (mexanizm), validity, max_score, **kind** (§7.2), **config jsonb** (zod per kind), data_source (metric key), evaluator_role, evidence_required, fields_schema jsonb, frequency (`quarter,year`), weight (faqat B), visible_to_tutor, explain jsonb, sort_order |
| 33 | `kpi_scales` | kpi.ts | version_id, code, name, min_score (≥ semantika), bonus_cap_pct NULL, color, sort_order |
| 34 | `kpi_thresholds` | kpi.ts | version_id, code (`no_serious_offense`,`min_visit_coverage`), metric/flag, op, value, effect (`force_lowest_category`) |
| 35 | `kpi_modifier_defs` | kpi.ts | version_id, code, kind (`mul,add,cap`), value, condition jsonb, order_no, requires_evidence |
| 36 | `kpi_approval_stages` | kpi.ts | version_id, block_id NULL, stage_no, role, deadline_work_days 3 |
| 37 | `kpi_weight_sets` | kpi.ts | name, w_a, w_b (CHECK w_a+w_b=1), doc_number NOT NULL, doc_date NOT NULL, doc_file_id, approved_by |
| 38 | `kpi_periods` | kpi.ts | name, kind (`quarter,year`), parent_id, starts_on, ends_on (CHECK ≤), submit_deadline, a_version_id, b_version_id NULL, weight_set_id, status (`draft,open,review,closed,archived`); ustma-ust taqiq: EXCLUDE gist (btree_gist) **yoki** PGlite'da servisda `FOR UPDATE` tekshiruv + test |
| 39 | `kpi_participants` | kpi.ts | PK(period_id, tutor_id), student_count, load_coef, included, reason — davr `open` bo'lganda qotiriladi |
| 40 | `files` | kpi-evidence.ts | storage_key UNIQUE, original_name, mime, size_bytes, sha256 (indeks), scan_status (`pending,clean,infected,skipped`), uploaded_by, deleted_at |
| 41 | `kpi_submissions` | kpi-evidence.ts | period_id, tutor_id, criterion_id, type (`evidence,dispute`), status (`draft,submitted,in_review,returned,approved,rejected`), claimed_value, quantity, fields jsonb, note, current_stage, reviewer_id, taken_at, submitted_at, due_at, attempt, version; UNIQUE(period_id, tutor_id, criterion_id, type) |
| 42 | `kpi_evidence_items` | kpi-evidence.ts | submission_id, kind (`file,url,number,text`), file_id, url (http/s), number_value, text_value, event_date |
| 43 | `kpi_reviews` | kpi-evidence.ts | submission_id, stage_no, actor_id, actor_role, decision (`approve,reject,return,precheck_note`), score, approved_quantity, comment (rad/qaytarishda majburiy), decided_at — o'zgarmas |
| 44 | `kpi_submission_events` | kpi-evidence.ts | submission_id, actor_id, from_status, to_status, comment, at |
| 45 | `kpi_flags` | kpi-evidence.ts | period_id, tutor_id, flag (`false_data,serious_offense,student_winner`), value, evidence_submission_id, status (`proposed,confirmed,revoked`), proposed_by, confirmed_by, note |
| 46 | `kpi_input_snapshots` | rating.ts | period_id, tutor_id, input jsonb (KpiInput), input_hash, built_at; UNIQUE(period_id, tutor_id, input_hash) |
| 47 | `kpi_results` | rating.ts | PK(period_id, tutor_id), score_a, raw_a, overflow, score_b, total, category_code, category_forced, bonus_cap_pct, thresholds_failed jsonb, block_scores jsonb, result jsonb (to'liq KpiResult), input_hash, model_hash, engine_version, status (`provisional,final`), finalized_at/by |
| 48 | `kpi_scores` | rating.ts | period_id, tutor_id, criterion_id, raw_value, numerator, denominator, score, status (`ok,missing,pending`), explain, source (`auto,approved,override`); UNIQUE(period, tutor, criterion) — `kpi_results.result` dan denormalizatsiya (so'rov tezligi) |
| 49 | `kpi_result_diffs` | rating.ts | period_id, tutor_id, old/new engine_version, old/new total |
| 50 | `rating_snapshots` / `rating_snapshot_rows` | rating.ts | kind (`provisional,final`); rows: rank, total, score_a, score_b, category_code, block_scores. Saralash: `total DESC, score_a DESC, raw_a DESC, full_name` |
| 51 | `incentive_groups` | rating.ts | period_id, name, basis (`rank,score`), from, to, doc_number, doc_date |
| 52 | `incentives` | rating.ts | period_id, tutor_id, group_id NULL, category_code, bonus_cap_pct, percent (CHECK ≤ cap), order_no, status (`proposed,approved`), approved_by, version |
| 53 | `contests`, `contest_members`, `contest_candidates`, `contest_scores` | rating.ts | (Sprint 4) year, stages jsonb, status (`draft,nomination,judging,finished`); `contest_members` — tashkiliy guruh/hakamlar (D-45) |
| 54 | `surveys` | surveys.ts | title, period_id, status (`draft,open,closed`), opens_at, closes_at, min_responses 5, min_share 0.30 |
| 55 | `survey_questions` | surveys.ts | survey_id, code, text, kind (`likert5,single,multi,text`), options, weight, sort_order |
| 56 | `survey_links` | surveys.ts | survey_id, group_id, tutor_id, token_hash UNIQUE, expires_at, max_uses, used_count |
| 57 | `survey_ballots` | surveys.ts | survey_id, voter_key_hash (HMAC), voted_on (faqat sana); UNIQUE(survey_id, voter_key_hash) — **"kim"** |
| 58 | `survey_responses` | surveys.ts | id uuid v4, survey_id, tutor_id, group_id, answers jsonb, bucket_date — **"nima"**; ballot_id YO'Q, created_at YO'Q, audit'ga yozilmaydi |
| 59 | `survey_results` | surveys.ts | survey_id, tutor_id, eligible, respondents, mean, computed_at |
| 60 | `feature_flags` | settings.ts | key PK, enabled, scope jsonb, description, updated_by/at |
| 61 | `app_settings` | settings.ts | key PK, value jsonb (masalan `sync.schedule`, `calendar`, `risk.rules`, `students.norm`, `maintenance`) |
| 62 | `notifications`, `notification_deliveries`, `announcements` | notify.ts | user_id, kind, title, body, link, read_at; deliveries: channel (`inapp,email,telegram`), status |
| 63 | `jobs` | jobs.ts | kind, payload, dedupe_key (UNIQUE **partial**: faqat `status IN ('queued','running')`, D-42), run_at, status (`queued,running,done,failed`), attempts, max_attempts 5, locked_by/at, last_error, started_at, finished_at, result jsonb |
| 64 | `report_files` | jobs.ts | job_id, type, format, file_id, requested_by, expires_at (30 kun) |

**PII:** `passport_pin`/`passport_number` hech qayerda saqlanmaydi (zod sxemalarida yo'q); faqat `pinfl_hash = HMAC-SHA256(PII_HASH_KEY, pinfl)` — moslashtirish uchun.
Telefon/manzil `*_enc` (secret-box), ko'rish `students.read_sensitive` + audit `student.contact.view`. Tug'ilgan sana — faqat yil. Rasm — HEMIS URL.
Ma'lumot sifati qoidasi (namunadan): tyutor talabalari > `norm_max` → anomaliya `tutor_overload` (bloklamaydi).

---

## 7. KPI dvigateli

### 7.1 Tamoyillar
`computeKpi(input: KpiInput, model: KpiModelVersionDef, policy: KpiPolicy): KpiResult` — `src/server/kpi/engine/` (B3). Sof: IO, `Date.now()`,
tasodif yo'q. Determinizm: `inputHash = sha256(canonicalJson(input))`, `modelHash`, `ENGINE_VERSION` natijaga yoziladi.
Arifmetika: **centi-butun** (1 ball = 100), har mezon `ROUND_HALF_UP` 2 xona; blok = yaxlitlangan mezonlar yig'indisi; A = bloklar yig'indisi.
Golden testlar — **normativ fiksturalar `tests/fixtures/kpi/golden-501.json`, `golden-656.json`** (N1, format `tyutor-erp/kpi-golden@1`, `docs/kpi/NORMATIVE-SPEC.md` §10; §7.9 misollari ichida) — B3 testi ularni `toMatchObject` bilan o'qiydi, o'zgartirmaydi (D-56); `src/server/kpi/engine/__fixtures__/` — faqat UI namunalari. Property test: ball ∈ [0, max], monotonlik.
Metrikalar `buildMetrics(snapshot, periodRange)` — B1 (`src/server/sync/metrics.ts`), sof, alohida testlanadi.

### 7.2 Mezon turlari (`kpi_criteria.kind`)

| kind | config | Formula |
|---|---|---|
| `auto_metric` | `metric`, `transform: linear_to_threshold \| ranges`, `threshold` / `ranges[]` | `p = max · min(1, v / threshold)` yoki oraliq |
| `range` | `ranges:[{from,to,fromIncl,toIncl, points \| {linearFrom,linearTo}}]` (kesishmaydi, bo'shliqsiz) | tushgan oraliq bali |
| `manual_scale` | `max`, `step` (0.5/1), `levels?[]` | `p = reviewer score` |
| `boolean` | `evidenceRequired:true` | `p = approved ? max : 0` |
| `quantity_capped` | `perUnit`, `cap ≤ max`, `unit` | `p = min(cap, n · perUnit)` |
| `survey` | `scale 1..5`, `minRespondents`, `minShare` (0.30) | `p = max · (mean−1)/(scaleMax−1)`; kam bo'lsa `missing` |
| `competitive` | — | `p = max · (1 − (rank−1)/(N−1))` — `computeKpiBatch`; **faqat B-blokda** |

Yo'q ma'lumot (`policy.missing`): `zero` (standart, izohda "ma'lumot yo'q"), `pending` (natija provisional, toifa yo'q), `renormalize` (faqat B).

### 7.3 A-blok
```
p_i     = round2(f_kind(input_i, config_i)) ∈ [0, max_i]
block_b = min(Σ p_i, blockMax_b)
rawA    = Σ block_b                            (model jami 100)
```
Nashr validatsiyasi: Σ blockMax = 100; Σ criterionMax(blok) = blockMax; kodlar unikal; oraliqlar to'liq va kesishmaydi.

### 7.4 Modifikatorlar (versiyada tartiblangan; har biri `before/after` bilan yoziladi; **A ga** qo'llanadi)

| Kod | Model | kind | Shart | Qiymat |
|---|---|---|---|---|
| `load_coef` | 656 | mul | `studentCount < norm_min (120)` | ×0.95 |
| `over_norm` | 501 | mul | `studentCount > norm_max (150)` | ×1.10 |
| `student_winner` | 501 | add | tasdiqlangan `kpi_flags.student_winner` ≥ 1 | +15 (standart bir marta; Q-05) |
| `cap` | ikkalasi | cap | doim | `policy.cap` (§7.5) |
| `false_data` | 501 | mul | tasdiqlangan `kpi_flags.false_data` | ×0.90 ("umumiy baldan −10%") |

Tartib: **501:** `over_norm → student_winner → cap → false_data`. **656:** `load_coef → cap`. Pastki chegara `A = max(A, 0)`.
Natijada modeldagi **barcha** modifikatorlar tartib bo'yicha yoziladi: qo'llanmagani `applied=false, before=after`; `cap` — `applied=true` faqat kesganda (D-56).
`over_norm` (501 §12 "Ishchi komissiya qaroriga asosan"): dvigatel avtomatik qo'llaydi, komissiya davrni yopishda bayonnoma bilan tasdiqlaydi (D-58, Q-18/L-02).

### 7.5 Cap siyosati
`policy.cap.mode`: `clamp` (standart, limit 100; kesilgan qism `overflow` — UI "+10.70 chegaradan ortiq"), `allow_over`, `clamp_custom` (limit N).
O'zgartirish = yangi model versiyasi (ochiq savol Q-04).

### 7.6 Chegaraviy talablar (656)
`no_serious_offense` (tasdiqlangan `serious_offense` flag yo'q) va `min_visit_coverage` (`visits.coverage_pct > 10`). Buzilsa toifa
**majburan** eng past ("qoniqarsiz", `forced:true`), ball o'zgarmaydi va ko'rsatiladi; izoh: "Chegaraviy talab buzildi: tashrif qamrovi 8% (≤10%)".
Metrika `null` bo'lsa talab **buzilgan** (`passed=false, actual=null`). **Ustunlik (D-56):** `A = 0` va `policy.zero = not_evaluated` bo'lsa toifa
`not_evaluated`, `forced=false` — chegaraviy talabdan ustun (ma'lumoti yo'q tyutor "qoniqarsiz (majburiy)" deb ko'rsatilmaydi; golden `656-18`).

### 7.7 Toifa va ustama (faqat A bo'yicha; pastki chegara `≥` semantikasi)

| Model | Toifa (code) | Shart | Ustama chegarasi |
|---|---|---|---|
| 501 | a'lo (`excellent`) | A ≥ 86 | ≤100% |
| 501 | yaxshi (`good`) | 71 ≤ A < 86 | ≤50% |
| 501 | qoniqarli (`satisfactory`) | 56 ≤ A < 71 | ≤25% |
| 501 | qoniqarsiz (`unsatisfactory`) | 0 < A < 56 | 0, intizomiy taklif |
| 656 | yuqori (`high`) | A ≥ 85 | ichki qaror |
| 656 | samarali (`effective`) | 70 ≤ A < 85 | |
| 656 | qoniqarli (`satisfactory`) | 50 ≤ A < 70 | |
| 656 | qoniqarsiz (`unsatisfactory`) | A < 50 | |

`A = 0` yoki birorta ham dalil/ma'lumot yo'q: `policy.zero` = `not_evaluated` (standart, "baholanmagan") | `unsatisfactory` (Q-06).
Dvigatel faqat `bonusCapPercent` beradi; aniq ustama foizi — `incentives` da inson qarori (≤ cap).

### 7.8 B-blok va umumiy reyting
```
s_j   = p_j / max_j
B     = round2(100 · Σ(w_j · s_j) / Σ w_j)
total = round2(A · wA + B · wB),  wA + wB = 1  (kpi_weight_sets, hujjat № va sana majburiy)
```
B-mezon xom qiymati `input.bBlock[<mezon kodi>]` (yo'q bo'lsa `metrics[config.metric]`) — D-56.
B toifa/ustamaga ta'sir qilmaydi. B-model yo'q yoki weight set `wA=1` → `total = A`. O'zgarish faqat **keyingi davrdan** (joriy `open` davrga
weight set/versiya qo'yish taqiqlangan). Reyting: `total DESC, A DESC, rawA DESC, full_name ASC`.

### 7.9 "Hisob:" izohi va golden misollar
Shablon `kpi_criteria.explain` ({uz, ru}), o'rinbosarlar `{value},{num},{den},{pct},{points},{max},{threshold},{range}`; ball 2 xona (`12`, `5.83`).
Misol: `Hisob: Qamrov 84% — 111/132 talabaga tashrif; 80%+ maksimal ball → 12/12`.

Golden testlar (A3 §3.11 dan, qiymatlar tasdiqlangan):
1. **656**, 132 talaba: rawA **79.72** → "samarali". 110 talaba: ×0.95 → **75.73**. Og'ir huquqbuzarlik: 79.72, "qoniqarsiz" (forced).
2. **501**, 160 talaba, 1 g'olib: 87 → ×1.10 = 95.70 → +15 = 110.70 → cap **100.00** (overflow 10.70) → a'lo. Soxta ma'lumot: 90.00. rawA 60 + soxta: 54.00 → qoniqarsiz.
3. **Umumiy:** A 79.72, B 68.00, wA 0.7/wB 0.3 → total **76.20**.

### 7.10 Seed modellari (B1, `src/db/seed/kpi-501.ts`, `kpi-656.ts`)
- `otfiv501` (part A): I 10 (a5,b5) · II 20 (a5,b4,c5,d6) · III 16 (a5,b6,c5) · IV 15 (a5,b5,c5; evaluator `commission` — 501-ilova2 §7 "ballarni Ishchi komissiya belgilaydi"; inspektor faqat xulosa/izoh, D-57) · V 20 (a4,b4,c12; V.c `auto_metric visits.coverage_pct` + dalil) · VI 14 (a5,b5,c4) · VII 5 (`survey`). Qolganlar `boolean`/`quantity_capped`/`manual_scale` — PDF matnidan (B1, noaniqlari Q-08).
- `vm656` (part A): 1) 25: 1.1 qamrov 12 (`auto_metric`, threshold 80%), 1.2 ma'naviyat 7 (auto), 1.3 so'rov 6 (`survey`) · 2) 25: 2.1 davomat 9, 2.2 o'zlashtirish 9 (`range`, chegaralar Q-07), 2.3 ijtimoiy faollik 7 (auto) · 3) 20 `leadership`: 3.1 8 manual, 3.2 7 manual/dalil, 3.3 5 boolean (yillik) · 4) 15 `prevention_inspector`: 4.1 9 manual, 4.2 6 quantity_capped · 5) 15: 5.1 malaka 8 (auto, soat), 5.2 tizim 7 (auto).
- `internal_b` (part B): draft shablon (TTJ/ijara talabalariga tashrif, ota-ona aloqasi, to'garak qamrovi). Default weight set `wA=1, wB=0`.
- `vm656` faol (default) — admin almashtiradi (Q-09).

---

## 8. Dalil va tasdiqlash

### 8.1 Holat mashinasi (`kpi_submissions.status`)
```
draft ─submit─▶ submitted ─take─▶ in_review ─approve─▶ approved
  ▲ ◀─withdraw──┘   ▲  └─release─┘     │ ├─reject (izoh)─▶ rejected
  └──── returned ◀──┼──── return (izoh) ┘
        └─resubmit──┘ (attempt+1, yangi SLA)
approved/rejected ─reopen (chair, sabab)─▶ in_review   (davr yopilmagan bo'lsa)
```
- Marshrut: `kpi_approval_stages` — standart **bitta bosqich**: mezon blokining `evaluator_role`i (501 — `commission`, IV — `prevention_inspector`;
  656: 3 — `leadership`, 4 — `prevention_inspector`, qolganlari `commission`). `kpi.dean_precheck` flag yoqilsa 0-bosqich `dean` (faqat izoh/qaytarish).
- `manual_scale` approve'da `score` majburiy; `quantity_capped` — `approved_quantity`. Approve/flag → `kpi:recalc-on-event`.
- `auto_metric` mezonga dalil kerak emas; tyutor `type=dispute` yuborishi mumkin → approve'da `override` (natijada "qo'lda tuzatilgan").
- Har o'tish `kpi_submission_events` + audit; `version` bilan optimistik qulf (409).

### 8.2 SLA — 3 ish kuni
`due_at = addWorkingDays(submitted_at, 3)`, `Asia/Tashkent`, kun oxiri 18:00, ish kalendari `app_settings.calendar` (standart 6 kunlik hafta, Q-10).
Eslatma: 2-ish kuni oxirida reviewer'ga; o'tganda reviewer + rais + admin. **Avtomatik tasdiqlash yo'q.**

### 8.3 Davr (`kpi_periods.status`)
`draft` (admin sozlaydi) → `open` (participants qotiriladi; dalil topshiriladi) → `review` (`submit_deadline` o'tdi; faqat returned tuzatish + review)
→ `closed` (chair; barcha ko'rib chiqilgan yoki chair "yakunlanmaganlar 0" ni tasdiqlagan; natijalar `final`, bayonnoma PDF) → `archived`.
Yopilgan davrni faqat superadmin qayta ochadi (sabab, audit, natija diff saqlanadi). Yillik davr `final` — Ilmiy kengash qarori raqami bilan.

---

## 9. API kontrakti `/api/v1`

### 9.1 Konventsiyalar (karvon `docs/API.md`)
- Sessiya cookie; `/api/v1/public/*` — faqat so'rovnoma tokeni.
- Muvaffaqiyat `{ "data": T }`; ro'yxat `{ "data": T[], "meta": { page, size, total, asOf? } }`; yaratish 201; async 202 `{data:{jobId}}`.
- Xato `{ "error": { code, message (o'zbekcha), fields?, requestId } }`; har javobda `X-Request-Id`; `Cache-Control: no-store, private`.
- Ro'yxat: `?page=1&size=50&sort=-total,fullName&q=&filter[facultyId]=a,b`; `size ≤ 200`; sort/filter whitelist; `?format=csv` (flag `export.excel`).
- Body `application/json` ≤ 64 KB (aks holda 415/413); fayl `multipart/form-data` ≤ `UPLOAD_MAX_BYTES` (10 MB), dalilga ≤ 10 fayl.
- Sana `YYYY-MM-DD`, vaqt ISO `+05:00`; ballar `number` 2 xona; ID uuid, HEMIS id — `hemisId`.
- Mutatsiyalar: `Origin === APP_ORIGIN` (aks holda 403); tahrirda `version` majburiy (409).

| code | HTTP | | code | HTTP |
|---|---|---|---|---|
| VALIDATION | 400 | | CONFLICT | 409 |
| INVALID_TRANSITION | 400 (`allowed[]`) | | PAYLOAD_TOO_LARGE | 413 |
| UNAUTHORIZED | 401 | | UNSUPPORTED_MEDIA_TYPE | 415 |
| INVALID_CREDENTIALS | 401 | | RATE_LIMIT | 429 |
| FORBIDDEN | 403 (`reason: feature_disabled\|period_closed`) | | HEMIS_CAPTCHA | 429 |
| NOT_FOUND | 404 (scope tashqarisi ham) | | HEMIS_UNAVAILABLE | 502 |
| MAINTENANCE | 503 | | INTERNAL | 500 |

### 9.2 Endpointlar (B3; to'liq javob shakllari — `docs/API.md`, A3 §5 asosida)

| Guruh | Endpointlar |
|---|---|
| Tizim | `GET /api/health`, `GET /api/v1/feature-flags` (joriy foydalanuvchi uchun `{key:boolean}`) |
| Dashboard | `GET /dashboard/overview`, `/dashboard/risk`, `/dashboard/social`, `/dashboard/rating`, `/dashboard/tutor-kpi?periodId` (`-total`) — yo'l segmenti UI tab id'si bilan bir xil (D-44) |
| Tyutor/talaba | `GET /tutors`, `/tutors/:id`, `/tutors/:id/students`, `/tutors/:id/groups`, `/tutors/:id/monitoring?days=30`, `/tutors/:id/tasks` (Sprint 3, tyutor JWT sync), `PATCH /tutors/:id` (me'yor, qatnashuv — `tutors.manage`), `POST /tutors/:id/groups` (qo'lda biriktirish); `GET /students` (filtr: faculty, group, tutor, living, risk, notVisited, q), `/students/:id`, `GET /students/:id/contact` (`read_sensitive`, audit `student.contact.view`), `PUT /students/:id/profile-ext`, `POST /students/profile-ext/bulk`. Tyutor kabineti `/me` alohida endpoint ishlatmaydi: `GET /api/auth/me` → `tutorId` → `/tutors/:tutorId*` (scope `self`) |
| Monitoring | `GET /monitoring/:tab` (`students,logins,tasks,academic,attendance,status,social,contract,visits`), `GET /monitoring/ai-summary`, `POST /monitoring/ai-summary/refresh` (202) |
| Tashrif/ariza | `GET /visits?view=by-tutor\|all`, `GET /visits/by-tutor/:tutorId/not-visited`, `POST /visits` (tutor), `PATCH /visits/:id` (24 soat ichida, `editable`), `GET /applications?view=by-tutor\|all` |
| KPI modellar | `GET /kpi/models`, `POST /kpi/models/:id/activate`, `GET/POST /kpi/models/:id/versions`, `GET/PATCH /kpi/models/:id/versions/:v`, `POST/PATCH/DELETE …/blocks[/:id]`, `…/criteria[/:id]`, `POST …/validate`, `…/simulate`, `…/publish` |
| Og'irliklar | `GET/POST /kpi/weight-sets` (hujjat № va sana majburiy) |
| Davrlar | `GET/POST /kpi/periods`, `GET/PATCH /kpi/periods/:id`, `GET /kpi/periods/:id/participants`, `GET /kpi/periods/:id/checklist` (ochish/yopish tekshiruvi), `POST /kpi/periods/:id/transition`, `POST /kpi/periods/:id/reopen` |
| Dalillar | `GET/POST /kpi/submissions`, `GET/PATCH /kpi/submissions/:id`, `POST/DELETE /kpi/submissions/:id/files[/:fileId]`, `POST /kpi/submissions/:id/transition`, `GET /kpi/review-queue` |
| Flaglar | `GET /kpi/flags?periodId&status`, `POST /kpi/flags`, `POST /kpi/flags/:id/confirm`, `POST /kpi/flags/:id/revoke` |
| Natijalar | `GET /kpi/results?periodId[&tutorId][&view=matrix]`, `GET /kpi/results/:tutorId?periodId` (to'liq KpiResult — tahlil paneli), `POST /kpi/results/recalculate` (202), `GET /kpi/rating?periodId&scope=A\|B\|total` |
| Rag'bat/tanlov | `GET /kpi/incentives`, `PUT /kpi/incentives/:tutorId`, `POST /kpi/incentives/fill-by-category`, `POST /kpi/incentives/approve` (bulk), `POST /kpi/incentives/groups`, `/kpi/contests/**` (Sprint 4; UI yo'li `/kpi/contest`) |
| So'rovnoma (admin) | `GET/POST /surveys`, `GET/PATCH /surveys/:id`, `GET/POST /surveys/:id/links`, `GET /surveys/:id/results` (min_responses'dan kam — yashirin) |
| Fayl | `GET /files/:id` (scope tekshiruvi, `attachment`, `nosniff`) |
| Hisobot | `POST /reports` (202), `GET /reports`, `/reports/:id`, `/reports/:id/download` |
| Sozlamalar | `GET/PUT /settings/feature-flags[/:key]`, `GET /settings/integrations`, `PUT /settings/integrations/:key` (`hemis_api`,`hemis_oauth_employee`,`hemis_oauth_student`,`telegram`,`smtp`,`ai`) — **sir hech qachon qaytmaydi** (`{configured, hint, source: env\|db, updatedAt, lastCheck}`), `POST /settings/integrations/:key/test`, `GET/PUT /settings/{participants,calendar,risk-rules}`, `GET/PUT /settings/maintenance` (superadmin), `GET /settings/sync` + `POST /sync/run`, `GET /sync/runs[/:id]`, `GET /sync/conflicts`, `POST /sync/conflicts/:id/resolve`, `GET /settings/hemis-requests?minutes=60` (`hemis_request_log` agregati: so'rov/daq, oxirgi 429, circuit holati) |
| Foydalanuvchi/audit | `GET/POST/PATCH /users[/:id]`, `POST /users/:id/roles`, `DELETE /users/:id/roles/:roleId`, `POST /users/:id/identities/:identityId/approve`, `GET /audit-log` |
| Bildirishnoma/anomaliya | `GET /notifications`, `POST /notifications/read`, `GET /announcements` (faol bannerlar), `POST/PATCH /announcements[/:id]` (admin, Sprint 3), `GET /anomalies`, `POST /anomalies/:id/transition` |
| Qidiruv | `GET /search?q=` (⌘K: tyutor, talaba, guruh — scope bilan; Sprint 2) |
| Ishlar | `GET /jobs`, `/jobs/:id` |
| Public | `GET /api/v1/public/surveys/:token`, `POST /api/v1/public/surveys/:token/answers` |

Server Action ↔ Route Handler: biznes mantiq `src/server/<domain>/service.ts` da; formalar Server Action (asosiy) va REST (test/integratsiya) bir xil servisni chaqiradi.
Fayl yuklash/yuklab olish, OAuth, public so'rovnoma — faqat Route Handler.

---

## 10. HEMIS client va sinxronlash

### 10.1 Client (B2, `src/server/hemis/*`, har faylda `import "server-only"`)
`config.ts` (`getOAuthConfig(portal)`, `getDataConfig()` — bir-birini ko'rmaydi; **kalitlar** (client_id/secret, API token): DB `integration_secrets` > env; **base URL'lar faqat env** (`HEMIS_*_URL`), DB/panel orqali o'zgarmaydi, host allowlist env'dan — D-62), `http.ts`, `envelope.ts`,
`oauth.ts`, `data.ts` (Backend, `HEMIS_API_TOKEN`), `tutor.ts` (tyutor JWT), `schemas/*`, `errors.ts` (`HemisError(code, status, retryable)`).

| Parametr | Qiymat |
|---|---|
| Base | `HEMIS_API_BASE_URL` = `https://student.nspi.uz/rest`; OAuth: `HEMIS_EMPLOYEE_PORTAL_URL`, `HEMIS_STUDENT_PORTAL_URL`; faqat https (dev mock: `HEMIS_ALLOW_HTTP=1`) |
| Timeout | `HEMIS_TIMEOUT_MS` 15000 (OAuth token 8000) |
| Retry | faqat idempotent GET + tarmoq/5xx/408: exponential backoff **1→2→4→8→16 s**, max 5 urinish, jitter; POST retry YO'Q; 4xx (401/403/422) qayta urinilmaydi; xato login hech qachon qayta yuborilmaydi |
| 429 | **circuit breaker**: `paused_until = now + max(Retry-After, 60 s)` — **barcha jarayonlardagi** BARCHA HEMIS chaqiruvlari pauza (`hemis_rate_state`); integratsiya holati `rate_limited`, admin'ga bildirishnoma (Telegram flag bilan) |
| Chiquvchi limit | **yagona jarayonlararo limitator** (`hemisFetch` → `src/server/hemis/limiter.ts`, holat Postgres'da, D-41): `HEMIS_MAX_RPS` 2, `HEMIS_MAX_CONCURRENCY` 1 (HEMIS 10 rps/IP ning 20%i); Backend, OAuth va Tutor API bitta hisoblagichni bo'lishadi; Tutor API qo'shimcha — tyutor bo'yicha 1/s |
| Javob | `res.ok` yo'q → faqat `text()` ≤ 2 KB; content-type JSON emas → `BAD_RESPONSE`; ≤ 20 MB |
| Envelope | Tutor `{ok,status_code,data\|result,description}`; Backend `{success,data,error}` (ro'yxat `data.items` + `data.pagination`); 200 + `ok:false` ham xato; `CAPTCHA` matni → `CAPTCHA_REQUIRED` |
| Zod | kerakli maydonlar qat'iy, qolgani `strip`; `passport_*` sxemada yo'q; noto'g'ri element → `sync_errors`, sync davom etadi |
| Pagination | `limit ≤ 200` clamp, `page` 1..`pageCount` |
| Circuit breaker | 429 (yuqorida) + 1 daqiqada 10 ta 5xx/timeout → 60 s pauza; holat Integratsiyalar sahifasida |
| Log | `hemis_request_log` + strukturali log: metod, yo'l (query'siz; `passport_*`/`tutor_pin` hech qachon), status, ms, 429 belgisi; token/sarlavha yo'q |
| Kesh | `profile/index`, `oauth/api/user` — faqat login paytida; `reference/*`, department, specialty — 24 soat; integratsiya health — 15 daqiqada ko'pi bilan 1 marta |
| Testlar (majburiy, BRIEF 9) | parallel 50 chaqiruvda 1 s oynada ≤ MAX_RPS; 429 → global pauza; login lockout |

### 10.2 Sinxronlash (B1, `src/server/sync/*`; jadval `app_settings.sync.schedule`, Asia/Tashkent)

| Resurs | HEMIS | Rejim | Vaqt | Jadval |
|---|---|---|---|---|
| departments | `/v1/data/department-list` | full | 02:00 | departments |
| groups | `/v1/data/group-list` | full | 02:10 | groups |
| classifiers | `/v1/data/classifier-list` | full | yakshanba 03:00 | classifiers |
| employees | `/v1/data/employee-list?type=all` | full | 02:20 | employees, tutors |
| students | `/v1/data/student-list?updated_at_from=` | incremental (overlap 10 daq) + haftalik full | har 2 soat 07–21; full yakshanba 04:00 | students |
| tutor↔talaba | `student-list?tutor_pin=` (PINFL faqat xotirada) **yoki** tyutor `profile/groups` **yoki** qo'lda | full per tutor | 03:00 | tutor_groups, tutor_students |
| gpa | `student-gpa-list` | full | 04:30 | students.gpa, snapshots |
| attendance | `attendance-stat`, `daily-absence`, `student-absence-count-list` | sana oynasi | 22:00 | snapshots |
| debts | `student-debtor-count`, `student-debt-stats` | full | 03:20 | snapshots |
| certificates | `student-certificate-list` | incremental | 03:40 | student_profile_ext.language_cert |
| contracts | `contract-list` | full | 04:10 | snapshots |
| stats | `student-stats`, `student-count-by-shift` | full | 04:40 | snapshots |
| visits, tutor stats, tasks | `/ver1/tutor/student/visit-list`, `statistics/dashboard`, `task/*` (**tyutor JWT**) | per tutor (tokeni borlar), tyutor bo'yicha 1/s | 02:30–05:00 oynasida | visits (source=hemis), snapshots; tokeni yo'q → "ma'lumot eskirgan" |
| social activity | `/v1/tutor/social-activity/*` (tyutor JWT) | per tutor | 02:30–05:00 oynasida | social_applications |
| tekshiruv | `/v1/data/version-info` | — | har run boshida | integration_secrets.status |

**Vaqt qoidasi (BRIEF 3):** to'liq (full) sinxron faqat tunda **02:00–05:00** yoki admin qo'lda boshlaganda (UI ogohlantiradi); kunduzi faqat inkremental; bir vaqtda bitta sinxron (lock).
Algoritm: cursor `updated_at_from = last_success − 10 daq`, `limit=200`, sahifalar orasida limitator; sahifa = alohida tranzaksiya; `INSERT … ON CONFLICT (hemis_id) DO UPDATE … WHERE hemis_updated_at IS DISTINCT FROM`;
muvaffaqiyatda cursor suriladi; haftalik full'da ko'rilmaganlar `hemis_active=false` (full `partial` bo'lsa — yo'q).
Bitta resursga bitta run: `jobs.dedupe_key='sync:<resource>'` + `pg_advisory_xact_lock`. Tartib: departments → groups → employees/tutors →
students → tutor↔talaba → metrikalar/snapshot → anomaly/risk → KPI qayta hisob. 401/403 → `integration_secrets.status='invalid'`, run failed, admin'ga bildirishnoma.
Tashriflarning asosiy manbai — ERP (tyutor shu yerda kiritadi); `visits.push_to_hemis` yoqilsa `visit-create` navbat orqali.

---

## 11. Fon ishlari (B3: navbat/scheduler; handler egasi qavsda)

Worker `src/worker.ts`: har daqiqada `app_settings.sync.schedule` cron ifodalarini tekshirib `jobs` ga (dedupe bilan) qo'yadi; `SELECT … FOR UPDATE SKIP LOCKED`;
backoff, `max_attempts=5`. Next.js ichida `setInterval` yo'q. Tashqi cron endpointi yo'q. Maintenance'da worker pauza.

| Ish | Vaqt | Flag | Vazifa |
|---|---|---|---|
| `sync:<resource>` (B1) | §10.2 | `integration.hemis` | HEMIS → DB |
| `metrics:build` (B1) | sync'dan keyin | — | monitoring_snapshots, kpi_input_snapshots |
| `anomaly:check` (B3) | sync'dan keyin | `anomaly.check` | §11.1 |
| `risk:score` (B3) | sync'dan keyin | — | student_risk_scores |
| `kpi:nightly-recalc` (B3) | 04:00 | `jobs.nightly_recalc` | `open/review` davrlar, faqat hash o'zgarganlar; reyting snapshot (provisional) |
| `kpi:recalc-on-event` (B3) | hodisa | — | approve/flag → tyutor qayta hisob |
| `sla:tick` (B3) | har soat 08–18 | — | due_soon / overdue eslatmalar |
| `visits:push` (B3, B2 client) | navbat | `visits.push_to_hemis` | ERP tashrifini HEMIS'ga |
| `hemis:tutor-token-refresh` (B2) | har soat | — | <6 soat qolganlarni yangilash |
| `ai:summary` (B3) | kunlik + qo'lda (soatiga 1) | `ai.summary` | faqat agregat, taxalluslar; KPI'ga ta'sir yo'q |
| `report:render` (B3) | navbat | `export.excel`/`export.pdf` | PDF bayonnoma, Excel; 30 kun saqlanadi |
| `notify:dispatch` (B3) | navbat | `notify.email`/`notify.telegram` | |
| `cleanup` (B3) | 03:30 | — | eskirgan sessiyalar, snapshot siqish (90 kun kunlik → oylik), report_files |

### 11.1 Anomaliya va risk qoidalari
`tutor_overload` (>150, high), `tutor_underload` (<120, low), `sum_mismatch` (kontrakt bo'linmalari/jins/yashash yig'indisi, high),
`attendance_gap` (|kunlik−oylik| > 25 p.p., medium), `orphan_students` (medium), `visit_burst`/`visit_outside_period` (medium),
`stale_sync` (>48 soat, high), `demo_data` (KPI natijasi <20% tyutorda, low), `evidence_duplicate_file` (sha256, medium).
Anomaliya ballni o'zgartirmaydi — faqat warning; soxta ma'lumot faqat inson qarori (`kpi_flags`).
Risk 0–100: davomat<75 (25), GPA<2.4 (20), akademik qarz (15), kontrakt qarzi>50% (15), intizomiy chora (15), ijtimoiy toifa/yetim+ijara (10);
≥60 yuqori, 35–59 o'rta, <35 barqaror; "Kritik" = yuqori + ≥2 signal; `reasons[]` ko'rsatiladi. "AI" yorlig'i faqat matnli xulosa uchun.

---

## 12. Xavfsizlik (qisqa, B2)
- **CSRF:** SameSite=Lax; Server Actions `allowedOrigins = APP_ORIGIN`; `/api/**` mutatsiyalarida Origin (yo'q bo'lsa Referer) tekshiruvi; GET holat o'zgartirmaydi.
- **Kiruvchi rate-limit:** OAuth start/callback IP 30/5 daq; tutor login (BRIEF 5, HEMIS'dan qattiqroq) — **login bo'yicha 5 xato/15 daq, IP bo'yicha 8 xato/10 daq** → HEMIS'ga umuman yuborilmaydi, `RATE_LIMIT` + "HEMIS (OAuth) orqali kiring"; **global** (barcha mijozlar) HEMIS'ga yetgan xato loginlar ≤ 6 / 10 daq, `CAPTCHA_REQUIRED` → tyutor login ≥ 15 daq global pauza + admin ogohlantirish (D-60, SR-RL-04/05); emergency IP 5/15 daq + lockout; yuklash 60/soat; eksport 20/soat; umumiy 600/daq.
- **Secret-box:** AES-256-GCM `v1:iv:tag:data`, kalit `SECRET_BOX_KEY` (≥32), `aad` = maydon nomi; prod'da `plain:` taqiqlangan; rotatsiya `SECRET_BOX_KEY_PREVIOUS` + `npm run secrets:rewrap`.
- **Audit:** append-only; redact `pass|secret|token|hash|salt|otp|api_key|passport_|pinfl|pin$`; majburiy hodisalar: auth, rol, KPI model/davr/og'irlik, baholash, flag, integratsiya siri, sync, eksport, talaba kontaktini ko'rish.
- **Fayl:** allowlist PDF/JPEG/PNG/WebP/DOCX/XLSX (magic bytes); ZIP — **faqat** "Eng yaxshi tyutor" tanlovi (Sprint 4) uchun SR-UP-03 cheklovlari bilan, KPI dalillarida yo'q (D-65); `UPLOAD_DIR` (public'dan tashqari), uuid nom; EXIF tozalash; makros/PDF JS rad; ClamAV ixtiyoriy (`scan_status`); berish faqat `/api/v1/files/:id`.
- **Middleware (Edge, DB'siz):** skaner yo'llari → 404; `X-Request-Id`; maintenance (`MAINTENANCE_MODE` env yoki 30 s keshlangan `/api/internal/maintenance`); ochiq yo'llar: `/login`, `/pending`, `/maintenance`, `/api/auth/hemis/**`, `/api/auth/tutor/login`, `/api/auth/login` (flag bilan), `/s/*`, `/api/v1/public/*`, `/api/health`, statik; CSP (nonce, `frame-ancestors 'none'`, `form-action 'self' https://hemis.nspi.uz https://student.nspi.uz`), HSTS (prod), nosniff, `Permissions-Policy: geolocation=(self)`.
- **So'rovnoma anonimligi:** ballot ⟂ response (umumiy kalit/vaqt yo'q); < `min_responses` (5) bo'lsa natija ko'rsatilmaydi. Havola/QR'ni komissiya/admin tarqatadi — tyutor UI'da token ko'rinmaydi; `max_uses ≤ guruh hajmi`; vaqt bucket'i — hafta/davr (D-64, SR-SV-*).
- **Rol berish:** o'ziga rol berish taqiqlangan; `superadmin`, `admin`, `commission_chair` rollarini faqat superadmin beradi (D-61, SR-AZ-06).

---

## 13. Env nomlari (`.env.example` — faqat nomlar; sirlar repoga KIRMAYDI)

| Env | Majburiy | Izoh |
|---|---|---|
| `APP_ORIGIN` | ha | `http://127.0.0.1:3200` (dev); redirect_uri va Origin shundan |
| `PORT` | yo'q | 3200 |
| `DATABASE_URL` | prod | dev — PGlite |
| `PGLITE_DIR` | yo'q | dev ma'lumot papkasi |
| `SESSION_COOKIE_NAME` | yo'q | `te_session` |
| `COOKIE_SECURE` | yo'q | faqat `0` o'chiradi (dev http) |
| `SECRET_BOX_KEY` / `SECRET_BOX_KEY_PREVIOUS` | ha / yo'q | sirlar va tyutor tokenlarini shifrlash |
| `PII_HASH_KEY` | ha | PINFL HMAC |
| `SURVEY_HMAC_KEY` | ha | ballot voter_key_hash, `te_survey` imzosi |
| `HEMIS_UNIVERSITY_ID` | ha | boshqa OTM akkauntlarini rad etish |
| `HEMIS_EMPLOYEE_PORTAL_URL` | ha | `https://hemis.nspi.uz` |
| `HEMIS_STUDENT_PORTAL_URL` | ha | `https://student.nspi.uz` |
| `HEMIS_API_BASE_URL` | ha | `https://student.nspi.uz/rest` |
| `HEMIS_OAUTH_EMPLOYEE_CLIENT_ID` / `_SECRET` | ha* | *yoki Sozlamalar → Integratsiyalar (DB ustun) |
| `HEMIS_OAUTH_STUDENT_CLIENT_ID` / `_SECRET` | yo'q | talaba so'rovnomasi uchun |
| `HEMIS_API_TOKEN` | ha* | **ma'lumot yuklash kaliti** (Backend "API User") |
| `HEMIS_TIMEOUT_MS`, `HEMIS_MAX_RPS`, `HEMIS_MAX_CONCURRENCY` | yo'q | 15000 / 2 / 1 (`MAX_RPS` ≤ 8, D-55) |
| `HEMIS_ALLOW_HTTP` | yo'q | faqat dev mock (:3299) |
| `EMERGENCY_LOGIN_ENABLED`, `ADMIN_IP_ALLOWLIST` | yo'q | favqulodda kirish |
| `SUPERADMIN_LOGIN` | seed | parol seed'da tasodifiy, birinchi kirishda almashtiriladi (konsolga bir marta) |
| `TRUST_PROXY` | yo'q | nginx orqasida `1` (prod'da majburiy, SR-RL-06) |
| `TRUST_PROXY_HOPS` | yo'q | 1 — ishonchli proksilar soni, XFF o'ngdan (`ip.ts`; compose qo'yadi) |
| `ALLOW_PLAIN_SECRETS` | yo'q | faqat dev/test `1` — secret-box `plain:`; prod'da YO'Q (D-66, SR-CF-02) |
| `MAINTENANCE_MODE` | yo'q | `1` — majburiy |
| `UPLOAD_DIR`, `UPLOAD_MAX_BYTES` | ha / yo'q | 10 MB |
| `CLAMAV_HOST`, `CLAMAV_PORT` | yo'q | |
| `TZ` | yo'q | `Asia/Tashkent` |

Callback URI env'da yo'q (APP_ORIGIN'dan yasaladi). AI/Telegram/SMTP kalitlari faqat `integration_secrets` orqali.

---

## 14. Feature flaglar (seed, `feature_flags`)
`export.excel`, `export.pdf`, `integration.hemis`, `visits.push_to_hemis`, `kpi.dean_precheck`, `kpi.allow_return`, `kpi.tutor_upload`,
`kpi.tutor_edit`, `kpi.tutor_delete`, `rating.visible_to_tutors`, `ai.summary`, `anomaly.check`, `jobs.nightly_recalc`, `surveys.enabled`,
`surveys.student_oauth`, `notify.email`, `notify.telegram`, `contest.enabled`. Maintenance — flag emas, `app_settings.maintenance` (superadmin).

---

## 15. Definition of Done (har vazifa uchun)
1. `npm run typecheck`, `npm run lint` toza; `npm run test` (o'z moduli) yashil.
2. Faqat o'z papkangizdagi fayllar o'zgargan (§3.1); boshqaga kerak bo'lsa — `QUESTIONS.md` orqali.
3. Servis: zod kirish, `requirePermission` + `scopeWhere`, audit (kerak bo'lsa), xato `{error:{code}}` shaklida; scope tashqarisi 404 testi bor.
4. Sxema o'zgarishi: migratsiya + PGlite'da `npm run db:migrate` o'tgan; jadval/ustun nomi §6 ga mos (farq — DECISIONS yozuvi bilan).
5. KPI dvigateli: §7.9 golden testlar yashil, coverage ≥ 95% (`src/server/kpi/engine`).
6. UI: D1 tokenlari (qattiq rang yo'q), yorug'/qorong'i, o'zbek (lotin) matn, bo'sh/yuklanmoqda/xato/403 holatlari (D2), klaviatura bilan ishlaydi, 1280px va 390px da sinmaydi.
7. Xavfsizlik: hech qanday sir/token/PINFL log, javob, URL yoki repoga tushmagan; `.env*` ochilmagan; HEMIS so'rovlari faqat `src/server/hemis`.
8. `docs/board/<KOD>.md` yangilangan: nima qilindi, qanday tekshirildi, kimdan nima kutilmoqda.
9. Q tekshiruvi: e2e smoke (`tests/e2e`) o'tadi; ISSUES'da `blocker/high` ochiq yozuv yo'q.

---

## 16. Sprint rejasi (3 backend + 3 frontend parallel)

Belgilash: **→** bog'liqlik ("X tayyor bo'lgach"). Har sprint ~1 hafta; D1/D2 Sprint 0 da boshlaydi va 1 sprint oldinda yuradi.

### Sprint 0 — Poydevor (hamma parallel, bog'liqliksiz boshlanadi)
| Kod | Vazifa | Chiqish (boshqalarni ochadi) |
|---|---|---|
| B1 | Next.js skelet, `package.json` skriptlari (`dev` :3200, `worker`, `db:*`, `test`, `lint`, `typecheck`), `src/db/client.ts` (PGlite/PG), `_shared.ts`, sxema: org, people, students, visits, hemis, monitoring, settings, jobs | **DB client + core sxema** → B2, B3 |
| B2 | `schema/auth.ts`, secret-box, pii-hash, rbac.ts (§5 to'liq), sessiya, middleware skeleti, HEMIS mock server (:3299) | **rbac + requireUser** → B3, F1 |
| B3 | `server/http/*` (karvon), `errors.ts` kodlari (§9.1), `jobs` navbat + worker skeleti, KPI dvigatel tiplari (`KpiInput/KpiResult`) | **http handler + dvigatel tiplari** → F3 |
| D1 | `tokens.css` (yorug'/qorong'i), `DESIGN.md` (komponent ro'yxati, chart palitrasi) | → F1 |
| D2 | `UX.md`: navigatsiya xaritasi (§3 yo'llari), login, dashboard, KPI tahlil paneli, dalil oqimi | → F2, F3 |
| F1 | Tailwind 4 + tokenlar ulanishi, UI kit 1-qism (Button, Input, Select, Table, Card, Tabs, Badge, Chip, Drawer, Skeleton, Empty, Toast), qobiq (sidebar, topbar, mavzu, til) | → F2, F3 |
| F2 | Mock ma'lumot bilan dashboard "Umumiy" va tyutorlar jadvali prototipi (Storybook'siz, `/dev/*` sahifa) | — |
| F3 | Mock `KpiResult` bilan "Tyutor KPI tahlili" paneli prototipi | — |

### Sprint 1 — Auth + HEMIS + o'qish ekranlari
> Batafsil vazifalar, fayllar, bog'liqliklar, tugatish mezonlari va QA nuqtalari — `docs/board/SPRINT-1.md` (ustun; quyidagi jadval qisqa ko'rinish).

| Kod | Vazifa | Bog'liqlik |
|---|---|---|
| B2 | OAuth (2 portal) start/callback, tyutor login, logout, me, identity linking, emergency login; HEMIS client (`http, envelope, oauth, data, tutor`) + testlar (§A2 test rejasi) | → B1 sxema |
| B1 | Sync: departments, groups, classifiers, employees, students (incremental), tutor↔talaba; demo seed (3 fakultet, 10 tyutor, 300 sintetik talaba); `metric_defs` | → B2 `hemis/data.ts` (mock bilan parallel boshlanadi) |
| B3 | Servislar + `/api/v1`: tutors, students, visits (CRUD), dashboard/overview, monitoring/:tab (snapshotdan), users/roles | → B1 sxema, B2 rbac |
| F1 | Login/pending/maintenance ekranlari, bildirishnomalar, UI kit 2-qism (DataTable: sort/filter/pagination/CSV, Chart wrapperlar, KPI ring, ProgressBar) | → B2 auth API |
| F2 | `/dashboard/overview`, `/tutors`, `/tutors/[id]`, `/students/[id]`, `/visits`, `/me` | → B3 API (mock bilan boshlanadi), F1 DataTable |
| F3 | `/settings/users`, `/settings/integrations` (callback nusxalash, kalitlar faqat yoziladi), `/settings/features`, `/settings/sync` | → B2 settings, B3 users API |

### Sprint 2 — KPI yadrosi
| Kod | Vazifa | Bog'liqlik |
|---|---|---|
| B1 | KPI sxemasi (§6 #29–53), seed `vm656`, `otfiv501`, `internal_b`; attendance/gpa/contract/debts sync; `buildMetrics` + `kpi_input_snapshots` | — |
| B3 | Dvigatel (`computeKpi`, barcha kind, modifikatorlar, cap, thresholds, toifa, B, izoh) + golden testlar; models/versions/validate/simulate/publish; periods (+overlap); submissions holat mashinasi; review-queue; SLA; flags; `kpi:recalc*` | → B1 KPI sxemasi (dvigatel sxemasiz boshlanadi) |
| B2 | Upload-guard (magic bytes, EXIF, makros), rate-limitlar, audit hodisalari to'liq, tyutor token refresh job | — |
| F3 | `/kpi/models/**` (mezon konstruktori, simulate), `/kpi/periods`, `/kpi/my` (dalil yuklash), `/kpi/review`, `/kpi/results` + tahlil paneli | → B3 KPI API |
| F2 | `/monitoring/[tab]` (9 tab), `/dashboard/tutor-kpi` (F3 panelini qayta ishlatadi), `/dashboard/risk` | → B3 monitoring, F3 panel |
| F1 | Fayl yuklash komponenti, holat nishonlari (status → rang), SLA indikatori, forma generator (`fields_schema` → forma) | → F3 talabi |

### Sprint 3 — Reyting, so'rovnoma, hisobot
| Kod | Vazifa | Bog'liqlik |
|---|---|---|
| B3 | rating snapshots, incentives, surveys + public API, reports (PDF/Excel), anomaly/risk, AI summary (flag), notify dispatch | → Sprint 2 |
| B1 | surveys/rating sxemasi, tutor JWT sync (visits, stats, tasks, social activity), snapshot siqish | — |
| B2 | talaba OAuth → `te_survey`, so'rovnoma rate-limit, CSP/HSTS yakuni, maintenance | — |
| F3 | `/kpi/rating`, `/kpi/incentives`, `/kpi/surveys`, `/s/[token]`, `/reports`, `/settings/{participants,calendar,risk-rules,audit}` | → B3 |
| F2 | `/dashboard/{social,rating}`, `/applications`, monitoring AI xulosa kartasi | → B3 |
| F1 | a11y va responsive o'tish, qorong'i mavzu sayqali | — |

### Sprint 4 — Sayqal va qabul
"Eng yaxshi tyutor" tanlovi (B3/F3, PDF 3-ilova bo'yicha), Playwright e2e to'plami (Q), xavfsizlik ko'rigi (B2 + Q), yuklama testi (300 tyutor × 40 metrika), deploy hujjati.

**Kritik yo'l:** B1 DB client → B2 rbac/sessiya → B3 http + servislar → F2/F3 ekranlar. KPI uchun: B3 dvigatel (sxemaga bog'liq emas) ∥ B1 KPI sxema+seed → B3 servislar → F3.
Frontend backend'ni kutmaydi: §9 kontrakti bo'yicha mock (`src/components/**/__mocks__` yoki MSW'siz oddiy fixture) bilan boshlaydi.

---

## 17. Ochiq savollar
`docs/board/QUESTIONS.md` (Q-01 … Q-18; Q-18 — normativ huquqiy savollar L-01…L-16): domen, cap, 0 ball, g'olib +15, 656 oraliqlari, 501 mezon turlari, PINFL/tutor_pin, OAuth id mosligi,
PKCE, talaba OAuth, fayl saqlash muddati, ish haftasi, faol model, AI provayderi, ustama kim qo'yadi, Ilmiy kengash qarori. Javob kelguncha **standart qiymatlar** shu hujjatdagidek ishlatiladi.
