# Tyutor ERP — XAVFSIZLIK TALABLARI (OWASP ASVS 4.0.3, L2 asosida)

> Muallif: **S1** · Sana: 2026-12-10 · Manba: `THREAT-MODEL.md` (T-*), `ARCHITECTURE.md` (§), BRIEF "HEMIS rate-limit" qoidalari.
> Har talab **tekshiriladigan**: "Tekshirish" ustunida test turi (U — vitest unit, I — integratsiya PGlite + HEMIS mock :3299,
> E — Playwright e2e, G — grep/statik, R — kod review, M — qo'lda/deploy tekshiruvi). Grep naqshlari — `AUDIT-CHECKLIST.md`.
> **Egasi:** B1 (sxema/sync), B2 (auth/security/HEMIS client), B3 (servislar/API/jobs), F1/F2/F3 (frontend), O1 (deploy/ops — production
> Docker serveri; TEAM.md, D-53/D-68). Muhim: local'da Docker YO'Q — O1 talablari faqat prod serverda tekshiriladi.
> **Daraja:** M — majburiy (blocker, QA qabul qilmaydi), S — kuchli tavsiya (sprint ichida), T — tavsiya.

---

## 1. Arxitektura va konfiguratsiya (ASVS V1, V14)

| ID | Talab | ASVS | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|---|
| SR-CF-01 | Production'da start paytida majburiy env tekshiruvi (zod): `APP_ORIGIN` (https), `SECRET_BOX_KEY` ≥32, `PII_HASH_KEY` ≥32, `SURVEY_HMAC_KEY` ≥32, `HEMIS_UNIVERSITY_ID`, `UPLOAD_DIR`; yetishmasa jarayon **ishga tushmaydi** (web va worker) | 14.1.1 | M | U: env sxemasi testi; M: bo'sh env bilan konteyner start → exit≠0 | B2 |
| SR-CF-02 | "Prod" aniqlanishi faqat `NODE_ENV` ga tayanmaydi: worker (`tsx`) ham prod rejimini biladi; `plain:` secret-box faqat aniq `ALLOW_PLAIN_SECRETS=1` (dev/test) bilan | 14.1.3 | M | U: NODE_ENV yo'q + kalit yo'q → `seal()` xato | B2 |
| SR-CF-03 | Barcha server modullarida `import "server-only"`; `NEXT_PUBLIC_*` da sir yo'q | 14.3.3 | M | G: AC-SK-02, AC-SK-03 | B1, B2, B3 |
| SR-CF-04 | Debug/dev yo'llari (`/dev/*`, mock fixture sahifalari) prod build'da yo'q yoki 404 | 14.3.2 | M | E: prod build'da `/dev/x` → 404 | F2, F3 |
| SR-CF-05 | HEMIS so'rovlari faqat `src/server/hemis/*` orqali (ESLint `no-restricted-imports`/`no-restricted-syntax` `fetch` HEMIS hostlariga) | 1.14 | M | G: AC-HM-01 | B2 |

## 2. Autentifikatsiya (V2) va identity

| ID | Talab | ASVS | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|---|
| SR-AU-01 | Asosiy kirish — HEMIS OAuth; tyutor login/parol — zaxira; parol hech qayerda saqlanmaydi/loglanmaydi/audit'ga tushmaydi | 2.1, 7.1.1 | M | I: login so'rovi → DB/log'da parol yo'q (grep test dump) | B2 |
| SR-AU-02 | Xato login javobi bir xil (`INVALID_CREDENTIALS`), foydalanuvchi mavjudligini oshkor qilmaydi | 2.2.1 | M | I: noto'g'ri login vs noto'g'ri parol — bir xil javob | B2 |
| SR-AU-03 | `pending`/`blocked` foydalanuvchi hech qanday ruxsatli amal bajarmaydi (`requireUser`) | 4.1.3 | M | U: pending → FORBIDDEN; blocked → sessiya o'chadi | B2 |
| SR-AU-04 | Xato xabarlari HEMIS xom javobini ko'rsatmaydi (§4.6 enum) | 7.4.1 | M | I: mock HEMIS 500 + matn → javobda matn yo'q | B2 |
| SR-AU-05 | Favqulodda login: `EMERGENCY_LOGIN_ENABLED≠1` → 404; scrypt (N≥2^15); lockout; sessiya 2 soat; `ADMIN_IP_ALLOWLIST`; birinchi kirishda parol almashtirish; har kirish audit + ogohlantirish | 2.2, 2.4.3 | M | I: flag yo'q → 404; 6 xato → LOCKED | B2 |
| SR-ID-01 | Identity faqat `user_identities(provider, external_id)` bo'yicha; email/login/F.I.O bo'yicha bog'lash **taqiqlangan**; `items[0]` taqiqlangan | 2.5 | M | U/I: ikki xodim bir xil email → ikkalasi ham avtomatik bog'lanmaydi; G: AC-ID-01 | B2 |
| SR-ID-02 | `university_id === HEMIS_UNIVERSITY_ID`, `type` portalga mos, aks holda `foreign` | 2.5 | M | I: mock boshqa university_id → `/login?error=foreign` | B2 |
| SR-ID-03 | OAuth orqali kirgan noma'lum xodim → `pending`, **rollarsiz**; avtomatik rol yo'q | 4.1.3 | M | I | B2 |
| SR-ID-04 | Yagona avtomatik rol `tutor` (`source=hemis_tutor`, scope `self`), guruhlar bo'shasa `valid_to` bilan yopiladi | 4.1.3 | M | I | B2 |
| SR-ID-05 | Bitta jismoniy shaxs = bitta `users` (employee_id UNIQUE); ikkinchi identity faqat admin tasdig'i bilan **mavjud** userga qo'shiladi (yangi user yaratilmaydi) | 2.5 | M | I: OAuth + tutor_api bir employee → bitta user | B2 |
| SR-ID-06 | Lokal (favqulodda) loginlar HEMIS login nom fazosi bilan to'qnashmaydi (prefiks yoki alohida ustun); HEMIS `login` bo'yicha mavjud lokal userga kirish mumkin emas | 2.5 | M | I: HEMIS login = superadmin login → bog'lanmaydi | B2 |

## 3. OAuth (V2, V3, V51 — OAuth cheat sheet)

| ID | Talab | ASVS | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|---|
| SR-OA-01 | `state` ≥ 32 bayt CSPRNG; sealed `te_oauth` cookie (httpOnly, Secure, SameSite=Lax, Path=`/api/auth/hemis`, Max-Age 600); `timingSafeEqual` | 3.5, 2.9 | M | U/I: state yo'q/noto'g'ri/eskirgan → `/login?error=state` | B2 |
| SR-OA-02 | PKCE S256 har doim (`code_verifier` 43–128 belgi); verifier faqat sealed cookie'da | 51.2 | M | U: authorize URL'da `code_challenge_method=S256` | B2 |
| SR-OA-03 | `redirect_uri` = `${APP_ORIGIN}/api/auth/hemis/${portal}/callback`; `Host`/`X-Forwarded-Host` ishlatilmaydi | 51.1 | M | U: soxta Host bilan start → redirect_uri o'zgarmaydi; G: AC-OA-03 | B2 |
| SR-OA-04 | Portal yo'ldan va cookie'dan teng; har portal alohida client/secret | 51 | M | I: employee cookie + student callback → rad | B2 |
| SR-OA-05 | Callback cookie'ni birinchi navbatda o'chiradi (bir martalik); takroriy callback rad | 3.5 | M | I: bir xil callback 2 marta → 2-si `state` xato | B2 |
| SR-OA-06 | Token almashish: form-urlencoded, timeout 8 s, retry yo'q, `res.ok` + content-type tekshiruvi, zod; access token saqlanmaydi/loglanmaydi; callback javobi `Referrer-Policy: no-referrer`, `Cache-Control: no-store` | 51.3 | M | I + G: AC-OA-05 | B2 |
| SR-OA-07 | `next` start'da **va** callback'da `safeNextPath` dan o'tadi | 5.1.5 | M | U: `//evil`, `/\evil`, `%2F%2Fevil`, `/%5Cevil`, `javascript:`, `https://evil`, `/.//evil`, `\t` → fallback | B2 |

## 4. Sessiya (V3)

| ID | Talab | ASVS | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|---|
| SR-SE-01 | Token 32 bayt CSPRNG, DB'da faqat sha256 | 3.2.2 | M | U ✅ (mavjud kod) — test yozilsin | B2 |
| SR-SE-02 | Login'da rotatsiya (eski sessiya o'chadi); server yaratmagan token qabul qilinmaydi | 3.2.1 | M | U: oldingi cookie bilan login → eski token yaroqsiz | B2 |
| SR-SE-03 | Cookie: httpOnly, Secure (dev 127.0.0.1 dan tashqari), SameSite=Lax, Path=/, prod `__Host-` | 3.4.1–3.4.5 | M | U ✅; M: prod `Set-Cookie` sarlavhasi | B2, O1 |
| SR-SE-04 | Idle 8 soat, mutlaq 7 kun, local 2 soat; server tomonda tekshiriladi | 3.3.1, 3.3.2 | M | U: vaqtni siljitib | B2 |
| SR-SE-05 | Logout — POST + Origin; DB'dan o'chirish + cookie tozalash; tyutor HEMIS tokeni best-effort revoke | 3.3.1 | M | I | B2 |
| SR-SE-06 | Rol/status o'zgarsa `revokeAllUserSessions` (+ `sessions_version`) — `users`/`roles` servislari chaqiradi | 3.3.3 | M | I: rol olib tashlandi → keyingi so'rov 401/403 | B2, B3 |
| SR-SE-07 | Token URL/log/audit/javob/localStorage'da hech qachon yo'q | 3.1.1 | M | G: AC-SE-01..03 | B2, F1 |
| SR-SE-08 | Auth javoblari `Cache-Control: no-store` | 3.? / 8.2.1 | M | I | B2 |

