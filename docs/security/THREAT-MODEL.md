# Tyutor ERP — TAHDID MODELI (STRIDE)

> Muallif: **S1** (AppSec) · Sana: 2026-12-10 · Holat: **v1 (kod yozilmoqda — Sprint 0/1)**.
> Manbalar: `docs/reference/BRIEF.md`, `docs/ARCHITECTURE.md` (§-havolalar shu hujjatga), `docs/ENGINEERING-STANDARDS.md` §4,
> mavjud kod `src/server/**`, `src/middleware.ts` (2026-12-10 holati).
> Bog'liq: `SECURITY-REQUIREMENTS.md` (tekshiriladigan talablar, `SR-*`), `AUDIT-CHECKLIST.md` (kod auditi, `AC-*`).
> Topilmalar: `docs/board/ISSUES.md` (`I-S*`).

---

## 0. Qisqa xulosa (rahbariyat uchun)

1. **Eng katta aktiv — HEMIS "API User" tokeni** (`HEMIS_API_TOKEN`): u butun universitet talabalari PII'sini o'qiydi. U sizsa —
   bizning tizimdan kattaroq hodisa. Faqat server/worker'da, shifrlangan, hostlari qat'iy ro'yxat bilan.
2. **Eng ehtimolli "o'zimizga DoS" — HEMIS tomonidan universitet IP'sining bloklanishi.** HEMIS login limiti **IP bo'yicha**
   hisoblanadi, ya'ni HEMIS uchun barcha tyutorlarning login urinishlari **bitta IP — bizning serverimiz**. Har bir mijoz IP'si
   bo'yicha limit (BRIEF qoida 5) yetarli emas: **global xato-login byudjeti** kerak (I-S02).
3. **Eng qimmat yaxlitlik tahdidi — KPI ballari va ustama (pul) manipulyatsiyasi**: o'z dalilini baholash (ikki akkaunt orqali),
   admin o'ziga `commission_chair` berishi, anonim so'rovnomani tyutorning o'zi to'ldirishi, audit'ni chetlab o'tish.
4. **Eng nozik maxfiylik tahdidi — talaba PII**: yetim/nogironlik/ijtimoiy toifa, uy manzili va **geolokatsiya**, ota-ona telefoni;
   AI xulosaga va eksportlarga chiqib ketishi; anonim so'rovnoma de-anonimizatsiyasi.
5. Huquqiy kontekst: O'zR "Shaxsga doir ma'lumotlar to'g'risida"gi Qonun (O'RQ-547) — PII O'zbekiston hududidagi bazada
   saqlanishi (lokalizatsiya) talab etiladi → production server va AI provayder tanlovi shunga bog'liq (Q-14).

Joylashtirish konteksti (foydalanuvchi, 2026-12-10): **local kompyuterda Docker yo'q** (PGlite + `npm run dev`,
`http://127.0.0.1:3200`, HEMIS mock :3299); **production serverda Docker bor** (konteyner fayllari server uchun). Shu sabab
ikki muhit alohida modellashtirildi (§3).

---

## 1. Doira

**Doirada:** Next.js 15 ilova (RSC, Server Actions, `/api/auth/**`, `/api/v1/**`, `/api/v1/public/**`), worker (`src/worker.ts`),
PostgreSQL/PGlite, fayl ombori (`UPLOAD_DIR`), HEMIS integratsiyasi (OAuth 2 portal, Backend Data API, Tutor API),
bildirishnomalar (email/Telegram), AI xulosa (ixtiyoriy), production Docker xosti va reverse proxy (nginx), CI/build zanjiri.

**Doiradan tashqari:** HEMIS'ning o'z xavfsizligi (biz uni "yarim ishonchli" tashqi tizim deb qabul qilamiz), foydalanuvchi
qurilmalari, universitet tarmog'i. Ammo HEMIS'dan kelgan **har qanday ma'lumot ishonchsiz kirish** hisoblanadi (zod, escape).

**Ishonch darajasi taxminlari:** superadmin — eng yuqori ishonch, lekin **xato qilishi mumkin** (va uning akkaunti o'g'irlanishi
mumkin); admin — yuqori, lekin KPI natijasiga **manfaatdor bo'lishi mumkin** (ustama budjeti); komissiya va tyutorlar —
o'zaro manfaatdor tomonlar; talabalar — anonim, eng past ishonch.

---

## 2. Aktivlar