## 5. Kirish nazorati, scope, IDOR (V4)

| ID | Talab | ASVS | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|---|
| SR-AZ-01 | Har servis funksiyasi: `requirePermission` → `scopeWhere`/`assertInScope` → zod → mantiq → audit (ENG-STANDARDS §4) | 4.1.1 | M | R + G: AC-AZ-01; I: har endpoint uchun ruxsatsiz rol → 403/404 | B3 |
| SR-AZ-02 | Scope **obyektning o'zidan** (DB'dagi `faculty_id`/`tutor_id`), so'rov parametridan emas; filter scope bilan AND | 4.2.1 | M | I: dekan A `filter[facultyId]=B` → bo'sh | B3 |
| SR-AZ-03 | Scope tashqarisidagi obyekt → **404** (403 emas) | 4.2.1 | M | I: har `/:id` endpoint uchun "boshqa tyutor/fakultet" testi | B3 |
| SR-AZ-04 | Bilvosita obyektlar zanjir orqali: `files`→evidence→submission→tutor; `report_files`→`requested_by`+scope; talaba → **amaldagi** `tutor_students` (tarixiy biriktirish PII ochmaydi) | 4.2.1 | M | I: tyutor B faylini tyutor A so'raydi → 404 | B3 |
| SR-AZ-05 | Ro'yxat/agregat/CSV/dashboard/qidiruv ham `scopeWhere` dan o'tadi (faqat `/:id` emas) | 4.2.1 | M | I: dean'ning dashboard agregati faqat o'z fakulteti | B3 |
| SR-AZ-06 | `canAssignRole`: o'ziga rol berish taqiqlangan; `admin`/`commission_chair` rolini faqat superadmin beradi (yoki 4-ko'z) | 4.1.3 | M | U | B2 |
| SR-AZ-07 | `loadGrants` `ROLE_SCOPES` ga mos kelmagan qatorni e'tiborsiz qoldiradi (fail-closed) + DB CHECK (rol↔scope) | 4.1.5 | M | U: `dean`+`global` qatori → ruxsat yo'q | B2 (+B1 migratsiya) |
| SR-AZ-08 | Ruxsat/rol o'zgarishlari audit (`role.grant`, `role.revoke`, kim, `basis_doc`) | 7.2.2 | M | I | B2 |
| SR-AZ-09 | Middleware faqat UX; himoya servisda. Sessiyasiz servis chaqiruvi (middleware chetlab) → 401 | 4.1.1 | M | I: route handlerni middleware'siz chaqirish testi | B2, B3 |