| ID | Aktiv | Qayerda | C/I/A | Qiymat / zarar |
|---|---|---|---|---|
| A1 | **Talaba PII**: F.I.O, telefon, ota-ona telefoni, joriy manzil, **geo_lat/lng**, tug'ilgan yil, ijtimoiy toifa, yetim/nogironlik/ishlash holati, GPA, davomat, intizomiy chora, risk bali | `students`, `student_profile_ext`, `visits`, `student_risk_scores`, `monitoring_snapshots`, eksportlar, AI kiritmasi | **C: kritik**, I: yuqori | Voyaga yetmagan/zaif talabalar; maxsus toifa ma'lumot; qonuniy javobgarlik, obro' |
| A2 | PINFL/passport (HEMIS'dan oqib keladi) | faqat xotirada → `pinfl_hash` (HMAC `PII_HASH_KEY`) | C: kritik | Saqlanmasligi kerak; xesh kaliti sizsa PINFL tiklanishi mumkin (strukturali 14 raqam) |
| A3 | **HEMIS "API User" Bearer tokeni** (`HEMIS_API_TOKEN` / `integration_secrets['hemis.api_token']`) | env yoki DB (seal) | **C: kritik** | Butun OTM bazasini o'qish (va HEMIS ruxsatiga qarab yozish) |
| A4 | HEMIS OAuth `client_secret` (xodim, talaba) | env / DB (seal) | C: yuqori | Bizning nomimizdan OAuth; phishing ilovasi |
| A5 | Tyutor HEMIS JWT + refresh token | `hemis_tutor_tokens` (seal, aad=`tutor_token:<userId>`) | C: yuqori | Tyutor nomidan HEMIS'da tashrif yozish/ariza tasdiqlash |
| A6 | Tyutor HEMIS paroli (login/parol zaxira yo'li) | faqat so'rov xotirasida | C: kritik | HEMIS akkaunti to'liq egallanadi |
| A7 | ERP sessiya tokeni | `te_session` / `__Host-te_session` cookie; DB'da sha256 | C: yuqori | Akkaunt egallash |
| A8 | Ilova kalitlari: `SECRET_BOX_KEY(_PREVIOUS)`, `PII_HASH_KEY`, `SURVEY_HMAC_KEY` | env (prod: Docker secret/env-file) | C: kritik | Barcha shifrlangan ma'lumot va so'rovnoma anonimligi |
| A9 | **KPI ballari va natijalari** (`kpi_reviews`, `kpi_scores`, `kpi_results`, `kpi_flags`, `rating_snapshots`) | DB | **I: kritik** | Ustama/rag'bat (pul), intizomiy taklif, obro' |
| A10 | **Ustama qarorlari** (`incentives`, `incentive_groups`), og'irliklar (`kpi_weight_sets`), model versiyalari | DB | **I: kritik** | To'g'ridan-to'g'ri moliyaviy ta'sir |
| A11 | Dalil fayllari (`files`, `UPLOAD_DIR`) | disk/volume | C: yuqori (talaba fotosi, hujjat), I: yuqori | PII, soxta dalil, zararli fayl tarqatish |
| A12 | Anonim so'rovnoma javoblari (`survey_responses`) va "kim ovoz berdi" (`survey_ballots`) | DB | **C: yuqori** (anonimlik), I: yuqori (KPI 5–6 ball) | Talaba ishonchi, tyutor bosimi |
| A13 | Audit jurnali (`audit_log`, `kpi_submission_events`) | DB | **I: kritik**, A: yuqori | Nizolarda yagona dalil |
| A14 | HEMIS bilan aloqa mavjudligi (universitet IP'sining "toza" holati) | tashqi | **A: kritik** | 429/CAPTCHA → butun universitet tyutorlari kira olmaydi, sync to'xtaydi; boshqa universitet tizimlariga ham ta'sir |
| A15 | Build/ta'minot zanjiri (`package-lock.json`, Docker image, CI) | repo, registry | I: kritik | Bitta zararli paket = barcha sirlar |

---

## 3. Ishonch chegaralari (trust boundaries)

| TB | Chegara | Nima kesib o'tadi | Asosiy nazorat |
|---|---|---|---|
| TB1 | Internet / brauzer → reverse proxy (nginx, TLS) | HTTP so'rovlar, cookie | TLS, HSTS, proksi `X-Forwarded-For` ni **qayta yozadi** |
| TB2 | Proxy → Next.js konteyner (:3200) | so'rovlar + `X-Forwarded-*` | `TRUST_PROXY=1`, port faqat ichki Docker tarmog'ida (`127.0.0.1`/bridge) |
| TB3 | Edge middleware → Node server kodi (RSC/Server Actions/Route Handlers) | cookie mavjudligi tekshirilgan, **sessiya hali tekshirilmagan** | `requireUser`/`requirePermission`/`scopeWhere` — **har** servisda (middleware'ga tayanilmaydi) |
| TB4 | Ilova/worker → PostgreSQL | SQL | Drizzle parametrlari, alohida DB roli (least privilege), DB porti tashqariga ochilmagan |
| TB5 | Ilova/worker → HEMIS (3 xil kalit) | Bearer token, OAuth code, parol | Yagona `hemisFetch`, host allowlist, limitator, circuit breaker |
| TB6 | Brauzer ↔ HEMIS OAuth (redirect) | `code`, `state` | state+PKCE `te_oauth` (sealed), qat'iy `redirect_uri`, `safeNextPath` |
| TB7 | Anonim talaba → `/s/[token]`, `/api/v1/public/**` | so'rovnoma javoblari | token xeshi, `max_uses`, rate-limit, ballot ⟂ response |
| TB8 | Foydalanuvchi fayli → `UPLOAD_DIR` → boshqa foydalanuvchi brauzeri | ishonchsiz bayt | magic bytes, qayta kodlash, `attachment`+`nosniff`+CSP sandbox, scope tekshiruvi |
| TB9 | Ilova → tashqi xizmatlar (AI provayder, Telegram, SMTP) | agregat matn, bildirishnoma | PII filtri, flag o'chiq standart, kalitlar faqat `integration_secrets` |
| TB10 | Dasturchi kompyuteri (Docker yo'q, PGlite) ↔ repo ↔ CI ↔ prod Docker xosti | kod, image, sirlar | `.env*` gitignore, `npm ci`, lockfile, image digest, sirlar image'ga kirmaydi |
| TB11 | Rollar orasidagi mantiqiy chegara (tyutor ↔ komissiya ↔ admin ↔ superadmin; fakultet A ↔ fakultet B) | ruxsatlar | RBAC matritsasi §5.2, scope, SoD qoidalari |

---

## 4. Ma'lumot oqimi diagrammasi (DFD, matnli)

```
                                   ┌──────────────── TB1 ────────────────┐
 [Xodim brauzeri]──HTTPS──▶ [nginx (TLS, XFF qayta yozish)]──TB2──▶ [Next.js :3200 (Docker, non-root)]
 [Tyutor brauzeri]─┘                                                     │  middleware (Edge, DB'siz): scanner 404,
 [Talaba (anonim)]─┘                                                     │   Origin(CSRF), cookie bor/yo'q, headers
                                                                         ▼ TB3
                         ┌────────────────────────────────────────────────────────────────────────────┐
                         │ src/server/<domain>/service.ts:  zod → requirePermission → scopeWhere →   │
                         │ repo (Drizzle) → audit                                                     │
                         │  auth/ (sessiya, OAuth, tutor login) · security/ (seal, rate-limit, audit) │
                         │  kpi/ (dvigatel sof) · upload/ · surveys/ · reports/ · ai/                 │
                         └───────┬──────────────────────────┬──────────────────────┬──────────────────┘
                                 │TB4                       │TB8                   │TB9
                                 ▼                          ▼                      ▼
                     [(PostgreSQL / PGlite)]        [(UPLOAD_DIR volume)]   [AI API] [Telegram] [SMTP]
                       ▲   jobs (FOR UPDATE SKIP LOCKED)
                       │
                [worker (src/worker.ts)] ──hemisFetch (limitator: 2 rps, 1 parallel, DB-da)──TB5──▶ [HEMIS]
                                                                                                   ├ Backend /rest/v1/data/* (API User token)
 OAuth (TB6):                                                                                      ├ Tutor /ver1/tutor/* (tyutor JWT)
 brauzer ─GET /api/auth/hemis/{p}/start─▶ ERP ─302 + te_oauth(state,verifier,portal,next)─▶ brauzer └ OAuth hemis.nspi.uz / student.nspi.uz
 brauzer ─/oauth/authorize─▶ HEMIS ─302 ?code&state─▶ ERP /callback ─POST access-token (secret, verifier)─▶ HEMIS
 ERP ─GET /oauth/api/user─▶ HEMIS → identity linking → createSession → 302 safeNextPath(next)

 Tyutor login (zaxira): brauzer ─POST /api/auth/tutor/login {login,password}─▶ ERP ─(lokal limit, GLOBAL byudjet)─▶ HEMIS /ver1/tutor/auth/login
 So'rovnoma: talaba ─GET/POST /api/v1/public/surveys/:token─▶ ERP → survey_ballots (kim) ⟂ survey_responses (nima)
 Fayl: tyutor ─multipart─▶ upload-guard (magic, hajm, EXIF, makros, ZIP chegarasi) → UPLOAD_DIR/uuid → files; berish: GET /api/v1/files/:id (scope)
 Eksport: POST /reports → job → report_files (30 kun) → /reports/:id/download (faqat so'rovchi/scope)
 AI: job ai:summary → faqat agregat + taxallus → AI API → ai_summaries → monitoring kartasi (escape)
```

**Ma'lumot do'konlari bo'yicha kim yozadi:** `kpi_reviews`, `audit_log`, `kpi_submission_events` — faqat INSERT (append-only);
`kpi_results`/`kpi_scores` — faqat dvigatel (job) yozadi, foydalanuvchi to'g'ridan-to'g'ri emas; `incentives` — admin/rais (≤ cap).

---

## 5. Baholash shkalasi

- **Ehtimollik (E):** P — past (maxsus bilim/ichki kirish kerak), O' — o'rta (motivatsiyali ichki foydalanuvchi yoki tarqalgan vosita), Y — yuqori (oddiy foydalanuvchi tasodifan ham qila oladi / avtomatlashgan).
- **Ta'sir (T):** P — cheklangan, bitta yozuv; O' — bir nechta foydalanuvchi/fakultet, tiklanadi; Y — butun OTM, PII ommaviy, pul, qonuniy.
- **Xavf** = E×T → Kritik / Yuqori / O'rta / Past. **Qolgan xavf** — nazorat to'liq amalga oshirilgandan keyin.
- **Nazorat holati:** ✅ kodda bor · 🟡 qisman · ⬜ faqat ARCHITECTURE'da (hali kod yo'q) · ❌ ARCHITECTURE'da ham yo'q (yangi talab).

---

## 6. STRIDE tahdidlari

### 6.1 S — Spoofing (soxtalashtirish)

| ID | Tahdid | E | T | Xavf | Nazorat (ARCHITECTURE mexanizmi) | Holat | Qolgan xavf | SR |
|---|---|---|---|---|---|---|---|---|
| T-S01 | **OAuth login CSRF / code injection**: hujumchi o'z `code`ini qurbon brauzeriga callback orqali "tiqadi" → qurbon hujumchi akkauntida ishlaydi (dalil hujumchiga yuklanadi) yoki aksincha o'g'irlangan code bilan qurbon nomidan kirish | O' | Y | Yuqori | §4.2: `state` + PKCE S256 sealed `te_oauth` cookie (Path `/api/auth/hemis`, 10 daq), `timingSafeEqual(state)`, cookie darhol o'chiriladi | ⬜ | Past. HEMIS PKCE'ni tekshirmasa (Q-13) — o'g'irlangan code + state birga kerak; code bir martalik bo'lishi HEMIS'ga bog'liq | SR-OA-01..06 |
| T-S02 | **Mix-up**: `employee` va `student` portallari almashtiriladi (talaba portali code'i xodim callback'iga) | P | Y | O'rta | §4.2: portal yo'ldan **va** cookie'dan — teng bo'lishi shart; har portal alohida client; `type` portalga mos | ⬜ | Past | SR-OA-04 |
| T-S03 | **Open redirect** `next` orqali (`//evil`, `/\evil`, `%2F%2F`, `javascript:`) → phishing | O' | O' | O'rta | `safeNextPath` (§4.2) | ✅ `src/server/auth/redirect.ts` (control/backslash/`//`/decode/URL origin); test `edge-helpers.test.ts` — vektorlar ro'yxatini SR-OA-07 bo'yicha kengaytirish | Past | SR-OA-07 |
| T-S04 | **redirect_uri manipulyatsiyasi** (`Host` sarlavhasidan yig'ish → code hujumchi domeniga) | P | Y | O'rta | §0: faqat `APP_ORIGIN` + qat'iy yo'l; `Host` ishlatilmaydi | 🟡 `hemisCallbackPath` bor; `APP_ORIGIN` prod'da majburiyligi start'da tekshirilmaydi | Past | SR-OA-03, SR-CF-01 |
| T-S05 | **Identity linking orqali akkaunt egallash**: email/login/`items[0]` bo'yicha bog'lash; boshqa OTM akkaunti (`university_id`); talaba `type` xodim sifatida; HEMIS `login` superadmin lokal login bilan to'qnashuvi | O' | Y | Yuqori | §4.4: faqat `user_identities(provider, external_id)` UNIQUE; `employees.hemis_id` aniq 1 ta moslik; `university_id === HEMIS_UNIVERSITY_ID`; OAuth → avtomatik rol yo'q, `pending` | 🟡 sxema bor (UNIQUE), oqim yo'q | Past — agar login/email bo'yicha hech qachon bog'lanmasa va lokal loginlar alohida nom fazosida bo'lsa | SR-ID-01..06 |
| T-S06 | **Ikki identity = ikki user** (Q-03: OAuth `user.id` ≠ Tutor API `tutor.id`) → bitta odam ikki ERP akkauntida; self-review taqiqini chetlab o'tish (T-E03) | O' | Y | Yuqori | §4.4: "ikkinchi identity admin tasdig'i bilan"; `users.employee_id UNIQUE` | 🟡 `employee_id UNIQUE` bor; `canReviewSubmission` user_id solishtiradi (I-S03) | O'rta → Past (employee_id bo'yicha solishtirilsa) | SR-ID-05, SR-KPI-02 |
| T-S07 | **Sessiya fiksatsiyasi**: hujumchi oldindan cookie o'rnatadi (qo'shni subdomen `*.nsuni.uz` dan cookie tossing, dev'da http) | P | Y | O'rta | §4.5: token faqat server yaratadi, login'da rotatsiya (`replaceToken`), prod `__Host-` prefiksi, SameSite=Lax, httpOnly | ✅ `session.ts`, `constants.ts` | Past (dev'da `__Host-` yo'q — faqat 127.0.0.1) | SR-SE-01..08 |
| T-S08 | **Sessiya o'g'irlash** (XSS, log, URL, Referer) | P | Y | O'rta | httpOnly; token URL/log/javobda yo'q; `Referrer-Policy`; CSP | 🟡 CSP yo'q (TODO Sprint 3, I-S11) | Past (CSP bilan) | SR-SE-03, SR-HD-01 |
| T-S09 | **Tyutor parolini brute-force/credential stuffing** bizning endpoint orqali (HEMIS'ga proksi) | Y | Y | Kritik | BRIEF qoida 5, §12: login 5/15 daq, IP 8/10 daq, avtomatik qayta yuborish yo'q | 🟡 `rate-limit.ts` bor, lekin **atomar emas** (I-S01) va **global byudjet yo'q** (I-S02) | O'rta → Past (I-S01, I-S02 tuzatilsa) | SR-RL-01..05 |
| T-S10 | **Favqulodda lokal login** (superadmin) brute-force/ochiq qolishi | P | Y | O'rta | §4.1: `EMERGENCY_LOGIN_ENABLED=1` bo'lmasa 404; scrypt; lockout; 2 soat; IP allowlist | ⬜ | Past | SR-AU-05 |
| T-S11 | **IP soxtalashtirish** `X-Forwarded-For` orqali (per-IP limitlar, audit IP) — konteyner porti to'g'ridan-to'g'ri ochiq bo'lsa yoki `TRUST_PROXY` noto'g'ri | O' | O' | O'rta | `ip.ts`: `TRUST_PROXY=1` → o'ngdan N-hop; aks holda **ham** XFF o'ng qiymati; IP yo'q → UA xeshi | 🟡 (I-S06) | Past — port faqat proksiga ochiq + `TRUST_PROXY=1` majburiy prod'da | SR-RL-06, SR-OPS-04 |
| T-S12 | **Phishing / soxta ERP** (o'xshash domen, "HEMIS orqali kirish") | O' | O' | O'rta | Alohida OAuth client; redirect_uri faqat bizning domen; foydalanuvchi ta'limi | ❌ (tashkiliy) | O'rta | — |
| T-S13 | **Talaba so'rovnomasi tokenini soxtalashtirish / qayta ishlatish** | O' | O' | O'rta | `survey_links.token_hash`, `expires_at`, `max_uses`; `te_survey` HMAC | ⬜ | O'rta (havola guruhdan tashqariga tarqalishi — T-T07) | SR-SV-01..03 |

### 6.2 T — Tampering (o'zgartirish)

| ID | Tahdid | E | T | Xavf | Nazorat | Holat | Qolgan xavf | SR |
|---|---|---|---|---|---|---|---|---|
| T-T01 | **Komissiya a'zosi o'z/yaqinining ballini qo'yadi** (o'z dalili, bir fakultet, ikki akkaunt) | O' | Y | Yuqori | §5.2: `reviewer.user_id ≠ tutor.user_id`; faqat o'z bloki (`evaluator_role`); scope | 🟡 `canReviewSubmission` — faqat user_id (I-S03) | O'rta: manfaatlar to'qnashuvi (bir kafedra) — tashkiliy; tizim faqat "o'zi"ni bloklaydi | SR-KPI-01..04 |
| T-T02 | **Ballni to'g'ridan-to'g'ri o'zgartirish** (`kpi_results`/`kpi_scores` ga PATCH, mass-assignment `score`, `status`, `tutor_id`, `reviewer_id`) | O' | Y | Yuqori | Natija faqat dvigatel; servislar zod `strict`; `version` optimistik qulf; `kpi_reviews` o'zgarmas | ⬜ | Past | SR-KPI-05..08, SR-IN-03 |
| T-T03 | **Holat mashinasini chetlab o'tish**: `approved` ni tyutor o'zi qo'yadi; yopilgan davrda tahrir; `returned`siz qayta topshirish; parallel `take` (ikki reviewer) | O' | Y | Yuqori | §8.1 holat mashinasi + `INVALID_TRANSITION`; davr holati; `version` (409); events | ⬜ | Past | SR-KPI-09..11 |
| T-T04 | **Admin o'ziga rol beradi** (`commission_chair`) va keyin flag tasdiqlaydi, davr yopadi, ustama qo'yadi; admin boshqa adminni boshqaradi | O' | Y | Yuqori | §5.2 matritsa (admin `kpi.flags.confirm` yo'q) | 🟡 `canAssignRole` self-grant'ni taqiqlamaydi (I-S04) | O'rta → Past (SoD + 4-ko'z + audit) | SR-AZ-06..08 |
| T-T05 | **Model/og'irlik/davr manipulyatsiyasi**: nashr qilingan model versiyasini o'zgartirish; `wA/wB` ni joriy davrga qo'yish (reyting tartibini o'zgartirish); cap siyosati | O' | Y | Yuqori | §4 tamoyil, §7.8: nashr — o'zgarmas; o'zgarish faqat keyingi davrdan; hujjat № va sana majburiy; `model_hash` natijada | ⬜ | Past (DB triggeri bilan) | SR-KPI-12..14 |
| T-T06 | **Ustama foizini cap'dan oshirish** yoki toifa o'zgartirish | O' | Y | Yuqori | `incentives.percent CHECK ≤ cap`; cap dvigateldan; `approved_by` | ⬜ | Past | SR-KPI-15 |
| T-T07 | **Anonim so'rovnomani "to'ldirish" (ballot stuffing)**: tyutor QR/havolani o'zi ishlatadi yoki "ishonchli" talabalarga beradi; bitta talaba bir necha marta | Y | O' | Yuqori | `max_uses`, `voter_key_hash` UNIQUE (OAuth rejimida); `min_responses`, `min_share` | ⬜ (havola rejimida "kim" — yo'q) | **O'rta** — havola rejimida kriptografik himoya yo'q; anomaliya (qisqa vaqt oynasida ko'p javob) + komissiya tarqatishi | SR-SV-04..07 |
| T-T08 | **Dalil soxtalashtirish** (tahrirlangan foto, boshqa tyutor dalili, eski fayl qayta) | Y | O' | Yuqori | `files.sha256` → `evidence_duplicate_file` anomaliyasi; inson baholashi; `false_data` flag (−10%) | ⬜ | O'rta (tashkiliy — komissiya) | SR-UP-10 |
| T-T09 | **Tashrif (visit) soxtalashtirish**: geo koordinatani qo'lda yuborish, ommaviy tashriflar (KPI 1.1 qamrov 12 ball) | Y | O' | Yuqori | `visit_burst`/`visit_outside_period` anomaliyalari; `geo_accuracy_m`; HEMIS manbasi bilan solishtirish | ⬜ | O'rta (klient geolokatsiyasini isbotlab bo'lmaydi) | SR-VI-01..03 |
| T-T10 | **HEMIS ma'lumotini zaharlash** (HEMIS javobi noto'g'ri/zararli: HTML nomlar, juda katta sahifa, `tutor_pin` almashinuvi → boshqa tyutor talabalari) | P | O' | O'rta | §10.1: zod strict, `≤20 MB`, content-type, `sync_errors`, `sync_conflicts` (0/>1 moslik) | ⬜ | Past | SR-HM-07..09 |
| T-T11 | **SQL injection** (sort/filter, raw `sql\``) | P | Y | O'rta | Drizzle parametrlari; sort/filter whitelist (§9.1) | ✅ hozirgi `sql\`` lar parametrli (`jobs/queue.ts`, `rbac.ts`); whitelist `http/query.ts` | Past | SR-IN-01, SR-IN-02 |
| T-T12 | **CSRF** (Route Handler, Server Action) | O' | Y | Yuqori | SameSite=Lax; middleware va `route()` da Origin/Referer = `APP_ORIGIN`; Server Actions `allowedOrigins` | 🟡 middleware ✅, `route()` ✅; `next.config.ts` da `serverActions.allowedOrigins` yo'q (I-S11) | Past | SR-CS-01..04 |
| T-T13 | **Audit jurnalini o'zgartirish/o'chirish** | P | Y | O'rta | §12 "append-only" | 🟡 jadval bor; DB darajasida UPDATE/DELETE taqiqi yo'q | O'rta → Past (REVOKE/trigger + zaxira) | SR-AL-04 |
| T-T14 | **Supply chain**: zararli npm paket/`postinstall`, typosquat, buzilgan Docker base image, CI tokeni | P | Y | O'rta | `package-lock.json`, `allowScripts`, npm install faqat direktor ruxsati bilan | 🟡 | O'rta | SR-SC-01..07 |

### 6.3 R — Repudiation (rad etish)

| ID | Tahdid | E | T | Xavf | Nazorat | Holat | Qolgan xavf | SR |
|---|---|---|---|---|---|---|---|---|
| T-R01 | Komissiya a'zosi "men bu ballni qo'ymaganman" | O' | Y | Yuqori | `kpi_reviews` (actor, rol, izoh, vaqt — o'zgarmas) + audit + `request_id` | ⬜ | Past | SR-AL-01..03 |
| T-R02 | **Audit chetlab o'tilishi**: Server Action va REST turli yo'l; seed/CLI/SQL konsoldan to'g'ridan-to'g'ri o'zgartirish; worker job'lari actor'siz | O' | Y | Yuqori | §2 tamoyil (1): bitta servis qatlami; majburiy audit hodisalari ro'yxati | ⬜ | O'rta → Past (DB trigger-asosli "oxirgi chiziq" audit + DB roli ajratish) | SR-AL-05..07 |
| T-R03 | Admin talaba kontaktlarini ommaviy ko'rgani/eksport qilgani izsiz | O' | Y | Yuqori | `students.read_sensitive` + audit `student.contact.view`; eksport auditi | ⬜ | Past | SR-PII-04, SR-AL-02 |
| T-R04 | Ustama/og'irlik o'zgarishiga hujjat asosi yo'q | O' | O' | O'rta | `doc_number`/`doc_date` NOT NULL, `basis_doc` | 🟡 `user_roles.basis_doc` bor | Past | SR-KPI-13 |
| T-R05 | Audit'da sir/PII (aksincha muammo — maxfiylik) | O' | O' | O'rta | `redact()` kalitlar ro'yxati | 🟡 sirlar ✅, **PII maydonlari yo'q** (I-S09) | Past | SR-AL-08 |

### 6.4 I — Information disclosure (oshkor qilish)

| ID | Tahdid | E | T | Xavf | Nazorat | Holat | Qolgan xavf | SR |
|---|---|---|---|---|---|---|---|---|
| T-I01 | **IDOR: tyutor boshqa tyutor dalilini/faylini ko'radi** (`/kpi/submissions/:id`, `/files/:id`, `/kpi/results/:tutorId`, `/students/:id`) | Y | Y | Kritik | §5.2: scope (`self`→`tutor_id = ctx.tutorId`), scope tashqarisi **404**; `/files/:id` — scope tekshiruvi | 🟡 `scopeWhere`/`assertInScope` ✅ (fail-closed); servislar yo'q; `files` jadvalida egasi/scope ustuni yo'q — bilvosita (submission) orqali bo'lishi shart | Past (har endpointga 404 testi bilan) | SR-AZ-01..05 |
| T-I02 | **Fakultet scope buzilishi**: dekan/komissiya boshqa fakultet talabalarini (filter `facultyId` ni o'zgartirib, CSV eksport, agregat dashboard, qidiruv `q=`, `/tutors/:id/students`) | O' | Y | Yuqori | `scopeWhere` har so'rovda; filter scope bilan **AND** qilinadi, almashtirmaydi | 🟡 `resolveScope` ✅; `loadGrants` rol↔scope mosligini tekshirmaydi (I-S05) | Past | SR-AZ-02, SR-AZ-04 |
| T-I03 | **Talaba sezgir PII ortiqcha ko'rinishi** (telefon, ota-ona tel., manzil, ijtimoiy toifa, nogironlik, yetimlik, **geo**) — `leadership`/`commission` ro'yxatlarida, API javobida "keyin UI yashiradi" | Y | Y | Kritik | `students.read_sensitive` (§5.2), `*_enc` secret-box, DTO'da maydon yo'q | 🟡 telefon/manzil `_enc` ✅; **`geo_lat/lng` ochiq** (I-S08) | Past | SR-PII-01..06 |
| T-I04 | **PINFL/passport oqishi**: HEMIS javobi to'liq log/`sync_errors.payload_excerpt`/xato matniga | O' | Y | Yuqori | zod sxemada `passport_*` yo'q; `pinfl_hash`; `redactSecrets` (14 raqam); `sanitizeEndpoint` | ✅ redaktorlar bor; `hemisFetch` hali yo'q | Past | SR-PII-07, SR-LG-01..03 |
| T-I05 | **HEMIS API tokeni/OAuth secret oqishi**: `/settings/integrations` javobi, test endpoint xato matni, log, client bundle (`NEXT_PUBLIC_`), Docker image qatlami, `.env` repoga | O' | Y | Kritik | §9.2: sir hech qachon qaytmaydi (`{configured, hint}`); `server-only`; `.gitignore` `.env*` | 🟡 | Past | SR-SK-01..08 |
| T-I06 | **SSRF / token eksfiltratsiyasi**: `integration_secrets.meta.base_url` (yoki env) hujumchi hostiga o'zgartirilsa — `HEMIS_API_TOKEN` Bearer sifatida u yerga yuboriladi | P | Y | O'rta | §10.1: "faqat https"; DB `integration_secrets` > env | ❌ `hemis/http.ts` `assertUrl` faqat protokolni tekshiradi, host allowlist yo'q (I-S07); `redirect: "manual"` ✅ | Past (host allowlist env'dan, DB'dan emas) | SR-HM-01, SR-SK-06 |
| T-I07 | **Dalil fayllaridagi EXIF geolokatsiya** (tyutor talaba uyida tushgan foto → talaba uy koordinatalari komissiyaga/eksportga) | Y | O' | Yuqori | §12: EXIF tozalash | ⬜ | Past (qayta kodlash bilan) | SR-UP-05 |
| T-I08 | **Anonim so'rovnoma de-anonimizatsiyasi**: (a) `survey_ballots.voted_on` = `survey_responses.bucket_date` va guruhda kam ovoz; (b) bir tranzaksiyada INSERT → jismoniy tartib (ctid)/WAL vaqti bo'yicha bog'lash; (c) erkin matnli javoblar (yozuv uslubi, ism); (d) kichik guruh (< 5) natijasi; (e) IP/UA logi; (f) `te_survey` cookie'da student id | O' | Y | Yuqori | §12: ballot ⟂ response, `created_at` yo'q, audit'ga yozilmaydi, `min_responses` 5 | 🟡 dizaynda; (a)(b)(c)(e) ochiq (I-S12) | O'rta (DB admin darajasida — qabul qilinadi, hujjatlashtiriladi) | SR-SV-08..14 |
| T-I09 | **AI xulosaga PII chiqishi**: talaba ismlari, sezgir toifalar, kichik guruh agregatlari; prompt injection (HEMIS'dagi ism/izoh matni) → yolg'on xulosa; PII chet el provayderiga (lokalizatsiya) | O' | Y | Yuqori | §11: `ai.summary` flag o'chiq, faqat agregat + taxallus, KPI'ga ta'sir yo'q; Q-14 | ⬜ | O'rta (provayder tanlovi — Q-14) | SR-AI-01..07 |
| T-I10 | **Eksport (CSV/Excel/PDF) orqali ommaviy PII chiqishi**; CSV formula injection (`=HYPERLINK`) | O' | Y | Yuqori | `reports.export` scope, rate 20/soat, 30 kun saqlash, flag | ⬜ | Past | SR-EX-01..05 |
| T-I11 | **Xato xabarlarida ichki tafsilot** (stack, SQL, HEMIS xom xabari) | O' | O' | O'rta | `toErrorResponse`, `coerceAppError` (HEMIS xabari chiqmaydi), log redaktsiya | ✅ `http/errors.ts`, `handler.ts` | Past | SR-ER-01..03 |
| T-I12 | **Scope tashqarisi 403 vs 404** — mavjudlikni oshkor qilish (enumeration) | O' | P | Past | §5.2: 404 | ✅ `assertInScope` → `NotFoundError` | Past | SR-AZ-03 |
| T-I13 | **Kesh orqali oqish** (CDN/proxy `Cache-Control`, RSC payload, `fetch` kesh) | P | Y | O'rta | `Cache-Control: no-store, private` (§9.1) | ✅ `route()` `finalize` | Past | SR-HD-05 |
| T-I14 | **Dev muhitda haqiqiy PII** (Docker yo'q, PGlite `.data/pglite` noutbukda; haqiqiy HEMIS tokeni dev'da) | O' | Y | Yuqori | TEAM qoida 6: HEMIS'ga haqiqiy so'rov yo'q — mock :3299; `.data/` gitignore | 🟡 | O'rta (tashkiliy) | SR-OPS-10, SR-OPS-11 |
| T-I15 | **Zaxira nusxalar** (pg_dump) shifrlanmagan, serverdan tashqarida | O' | Y | Yuqori | — | ❌ | Past (shifrlangan zaxira) | SR-OPS-08 |

### 6.5 D — Denial of service

| ID | Tahdid | E | T | Xavf | Nazorat | Holat | Qolgan xavf | SR |
|---|---|---|---|---|---|---|---|---|
| T-D01 | **HEMIS rate-limit sabab universitet IP'si bloklanishi (o'zimizga DoS)**: (a) sync sahifalarni ketma-ket so'raydi; (b) ko'p jarayon (web+worker) har biri o'z hisoblagichi bilan; (c) 429'da retry bo'roni; (d) **tyutor login xatolari — HEMIS uchun hammasi bitta IP (bizniki)**: 10 xato/10 daq = butun OTM uchun CAPTCHA; (e) hujumchi soxta `code` bilan ko'p callback → ko'p `access-token` POST | **Y** | **Y** | **Kritik** | BRIEF 1–9: yagona `hemisFetch`, DB-da jarayonlararo limitator (2 rps/1 parallel), 429 → ≥60 s pauza (circuit breaker), backoff, 4xx retry yo'q, sahifalar HEMIS'ni chaqirmaydi, login lokal limiti | 🟡 `hemis/limiter.ts` (DB, `FOR UPDATE`, lease, 429 → ≥60 s global pauza) ✅ va `hemis/http.ts` (`hemisFetch`, POST retry yo'q) ✅; **(d) uchun global byudjet yo'q (I-S02)**; lokal limit atomar emas (I-S01) | O'rta → Past | SR-HM-02..06, SR-RL-01..05 |
| T-D02 | **Fayl yuklash DoS**: zip bomb (DOCX/XLSX — bular ZIP; tanlov "PDF yoki ZIP"), juda katta rasm (decompression bomb: 50000×50000 PNG), ko'p fayl, disk to'lishi | O' | O' | O'rta | `UPLOAD_MAX_BYTES` 10 MB, ≤ 10 fayl, 60/soat | ⬜ | Past | SR-UP-03, SR-UP-04, SR-UP-08 |
| T-D03 | **Ilova darajasidagi DoS**: og'ir eksport, `size=200` + murakkab filter, AI refresh, KPI recalc, katta JSON | O' | O' | O'rta | `size ≤ 200`, body ≤ 64 KB, eksport 20/soat, AI soatiga 1, umumiy 600/daq, job dedupe | 🟡 body limit ✅ (`readBytesLimited`), dedupe ✅ | Past | SR-RL-07, SR-IN-04 |
| T-D04 | **Hisobni bloklash DoS**: hujumchi tyutor loginini 5 xato bilan 15 daq bloklaydi | Y | P | O'rta | OAuth yo'li ochiq qoladi | ✅ (dizayn) | Past (qabul qilinadi) | SR-RL-03 |
| T-D05 | **Rate-limit jadvali shishishi** (`rate_limit_hits` — har urinish qator; botnet) | O' | O' | O'rta | `purgeRateLimitHits` (cleanup job) | 🟡 | Past | SR-RL-08 |
| T-D06 | **Regex DoS / katta kirish** (scanner regex, `safeNextPath` ≤500, query) | P | P | Past | uzunlik chegaralari | ✅ | Past | SR-IN-05 |

### 6.6 E — Elevation of privilege

| ID | Tahdid | E | T | Xavf | Nazorat | Holat | Qolgan xavf | SR |
|---|---|---|---|---|---|---|---|---|
| T-E01 | **Middleware'ga tayanish** (Next middleware bypass, masalan CVE-2025-29927 `x-middleware-subrequest` sinfi) → sessiyasiz servisga kirish | P | Y | O'rta | §2: har servisda `requirePermission`; middleware faqat UX | ✅ dizayn; `apiRoute` resolversiz → 401 (fail-closed) | Past | SR-AZ-09 |
| T-E02 | **`pending` foydalanuvchi** ruxsatli amal bajaradi | O' | O' | O'rta | `requireUser` pending → 403; grants faqat `active` | ✅ `session.ts`, `auth/index.ts` | Past | SR-AU-03 |
| T-E03 | **Self-review** ikki akkaunt orqali (T-S06) | O' | Y | Yuqori | `canReviewSubmission` | 🟡 (I-S03) | Past (employee_id) | SR-KPI-02 |
| T-E04 | **Rol berishda eskalatsiya**: admin → superadmin (taqiqlangan ✅), admin → o'ziga `commission_chair`/`admin` (I-S04), noto'g'ri scope (dean+global, I-S05), rol o'zgarganda eski sessiya | O' | Y | Yuqori | `canAssignRole`, `ROLE_SCOPES`, `revokeAllUserSessions` + `sessions_version` | 🟡 | Past | SR-AZ-06..08, SR-SE-06 |
| T-E05 | **Tyutor avtomatik roli** (Tutor API `groups` bo'sh emas) — HEMIS'da kimdir tyutor qilib qo'yilsa ERP'da ham | O' | O' | O'rta | §4.4: yagona avtomatik rol, scope `self`, `valid_to` bilan yopish | ⬜ | Past | SR-ID-04 |
| T-E06 | **Mass assignment / ortiqcha maydonlar** (`role`, `status`, `facultyId`, `tutorId` body'da) | O' | Y | Yuqori | zod `.strict()`; servis `actor` dan oladi | ⬜ | Past | SR-IN-03 |
| T-E07 | **Fayl orqali kod bajarish/XSS** (polyglot PDF+HTML/JS, SVG, HTML `text/html` sifatida berilishi; `UPLOAD_DIR` `public/` ichida) | O' | Y | Yuqori | §12: allowlist, magic bytes, `public` dan tashqari, uuid nom, `attachment` + `nosniff` | ⬜ | Past (CSP `sandbox` + alohida yuklab olish yo'li) | SR-UP-01..09 |
| T-E08 | **Konteynerdan qochish / xostni egallash** (root konteyner, docker.sock mount, `--privileged`) | P | Y | O'rta | §4 standart: konteyner non-root | ❌ Dockerfile/compose hali yo'q | Past | SR-OPS-01..07 |
| T-E09 | **XSS** (`dangerouslySetInnerHTML`, AI matni, HEMIS ismlari, Markdown, `href={userUrl}` — `javascript:` dalil URL) | O' | Y | Yuqori | React escaping, `dangerouslySetInnerHTML` taqiq, CSP nonce, `kpi_evidence_items.url` http/s | 🟡 CSP yo'q | Past | SR-XS-01..05 |

---

## 7. Maxsus mavzular (chuqurroq)

### 7.1 OAuth (HEMIS, 2 portal)
- **state** — 32 bayt tasodifiy, sealed cookie ichida (server xotirasi/DB emas), `timingSafeEqual`; callback'da cookie **avval** o'chiriladi (qayta o'ynatish yo'q).
- **PKCE** — S256 har doim yuboriladi (HEMIS tekshirmasa ham — Q-13); verifier faqat sealed cookie'da.
- **Code injection** — state cookie'ga bog'langan; code URL'da qoladi → callback javobi `Referrer-Policy: no-referrer`, callback sahifa kontent yuklamaydi (darhol 302); access log'da query yozilmaydi (nginx `$uri` emas `$request` — **O1**: callback query'ni log'dan olib tashlash).
- **Open redirect** — `next` faqat start'da `safeNextPath` dan o'tadi **va** callback'da qayta tekshiriladi (cookie ichida bo'lsa ham).
- **Identity linking** — faqat `(provider, external_id)`; email/login/F.I.O bo'yicha **hech qachon**; `university_id` va `type` tekshiruvi; noma'lum xodim → `pending` rollarsiz; superadmin lokal login nomi HEMIS login nom fazosi bilan to'qnashmasligi (`local:` prefiks yoki alohida ustun).
- **Token** — HEMIS access token saqlanmaydi; xatoda HEMIS javob tanasi logga emas (faqat status + kod).

### 7.2 Sessiya
Mavjud `session.ts` yaxshi: server-tomonda yaratish, sha256 saqlash, rotatsiya, idle/absolute, `sessions_version`, `blocked` → o'chirish.
Qolgani: (a) logout'da `Clear-Site-Data: "cookies"` ixtiyoriy; (b) "barcha qurilmalardan chiqish"; (c) parol/rol o'zgarishida revoke — servislar chaqirishi shart (audit qilinadi).

### 7.3 IDOR va scope
Asosiy qoida: **har bir obyektni ID bo'yicha o'qish = `WHERE id = $1 AND <scopeWhere>`**, alohida "avval o'qib, keyin tekshirish" emas
(yoki o'qib `assertInScope` — lekin `facultyId`/`tutorId` obyektning **o'zidan**, so'rovdan emas). Bilvosita obyektlar:
`files` → `kpi_evidence_items` → `kpi_submissions.tutor_id` → `tutors.faculty_id`; `report_files` → `requested_by`;
`visits`/`students` → `tutor_students` (amaldagi va **tarixiy** biriktirish: tyutor boshqa guruhga o'tgach eski talabaning PII'sini ko'rmasligi kerak).
Reviewer uchun scope: `kpi.evidence.review` S — komissiya a'zosi faqat o'z fakulteti tyutorlari **va** faqat o'z bloki mezonlari.

### 7.4 Ball manipulyatsiyasi — nazoratlar zanjiri
1. Kirish: tyutor faqat `draft/returned` holatidagi o'z dalilini tahrirlaydi (davr `open`).
2. Baholash: `evaluator_role` mos, scope mos, **o'zi emas (employee_id bo'yicha)**, `score ∈ [0, max]` (servis + DB CHECK), izoh rad/qaytarishda majburiy.
3. Natija: faqat dvigatel (deterministik, `input_hash`, `model_hash`, `engine_version`); qo'lda `override` faqat `dispute` approve orqali va natijada belgilanadi.
4. Flaglar: taklif (S) → tasdiq faqat `commission_chair`; taklif qiluvchi ≠ tasdiqlovchi.
5. Ustama: ≤ cap (DB CHECK), `approved_by` ≠ ustama oluvchi; hujjat №.
6. Davr yopish/qayta ochish: chair/superadmin, sabab majburiy, natija diff saqlanadi.
7. Audit: har qadam + DB darajasida append-only; oylik "audit integrity" tekshiruvi (hisobot).
8. Anomaliyalar: bir reviewer bir tyutorga doimiy maksimal ball, SLA oxirida ommaviy approve, tungi o'zgarishlar.

### 7.5 Fayl yuklash
Allowlist: PDF, JPEG, PNG, WebP, DOCX, XLSX (+ tanlov uchun ZIP — **ochiq masala**, ARCHITECTURE §12 allowlist'ida ZIP yo'q, BRIEF 3-ilova "PDF yoki ZIP" — Q ga savol).
- **Polyglot**: magic bytes + kengaytma + MIME uchlik mos; rasmlar **qayta kodlanadi** (EXIF va qo'shimcha "dumi" yo'qoladi);
  PDF: `/JavaScript`, `/JS`, `/Launch`, `/EmbeddedFile`, `/OpenAction`+JS → rad; HTML/SVG/XML hech qachon qabul qilinmaydi.
- **Berish**: `Content-Disposition: attachment; filename*=UTF-8''<sanitized>`, `Content-Type` — saqlangan (aniqlangan) MIME, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, `Cross-Origin-Resource-Policy: same-origin`.
- **Zip bomb** (DOCX/XLSX/ZIP): markaziy katalogni o'qib — yozuvlar soni ≤ 1000, jami ochilgan hajm ≤ 100 MB, siqish nisbati ≤ 100:1, ichma-ich arxiv yo'q, yo'l (`../`) taqiqi; `vbaProject.bin` → rad.
- **Decompression bomb (rasm)**: piksellar soni ≤ 40 MP.
- **EXIF geolokatsiya**: qayta kodlashda barcha metadata olib tashlanadi; `visits` geo — alohida, maqsadli, ruxsat bilan.
- **Saqlash**: `UPLOAD_DIR` `public/` dan tashqarida, Docker volume `noexec,nosuid,nodev`, fayl nomi uuid, ruxsat 0640.

### 7.6 Anonim so'rovnoma
Tahdid modeli: **tyutor** (natijani bilish va javobchini aniqlash motivatsiyasi bor), **admin** (DB o'qish huquqi), **talaba** (bir necha marta ovoz).
- "Kim" (`survey_ballots`) va "nima" (`survey_responses`) orasida **hech qanday** umumiy ustun/vaqt/tartib bo'lmasligi:
  `voted_on` — faqat sana; `bucket_date` — **hafta yoki davr** (sanadan qo'polroq); response yozuvi ballot tranzaksiyasidan
  **ajratilgan** (masalan javoblar xotirada navbatda yig'ilib, aralashtirilib, ≥ k ta bo'lganda yoki tasodifiy kechikish bilan yoziladi) — aks holda
  jismoniy tartib/ WAL vaqti bo'yicha bog'lash mumkin. Qolgan xavf (DB superuser + WAL tahlili) — hujjatlashtirilgan va qabul qilinadi.
- Natija faqat `respondents ≥ min_responses (5)` **va** `respondents/eligible ≥ min_share` bo'lsa; erkin matnli javoblar tyutorga **ko'rsatilmaydi** (faqat komissiya, ≥ 5 bo'lsa, tartibi aralashtirilgan).
- Public endpoint log'larida IP/UA/token yo'q (yo'l `:token` ga almashtiriladi — `safePath` ✅).
- Havola rejimida ovoz to'ldirish (T-T07) kriptografik oldi olinmaydi → komissiya tarqatadi (tyutor emas), `max_uses ≤ guruh hajmi`, qisqa oyna anomaliyasi; OAuth rejimi (Q-11) tavsiya etiladi.

### 7.7 HEMIS — o'zimizga DoS
HEMIS limitlari IP bo'yicha; bizning chiquvchi IP — bitta. Demak:
- Backend 10 rps → bizda 2 rps (20%) global, DB-da, barcha jarayonlar uchun (BRIEF 1).
- **Login xatolari**: HEMIS IP 10/10 daq — bu **barcha** tyutorlarimiz yig'indisi. Lokal per-login (5/15) va per-client-IP (8/10) limitlari **yig'indini cheklamaydi**. Talab: **global xato byudjeti** — 10 daqiqada ≤ 6 ta HEMIS'ga yetib borgan xato login (barcha mijozlar bo'yicha); oshsa tyutor login vaqtincha o'chadi ("HEMIS orqali kiring"), admin ogohlantiriladi. Shuningdek bitta login bo'yicha bir vaqtda faqat bitta HEMIS so'rovi (single-flight).
- **OAuth**: callback'lar soni global limitator orqali; soxta code bilan callback ham HEMIS'ga POST — start'da IP limiti + global OAuth bucket.
- CAPTCHA_REQUIRED → global circuit (tyutor login bucket'i ≥ 15 daq pauza).
- Monitoring: `hemis_request_log` dan "so'rov/daq", oxirgi 429; 429 → Telegram ogohlantirish.

### 7.8 Supply chain
Hozirgi holat: caret (`^`) diapazonlar + `package-lock.json`; `allowScripts` faqat esbuild. Talablar: `npm ci --ignore-scripts` (allowScripts bilan),
lockfile o'zgarishi alohida review, `npm audit --omit=dev` CI'da, yangi paket — direktor ruxsati (TEAM qoida 6), Docker base image digest bilan,
multi-stage build (prod image'da devDependencies yo'q), image'da `.env`/`.data`/`.git` yo'q (`.dockerignore`), SBOM ixtiyoriy.

### 7.9 AI xulosa
Standart **o'chiq** (`ai.summary`). Yoqilganda: kirish faqat agregat (fakultet/tyutor taxallusi "Tyutor-07"), k ≥ 5 bo'lmagan guruh agregatlari chiqarilmaydi;
sezgir toifalar (yetim, nogironlik, jinoyat/profilaktika) faqat umumiy son sifatida; kirish va chiqishda PII regex filtri (14 raqam, telefon `+998`, email);
AI matni oddiy matn sifatida render (Markdown/HTML yo'q); KPI/flag/risk qarorlariga ta'sir yo'q; provayder — lokalizatsiya talabiga mos (Q-14),
`ai.api_key` faqat `integration_secrets`; har chaqiriq `ai_summaries.input_hash` + token soni; soatiga ≤ 1 qo'lda yangilash.

---

## 8. Xavf reestri (top-15, qolgan xavf bo'yicha tartiblangan)

| # | Tahdid | Hozirgi xavf | Asosiy chora | Egasi | Qolgan |
|---|---|---|---|---|---|
| 1 | T-D01 HEMIS IP bloklanishi (login xatolari yig'indisi, retry bo'roni) | Kritik | global byudjet + atomar limit + `hemisFetch` | B2 | Past |
| 2 | T-I01 IDOR (dalil/fayl/talaba) | Kritik | `scopeWhere` har so'rovda + 404 testlari | B3 (B2 helper) | Past |
| 3 | T-I03 Talaba sezgir PII | Kritik | DTO minimal, `_enc`, geo shifrlash/qisqartirish | B1, B3 | Past |
| 4 | T-I05 HEMIS API token oqishi | Kritik | seal, `server-only`, sir qaytmaydi, Docker secret | B2, O1 | Past |
| 5 | T-S09 Tyutor parolini brute-force | Kritik | I-S01/I-S02 | B2 | Past |
| 6 | T-T07 So'rovnoma to'ldirish | Yuqori | OAuth rejimi, tarqatish komissiyada, anomaliya | B3, Q | **O'rta** |
| 7 | T-I08 So'rovnoma de-anonimizatsiyasi | Yuqori | ajratilgan yozish, qo'pol bucket | B3, B1 | O'rta |
| 8 | T-T01/T-E03 Self-review / manfaatlar to'qnashuvi | Yuqori | employee_id solishtirish, SoD | B2, B3 | O'rta (tashkiliy) |
| 9 | T-T04 Admin o'ziga rol | Yuqori | self-grant taqiq, 4-ko'z | B2 | Past |
| 10 | T-R02 Audit chetlab o'tish | Yuqori | yagona servis, DB append-only | B2, B3, O1 | Past |
| 11 | T-I09 AI'ga PII | Yuqori | flag o'chiq, agregat, filtr | B3 | O'rta (provayder) |
| 12 | T-E07 Polyglot/XSS fayl | Yuqori | qayta kodlash, sandbox CSP | B2, B3 | Past |
| 13 | T-T09 Soxta tashrif | Yuqori | anomaliya, HEMIS solishtirish | B3 | O'rta |
| 14 | T-I14 Dev noutbukda haqiqiy PII | Yuqori | mock-only, FileVault | Q, barcha | O'rta |
| 15 | T-T14 Supply chain | O'rta | lockfile, `npm ci`, digest | O1, Q | O'rta |

---

## 9. Qabul qilingan qoldiq xavflar (Q/direktor tasdig'i kerak)
1. DB superuser + WAL forenzikasi orqali so'rovnoma javobini taxminiy bog'lash (T-I08) — to'liq oldini olish uchun ikki alohida baza kerak; v1 da qabul qilinadi.
2. Havola/QR rejimida ovoz to'ldirish (T-T07) — tashkiliy nazorat bilan.
3. Klient geolokatsiyasi soxtalashtirilishi (T-T09) — tizim isbotlay olmaydi, faqat signal beradi.
4. Bir kafedradagi komissiya a'zosining manfaatlar to'qnashuvi — tizim faqat "o'zi"ni bloklaydi; buyruq bilan tayinlash (`basis_doc`).
5. `PII_HASH_KEY` sizsa PINFL xeshlari lug'at hujumiga ochiq (PINFL tuzilmasi entropiyani kamaytiradi) — kalit faqat prod sirida, rotatsiya rejasi.

## 10. Qayta ko'rib chiqish
Har sprint oxirida (S1) va quyidagilarda: yangi tashqi integratsiya, yangi rol/ruxsat, fayl turi, public endpoint, AI provayder tanlovi,
Docker/deploy o'zgarishi. Kod auditi — `AUDIT-CHECKLIST.md` bo'yicha (Sprint 1 yakuni: auth/OAuth; Sprint 2: KPI/upload; Sprint 3: so'rovnoma/AI/eksport).