## 6. KPI yaxlitligi (biznes mantiq, V11)

| ID | Talab | ASVS | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|---|
| SR-KPI-01 | Reviewer faqat o'z bloki (`kpi_blocks.evaluator_role`) va scope ichida | 4.1.3 | M | I | B3 |
| SR-KPI-02 | Self-review taqiqi **employee_id** (jismoniy shaxs) bo'yicha, user_id emas | 11.1.? / 4.1.3 | M | U: bir employee'ga ikki user → `canReviewSubmission` false | B2, B3 |
| SR-KPI-03 | Flag taklif qiluvchi ≠ tasdiqlovchi; tasdiq faqat `commission_chair` | 11.1.? | M | I | B3 |
| SR-KPI-04 | Ustama qo'yuvchi (`approved_by`) ≠ ustama oluvchi tyutor | 11.1 | M | I | B3 |
| SR-KPI-05 | `kpi_results`/`kpi_scores` faqat dvigatel job'i yozadi; API'da to'g'ridan-to'g'ri yozish endpointi yo'q | 11.1.1 | M | G: AC-KPI-01 | B3 |
| SR-KPI-06 | `score ∈ [0, criterion.max]`, `approved_quantity ≥ 0` — servis + DB CHECK | 11.1.? / 5.1.4 | M | U/I: max+1 → 400 | B3, B1 |
| SR-KPI-07 | `kpi_reviews`, `kpi_submission_events` — faqat INSERT (UPDATE/DELETE yo'q: kod + DB triggeri/REVOKE) | 7.? | M | G: AC-KPI-02; I: UPDATE → xato | B3, B1 |
| SR-KPI-08 | Tahrirlarda `version` majburiy (409) | 11.1.? | M | I: parallel `take` → bittasi 409 | B3 |
| SR-KPI-09 | Holat o'tishlari faqat §8.1 mashinasi orqali (`INVALID_TRANSITION`) | 11.1.1 | M | U: barcha (holat × amal) jadvali | B3 |
| SR-KPI-10 | Tyutor faqat `draft/returned` + davr `open` da tahrirlaydi; `review`da faqat returned; `closed` — hech kim (reopen'dan tashqari) | 11.1 | M | U/I | B3 |
| SR-KPI-11 | Rad/qaytarishda izoh majburiy; reopen sababi majburiy | 11.1 | M | U | B3 |
| SR-KPI-12 | Nashr qilingan model versiyasi o'zgarmaydi (servis + DB triggeri); natijada `model_hash`, `input_hash`, `engine_version` | 11.1 | M | I: published versiyaga PATCH → 403/409 | B3, B1 |
| SR-KPI-13 | Weight set / model versiya — `doc_number`+`doc_date` majburiy; joriy `open` davrga qo'yish taqiqlangan | 11.1 | M | I | B3 |
| SR-KPI-14 | Davr qayta ochilsa natija diff (`kpi_result_diffs`) va audit | 7.2 | M | I | B3 |
| SR-KPI-15 | `incentives.percent ≤ bonus_cap_pct` (DB CHECK + servis) | 11.1 | M | I | B1, B3 |
| SR-KPI-16 | Anomaliya signallari: reviewer–tyutor juftligida doimiy max ball, SLA oxirida ommaviy approve, ish vaqtidan tashqari baholash — warning (ballni o'zgartirmaydi) | 11.1.? | S | U | B3 |

## 7. Kirish validatsiyasi va inyeksiya (V5)

| ID | Talab | ASVS | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|---|
| SR-IN-01 | SQL faqat Drizzle builder / parametrli `sql\``; `sql.raw` va satr yopishtirish taqiqlangan | 5.3.4 | M | G: AC-IN-01 | B1, B2, B3 |
| SR-IN-02 | `sort`/`filter` maydonlari whitelist | 5.1.3 | M | U | B3 |
| SR-IN-03 | Barcha kirish zod `.strict()` (ortiqcha maydon rad) — `role`, `status`, `tutorId`, `facultyId`, `reviewerId` body'dan olinmaydi | 5.1.2 | M | U/G: AC-IN-03 | B3 |
| SR-IN-04 | JSON ≤ 64 KB, `size ≤ 200`, `q` ≤ 100 belgi | 13.? | M | U ✅ (`readBytesLimited`) | B3 |
| SR-IN-05 | Regex'lar chiziqli (ReDoS yo'q), kirish uzunligi oldindan cheklangan | 5.1.? | S | R | barcha |
| SR-VI-01 | Tashrif: `visited_at` davr ichida va kelajakda emas; geo diapazon; `geo_accuracy_m` saqlanadi | 5.1.4 | M | U | B3 |
| SR-VI-02 | `visit_burst`, `visit_outside_period` anomaliyalari | 11.1 | S | U | B3 |
| SR-VI-03 | Tashrif tahriri cheklangan (`editable` oynasi), har o'zgarish audit | 7.2 | M | I | B3 |

## 8. XSS va brauzer himoyasi (V5.3, V14.4, V50)

| ID | Talab | ASVS | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|---|
| SR-XS-01 | `dangerouslySetInnerHTML` taqiqlangan (ESLint `react/no-danger` error) | 5.3.3 | M | G: AC-XS-01 | F1, F2, F3 |
| SR-XS-02 | Foydalanuvchi URL'lari (`kpi_evidence_items.url`, rasm `image_url`) faqat `https?:` — `javascript:`/`data:` rad (server + render) | 5.1.4 | M | U | B3, F3 |
| SR-XS-03 | AI matni, HEMIS ismlari, izohlar — oddiy matn (Markdown/HTML render yo'q) | 5.3.3 | M | R | F2, F3 |
| SR-XS-04 | `eval`, `new Function`, `innerHTML` taqiqlangan | 5.2.4 | M | G: AC-XS-02 | barcha |
| SR-XS-05 | Theme/til uchun inline skript faqat CSP nonce bilan | 14.4 | M | E: CSP buzilish konsolda yo'q | F1, B2 |
| SR-HD-01 | CSP: `default-src 'self'; script-src 'self' 'nonce-…' 'strict-dynamic'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://hemis.nspi.uz https://student.nspi.uz` | 14.4.3 | M | E/M: sarlavha | B2 |
| SR-HD-02 | HSTS (prod, max-age ≥ 1 yil), `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy geolocation=(self)` | 14.4 | M | M ✅ qisman (`middleware.ts`, `next.config.ts`) | B2, O1 |
| SR-HD-03 | `poweredByHeader: false`; server versiyasi oshkor qilinmaydi (nginx `server_tokens off`) | 14.3.3 | M | M | B2 ✅, O1 |
| SR-HD-04 | CORS: hech qanday `Access-Control-Allow-Origin: *` | 14.5.3 | M | G: AC-HD-01 | B2, B3 |
| SR-HD-05 | API javoblari `Cache-Control: no-store, private` | 8.2.1 | M | I ✅ (`route()`) | B3 |
| SR-CS-01 | `/api/**` mutatsiyalarida Origin (yo'q bo'lsa Referer) = `APP_ORIGIN` | 4.2.2 | M | U ✅ (`ip.ts`, `handler.ts`) — testlar | B2, B3 |
| SR-CS-02 | `next.config.ts` `experimental.serverActions.allowedOrigins = [APP_ORIGIN host]` | 4.2.2 | M | G: AC-CS-02 | B2 |
| SR-CS-03 | GET holatni o'zgartirmaydi | 4.2.2 | M | R + G: AC-CS-03 | B3 |
| SR-CS-04 | Public so'rovnoma POST ham Origin tekshiruvidan o'tadi | 4.2.2 | M | I | B3 |

## 9. Sirlar va kriptografiya (V6, V14)

| ID | Talab | ASVS | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|---|
| SR-SK-01 | Sirlar repoga/board'ga/testga/logga yozilmaydi; `.env*` gitignore (`.env.example` faqat nomlar) | 6.4.1, 14.3 | M | G: AC-SK-01 (gitleaks-uslubi grep) | barcha |
| SR-SK-02 | `integration_secrets` — AES-256-GCM `seal()` (aad = maydon), API hech qachon qiymat qaytarmaydi (`{configured, hint, source, updatedAt, lastCheck}`) | 6.2, 6.4 | M | I: GET integrations → sir yo'q; G: AC-SK-04 | B2 |
| SR-SK-03 | Tyutor HEMIS tokenlari `seal()` (aad `tutor_token:<userId>`) | 6.4.1 | M | U ✅ | B2 |
| SR-SK-04 | Kalit rotatsiyasi: `SECRET_BOX_KEY_PREVIOUS` + `secrets:rewrap`; rotatsiya runbook | 6.4.2 | S | I | B2, O1 |
| SR-SK-05 | Kriptografik tasodif faqat `crypto.randomBytes`/`randomUUID` (`Math.random` taqiq — xavfsizlik kontekstida) | 6.3.1 | M | G: AC-SK-05 | barcha |
| SR-SK-06 | Integratsiya "test" endpointi xatoda sirni yoki HEMIS javob tanasini qaytarmaydi; base URL'lar DB orqali o'zgartirilmaydi (faqat env), host allowlist | 6.4, 10.? | M | I | B2 |
| SR-SK-07 | `HEMIS_API_TOKEN` (API User) — eng kam HEMIS ruxsatlari (faqat kerakli `/v1/data/*` o'qish) — HEMIS admin bilan kelishiladi | 1.4 | S | M | B2, Q |
| SR-SK-08 | Prod sirlari Docker image qatlamida yo'q; env-file `0600` root yoki Docker secrets; `docker inspect`da ko'rinishi minimallashtirilgan | 14.1.? | M | M: `docker history`, `docker image inspect` | O1 |

## 10. Shaxsga doir ma'lumotlar (V8)

| ID | Talab | ASVS | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|---|
| SR-PII-01 | `passport_*` hech qayerda (zod sxemalarida yo'q); PINFL faqat `HMAC` | 8.3.? | M | G: AC-PII-01 | B1, B2 |
| SR-PII-02 | Telefon, ota-ona telefoni, manzil — `*_enc` (seal); **geo_lat/lng (talaba uyi)** ham shifrlanadi yoki 2 xonagacha qisqartiriladi | 8.3.? | M | I/G: AC-PII-02 | B1 |
| SR-PII-03 | Sezgir maydonlar (kontakt, manzil, geo, ijtimoiy toifa, nogironlik, yetimlik, ishlash) faqat `students.read_sensitive` bilan DTO'ga kiradi | 8.3.1 | M | I: leadership javobida yo'q | B3 |
| SR-PII-04 | Sezgir ko'rish audit (`student.contact.view`), ommaviy ko'rish (≥ 50/soat) — anomaliya | 8.3.? | M | I | B3 |
| SR-PII-05 | Tug'ilgan sana — faqat yil; rasm — HEMIS URL (proksi qilinmaydi) | 8.3 | M | R | B1 |
| SR-PII-06 | Saqlash muddati: dalil fayllari (Q-12), report_files 30 kun, sessiyalar, rate_limit_hits, `hemis_request_log` (90 kun) — cleanup job | 8.3.8 | S | I | B3 |
| SR-PII-07 | `sync_errors.payload_excerpt` PII'siz (whitelist maydonlar) | 8.3.? | M | U | B1 |

## 11. Log va audit (V7)

| ID | Talab | ASVS | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|---|
| SR-LG-01 | Strukturali JSON log: vaqt, daraja, request_id, modul, hodisa — token/parol/PINFL/telefon yo'q | 7.1.1 | M | U ✅ (`redactSecrets`) + G: AC-LG-01 | barcha |
| SR-LG-02 | HEMIS so'rov jurnali: metod, `sanitizeEndpoint`, status, ms — sarlavha/tana yo'q | 7.1.1 | M | U ✅ (`sanitizeEndpoint`) | B2 |
| SR-LG-03 | `X-Request-Id` faqat xavfsiz belgilar | 7.3.1 | M | U ✅ | B2, B3 |
| SR-AL-01 | Majburiy audit hodisalari (§12): auth (login/logout/xato/lockout), rol, KPI model/davr/og'irlik, baholash, flag, ustama, integratsiya siri, sync, eksport, talaba kontaktini ko'rish | 7.2.1, 7.2.2 | M | I: har hodisa uchun test | B2 (helper), B3 |
| SR-AL-02 | Eksport hodisasi: kim, qaysi hisobot, filter, qator soni | 7.2 | M | I | B3 |
| SR-AL-03 | Audit yozuvi: actor, rollar, IP, UA, request_id, before/after (redact) | 7.1.2 | M | U | B2 |
| SR-AL-04 | `audit_log` append-only **DB darajasida** (app roli: INSERT/SELECT; UPDATE/DELETE → trigger xato) | 7.3.3 | M | I: UPDATE → xato | B2, B1, O1 |
| SR-AL-05 | Server Action va REST bir xil servis funksiyasini chaqiradi (audit bir joyda) | 7.2 | M | R + G: AC-AL-02 | B3, F1–F3 |
| SR-AL-06 | Worker/CLI/seed o'zgarishlari ham audit (`actor_label='system:<job>'`) | 7.2 | M | I | B3, B1 |
| SR-AL-07 | Audit va biznes yozuvi bitta tranzaksiyada (yoki outbox) — biri yozilib, ikkinchisi tushib qolmaydi | 7.2 | S | I | B2, B3 |
| SR-AL-08 | `redact()` PII maydonlarini ham yashiradi: `phone`, `address`, `geo_*`, `parent_*`, `disability*`, `orphan*`, `social_category*` | 7.1.1 | M | U | B2 |

## 12. Rate-limit va HEMIS himoyasi (V11, V12 — DoS)

| ID | Talab | ASVS | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|---|
| SR-RL-01 | Rate-limit **atomar** (tekshirish + yozish bitta tranzaksiyada `pg_advisory_xact_lock(hash(key))` yoki `INSERT … SELECT … WHERE count < max`) | 11.1.4 | M | U: 50 parallel `hitRateLimit` → aniq `max` muvaffaqiyat | B2 |
| SR-RL-02 | Tyutor login: urinish HEMIS'ga yuborilishidan **oldin** "kutilayotgan xato" sifatida hisoblanadi (muvaffaqiyatda o'chiriladi); bitta login bo'yicha single-flight | 2.2.1 | M | U: 20 parallel xato login → HEMIS mock ≤ 5 chaqiriq | B2 |
| SR-RL-03 | Login 5 xato/15 daq, client-IP 8 xato/10 daq → HEMIS'ga yuborilmaydi; `Retry-After` | 2.2.1 | M | U | B2 |
| SR-RL-04 | **Global** xato-login byudjeti: barcha mijozlar bo'yicha HEMIS'ga yetgan xato loginlar ≤ 6 / 10 daq; oshsa tyutor login vaqtincha o'chadi (`HEMIS_CAPTCHA`-uslubi javob, OAuth tavsiyasi), admin ogohlantiriladi | 11.1.4 | M | U: 7-xato → HEMIS chaqirilmaydi | B2 |
| SR-RL-05 | `CAPTCHA_REQUIRED` → tyutor-login bucket'i ≥ 15 daq global pauza; xato login hech qachon avtomatik qayta yuborilmaydi | 11.1.4 | M | U | B2 |
| SR-RL-06 | Mijoz IP: prod'da `TRUST_PROXY=1` majburiy (start tekshiruvi), proksi XFF ni **qayta yozadi**; ilova porti tashqariga ochilmagan | 11.? | M | U + M: `curl -H 'X-Forwarded-For: 1.2.3.4'` → audit IP o'zgarmaydi | B2, O1 |
| SR-RL-07 | Umumiy: 600/daq/sessiya; yuklash 60/soat; eksport 20/soat; AI refresh 1/soat; OAuth start/callback 30/5 daq/IP; public so'rovnoma (token+IP) | 11.1.4 | M | I | B2, B3 |
| SR-RL-08 | `rate_limit_hits` tozalash (cleanup job) | 11.? | M | I | B3 |
| SR-HM-01 | HEMIS hostlari allowlist (env: `HEMIS_*_URL`), faqat https (dev mock `HEMIS_ALLOW_HTTP=1`); redirect'lar kuzatilmaydi (`redirect: "manual"`) — token boshqa hostga ketmaydi | 12.6.1 (SSRF) | M | U: base_url `https://evil` → xato; mock 302 → kuzatilmaydi | B2 |
| SR-HM-02 | Yagona `hemisFetch`; limitator jarayonlararo (DB), `HEMIS_MAX_RPS=2`, `HEMIS_MAX_CONCURRENCY=1` | 11.1.4 | M | U (BRIEF 9): 50 parallel → soniyasiga ≤ 2 | B2 |
| SR-HM-03 | 429 → `Retry-After` yoki ≥ 60 s global pauza; backoff 1→16 s, ≤ 5, jitter; 4xx retry yo'q; POST retry yo'q | 11.1.4 | M | U/I (mock 429) | B2 |
| SR-HM-04 | Circuit breaker: 1 daq 10 ta 5xx/timeout → 60 s pauza | 11.1.4 | M | U | B2 |
| SR-HM-05 | Sahifalar/servislar so'rov paytida HEMIS'ni chaqirmaydi (OAuth callback, tyutor login, tyutorning aniq amali bundan mustasno) | 11.1.4 | M | G: AC-HM-02 | B3, F1–F3 |
| SR-HM-06 | Sync: inkremental, `limit ≤ 200`, bitta resursga bitta run (dedupe + advisory lock), to'liq sync faqat tunda/admin | 11.1.4 | M | I | B1 |
| SR-HM-07 | HEMIS javobi: `res.ok`, content-type JSON, ≤ 20 MB, envelope, zod (strip); `ok:false` ham xato | 5.1, 12.? | M | U | B2 |
| SR-HM-08 | `tutor_pin`/PINFL faqat xotirada; so'rov URL'i log'da tozalangan | 8.3 | M | U | B1, B2 |
| SR-HM-09 | `sync_conflicts`: 0 yoki > 1 moslik — avtomatik bog'lanmaydi | 11.1 | M | U | B1 |

## 13. Fayl yuklash (V12)

| ID | Talab | ASVS | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|---|
| SR-UP-01 | Allowlist PDF/JPEG/PNG/WebP/DOCX/XLSX — magic bytes + kengaytma + MIME mos; SVG/HTML/XML/EXE rad | 12.1.1, 12.2.1 | M | U: har tur uchun fikstura (polyglot GIFAR, PDF+HTML, PNG+ZIP) | B2 |
| SR-UP-02 | `UPLOAD_MAX_BYTES` 10 MB oqim davomida (to'liq o'qishdan oldin) cheklanadi; ≤ 10 fayl/dalil | 12.1.1 | M | U | B2, B3 |
| SR-UP-03 | ZIP konteynerlar (DOCX/XLSX/ZIP): yozuvlar ≤ 1000, ochilgan jami ≤ 100 MB, nisbat ≤ 100:1, ichma-ich arxiv yo'q, `..`/absolyut yo'l yo'q | 12.1.2 | M | U: zip bomb fikstura | B2 |
| SR-UP-04 | Rasm piksellari ≤ 40 MP (decompression bomb) | 12.1.? | M | U | B2 |
| SR-UP-05 | Rasmlar qayta kodlanadi — EXIF/GPS/XMP olib tashlanadi | 12.? / 8.3 | M | U: GPS EXIF'li JPEG → chiqishda GPS yo'q | B2 |
| SR-UP-06 | DOCX/XLSX `vbaProject.bin`/makros → rad; PDF `/JavaScript`, `/JS`, `/Launch`, `/EmbeddedFile` → rad yoki karantin | 12.? | M | U | B2 |
| SR-UP-07 | Saqlash: `UPLOAD_DIR` (public'dan tashqari), uuid nom, asl nom faqat DB'da (sanitize), volume `noexec` | 12.3.1, 12.4.1 | M | U + M | B2, O1 |
| SR-UP-08 | Berish faqat `/api/v1/files/:id`: scope (SR-AZ-04), `attachment`, `nosniff`, `CSP: sandbox; default-src 'none'`, `CORP: same-origin`, aniqlangan MIME | 12.5.?, 14.4 | M | I | B3 |
| SR-UP-09 | `scan_status` — ClamAV bo'lsa `clean` bo'lmaguncha boshqalarga berilmaydi; yo'q bo'lsa `skipped` va UI'da belgi | 12.4.2 | S | I | B2, B3 |
| SR-UP-10 | `sha256` dublikat → `evidence_duplicate_file` anomaliyasi | 11.1 | S | U | B3 |

## 14. Anonim so'rovnoma

| ID | Talab | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|
| SR-SV-01 | Havola tokeni ≥ 128 bit, DB'da faqat xesh, `expires_at`, `max_uses ≤ guruh hajmi` | M | U | B3 |
| SR-SV-02 | `te_survey` cookie: HMAC imzo, 30 daq, httpOnly, Secure; ichida student id **ochiq** emas (faqat `voter_key_hash`) | M | U | B2 |
| SR-SV-03 | Public endpoint rate-limit (token + IP) | M | I | B3 |
| SR-SV-04 | OAuth rejimida bitta talaba = bitta ballot (`UNIQUE(survey_id, voter_key_hash)`) | M | I | B3 |
| SR-SV-05 | Havolani komissiya/admin tarqatadi; tyutor UI'da havola/QR ko'rinmaydi | M | E | F3, B3 |
| SR-SV-06 | Qisqa oynada (masalan 10 daq) javoblarning > 50% — anomaliya `survey_burst` | S | U | B3 |
| SR-SV-07 | `respondents < min_responses (5)` yoki `< min_share` → `missing` (ball yo'q), natija ko'rsatilmaydi | M | U | B3 |
| SR-SV-08 | `survey_responses` da `ballot_id`, `created_at`, IP, UA, user_id yo'q | M | G: AC-SV-01 | B1 |
| SR-SV-09 | `bucket_date` — hafta/davr darajasida (ballot `voted_on` dan qo'polroq) | M | U | B1, B3 |
| SR-SV-10 | Javob yozuvi ballot tranzaksiyasidan ajratilgan (navbat + aralashtirish yoki tasodifiy kechikish) — jismoniy tartib bo'yicha bog'lash qiyinlashtiriladi | S | R | B3 |
| SR-SV-11 | Erkin matnli javoblar tyutorga ko'rsatilmaydi; komissiyaga — faqat ≥ 5 bo'lsa, aralashtirilgan tartibda | M | I | B3, F3 |
| SR-SV-12 | So'rovnoma javoblari audit'ga, logga, AI'ga yozilmaydi | M | G: AC-SV-02 | B3 |
| SR-SV-13 | Public yo'l log'larida token `:token` ga almashtiriladi | M | U ✅ (`safePath`) | B3 |
| SR-SV-14 | Natijalar faqat agregat (o'rtacha, son) — individual javob API'da yo'q | M | I | B3 |

## 15. AI xulosa, eksport, xatolar

| ID | Talab | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|
| SR-AI-01 | `ai.summary` standart o'chiq; yoqish — superadmin + audit | M | I | B3 |
| SR-AI-02 | Kirish faqat agregat; tyutorlar taxallus; F.I.O, telefon, manzil, PINFL, talaba ID yo'q | M | U: prompt builder snapshot testi | B3 |
| SR-AI-03 | k-anonimlik: < 5 kishilik guruh agregati kirishga qo'shilmaydi | M | U | B3 |
| SR-AI-04 | Kirish va chiqishda PII regex filtri (14 raqam, `+998…`, email) | M | U | B3 |
| SR-AI-05 | AI chiqishi oddiy matn; KPI/flag/risk qarorlariga ta'sir yo'q; "AI" yorlig'i | M | R | B3, F2 |
| SR-AI-06 | Provayder lokalizatsiya talabiga mos (Q-14) — tasdiqlanmaguncha flag yoqilmaydi | M | M | Q, B3 |
| SR-AI-07 | Prompt injection: HEMIS matn maydonlari promptga kiritilmaydi (faqat raqamlar/kodlar) | M | U | B3 |
| SR-EX-01 | Eksport scope bilan, sezgir ustunlar faqat `read_sensitive` bilan | M | I | B3 |
| SR-EX-02 | CSV/Excel formula injection: `= + - @ \t \r` bilan boshlangan qiymatlar `'` bilan | M | U | B3 |
| SR-EX-03 | `report_files` yuklab olish faqat so'rovchi (yoki scope'li admin), 30 kun | M | I | B3 |
| SR-EX-04 | Eksport 20/soat, audit (SR-AL-02) | M | I | B3 |
| SR-EX-05 | PDF/Excel render tashqi resurs yuklamaydi (SSRF/XXE yo'q) | M | R | B3 |
| SR-ER-01 | Javobda stack/SQL/HEMIS xom xabari yo'q | M | U ✅ (`coerceAppError`) | B3 |
| SR-ER-02 | 500 — umumiy xabar + `requestId`; tafsilot faqat server logida (redact) | M | U ✅ | B3 |
| SR-ER-03 | Duck-typed xatolar (`code` bizning lug'atda) xabari mijozga chiqadi — ichki modullar xabarlarida PII/sir bo'lmasligi | S | R | B2, B3 |

## 16. Ta'minot zanjiri (V14.2)

| ID | Talab | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|
| SR-SC-01 | `package-lock.json` majburiy; o'rnatish faqat `npm ci` (CI va Docker) | M | M | O1 |
| SR-SC-02 | Lifecycle skriptlar faqat `allowScripts` ro'yxatidagilar (`--ignore-scripts` + allowlist) | M | M | O1 |
| SR-SC-03 | Yangi bog'liqlik — direktor ruxsati (TEAM qoida 6), PR'da sabab; typosquat tekshiruvi | M | R | Q |
| SR-SC-04 | `npm audit --omit=dev` (high/critical = blocker) har relizda | M | M | O1 |
| SR-SC-05 | Docker base image digest (`node:22-alpine@sha256:…`), multi-stage, prod image'da devDeps yo'q | M | M | O1 |
| SR-SC-06 | `.dockerignore`: `.env*`, `.data/`, `.git/`, `uploads/`, `tests/`, `node_modules` | M | M | O1 |
| SR-SC-07 | Next.js va kritik paketlar xavfsizlik yangilanishlari ≤ 7 kun ichida | S | M | Q, O1 |

## 17. Deploy / Ops — production Docker serveri (O1)

| ID | Talab | Daraja | Tekshirish | Egasi |
|---|---|---|---|---|
| SR-OPS-01 | Konteyner non-root (`USER node`), `read_only: true` rootfs (+ `tmpfs /tmp`), `cap_drop: [ALL]`, `no-new-privileges` | M | M: `docker inspect` | O1 |
| SR-OPS-02 | `docker.sock` mount yo'q, `--privileged` yo'q | M | M | O1 |
| SR-OPS-03 | Postgres porti tashqariga ochilmagan (faqat ichki tarmoq); app DB roli superuser emas, migratsiya roli alohida | M | M: `ss -lntp`, `\du` | O1, B1 |
| SR-OPS-04 | Ilova porti faqat `127.0.0.1:3200` yoki ichki Docker tarmoq; tashqariga faqat nginx 443 | M | M: tashqi port skani | O1 |
| SR-OPS-05 | nginx: TLS 1.2+, HSTS, `X-Forwarded-For $remote_addr` (qayta yozish), `client_max_body_size 12m` (`UPLOAD_MAX_BYTES` 10 MB + multipart, D-67), OAuth callback query access log'da yozilmaydi | M | M | O1 |
| SR-OPS-06 | Worker va web bitta `Dockerfile` va bitta commit/`IMAGE_TAG` dan (target `app` / `tools`, D-67), alohida konteyner; worker'da tashqi port yo'q | M | M | O1 |
| SR-OPS-07 | `UPLOAD_DIR` volume `noexec,nosuid,nodev`; zaxira bilan | M | M | O1 |
| SR-OPS-08 | DB va `UPLOAD_DIR` zaxirasi shifrlangan (age/gpg), server ichida (lokalizatsiya), tiklash har chorak sinovdan o'tadi | M | M | O1 |
| SR-OPS-09 | Xost: avtomatik xavfsizlik yangilanishlari, SSH faqat kalit, firewall (22 cheklangan, 80/443) | M | M | O1 |
| SR-OPS-10 | Dev (Docker yo'q, PGlite): faqat HEMIS mock :3299 va sintetik demo seed; haqiqiy HEMIS tokeni/PII dev noutbukka tushmaydi | M | R | Q, barcha |
| SR-OPS-11 | Dev noutbukda disk shifrlash (FileVault) yoqilgan; `.data/pglite` gitignore ✅ | S | M | Q |
| SR-OPS-12 | Monitoring/ogohlantirish: 5xx, HEMIS 429, login lockout to'lqini, disk, sertifikat muddati | S | M | O1, B2 |

---

**Qabul mezoni (S1):** barcha **M** talablar uchun "Tekshirish" ustunidagi test/grep mavjud va yashil; istisnolar — `DECISIONS.md` yozuvi bilan.
