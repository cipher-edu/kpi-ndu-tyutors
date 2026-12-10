# Q — QA lead

## 2026-12-10
**Qildim:** A1/A2/A3 hujjatlarini solishtirdim, 18 ta ziddiyat/bo'shliqni (ISSUES I-01…I-18) 40 ta qaror bilan hal qildim (DECISIONS D-01…D-40).
Yozdim: `docs/ARCHITECTURE.md` (yagona haqiqat), `docs/TEAM.md`, `docs/board/{DECISIONS,ISSUES,QUESTIONS}.md`.
**Foydalanuvchi savoliga javob:** HEMIS xodim OAuth client callback — `https://<ERP_DOMEN>/api/auth/hemis/employee/callback`
(dev `http://localhost:3200/api/auth/hemis/employee/callback`); talaba (ixtiyoriy) — `.../student/callback`.
Ma'lumot yuklash uchun beriladigan alohida kalit — `HEMIS_API_TOKEN` (yoki panelda `integration_secrets['hemis.api_token']`), callback kerak emas, login bilan aralashmaydi.

**Kutyapman:**
- Foydalanuvchi/direktor: QUESTIONS Q-01 (domen) birinchi navbatda, keyin Q-04, Q-06, Q-02.
- B1, B2, B3, F1, F2, F3, D1, D2: ARCHITECTURE §16 Sprint 0 vazifalari; QUESTIONS'dagi jamoa savollariga javob.

## 2026-12-10 (2) — DESIGN/UX/tokens ↔ ARCHITECTURE/BRIEF QA, Sprint 1 rejasi
**Tekshirdim:** UX'dagi ~70 URL ↔ ARCH §3/§9; 8 rol sidebar ↔ RBAC §5.2; D1 komponentlari ↔ D2 ekranlari; BRIEF "Namuna 1" (tyutor.hemis.uz) — har sahifa/tab/karta/ustun birma-bir (qamrov to'liq; ma'lumot manbai bo'shlig'i I-24); `tokens.css` — lightningcss parse OK (0 ogohlantirish), light + `[data-theme=dark]` ikkalasi bor, 37 juftlik kontrasti python bilan qayta hisoblandi (matn ≥ 4.5, chegara/grafik ≥ 3; DESIGN §9 bilan mos); nomlash.
**Tuzatdim (o'zim):** ARCHITECTURE v1.1 (domen `tyutor.nsuni.uz`, `127.0.0.1`, vergul bilan bir nechta redirect URI; §10.1/§12 BRIEF rate-limit qoidalari; §6 limitator jadvallari; §9.2 ~25 yetishmagan endpoint; RBAC contest; O1 va konfig egaligi); DESIGN v1.1 (holat yorliqlari, "Kritik" qoidasi, sahifalash, 4 yangi komponent, sidebar guruhlari, rol almashtirgich yo'q); UX v1.1 (ranglar DESIGN'dan, `cat-*` → `kpi-*`, drawer 560, qator 40/32, §6 komponent nomlari/egalari, §7 yopildi). Sabablar — DECISIONS D-41…D-55.
**ISSUES:** I-19…I-28 (ochiq high: I-24 Tutor API qamrovi → Q-17 foydalanuvchiga; I-26 globals.css ulanmagan → F1-1).
**Yozdim:** `docs/board/SPRINT-1.md` (B1-1…8, B2-1…6, B3-1…6, F1-1…4, F2-1…6, F3-1…5, demo stsenariysi, DoD, Q tekshiruv jadvali).
**Foydalanuvchi savoli (callback):** HEMIS OAuth client'ga: `https://<ERP_DOMEN>/api/auth/hemis/employee/callback,http://127.0.0.1:3200/api/auth/hemis/employee/callback` (talaba portali ixtiyoriy: `…/student/callback`); oxirida `/` yo'q. Ma'lumot yuklash kaliti (Backend "API User" token) — alohida, callback'siz: `HEMIS_API_TOKEN` yoki Sozlamalar → Integratsiyalar.
**Kutyapman:** foydalanuvchi — Q-01 (domen, alohida client), Q-17; D1/D2 — v1.1 tahrirlarimni ko'rib chiqish; hamma — SPRINT-1 1-kun e'lonlari (B3-1, F1-1, B1-7).

## 2026-12-10 (3) — O1 / N1 / S1 qabuli
**Foydalanuvchi eslatmasi:** Docker serverda bor, local kompyuterda yo'q → O1 ishi local'da faqat statik tekshirildi; yakuniy qabul — serverdagi birinchi sinov (D-67 sharti).

**O1 — qabul qilindi (shartli).** Tekshirdim: Dockerfile (deps → builder standalone → `app` non-root uid 1000, HEALTHCHECK `/api/health`, TZ; `tools` worker/migrate/seed), compose (postgres:16 faqat `backend` internal, `migrate` → `service_completed_successfully`, app faqat `127.0.0.1:3200`, worker 1 replika, `read_only`+tmpfs, `cap_drop ALL`, `no-new-privileges`, sirlar faqat `env_file .env.production`, MinIO yo'q — §12 `UPLOAD_DIR` volume), env nomlari §13 va kod (`grep process.env`) bilan mos; `next.config.ts` `output: standalone` bor; `/api/health` route bor va middleware'da ochiq; CI skriptlari (`typecheck`, `lint`, `db:check`, `test`, `build`) `package.json` da mavjud; DEPLOY.md o'zbekcha, to'liq. Buyruqlar: `js-yaml` bilan 3 YAML parse OK; `bash -n deploy/{backup,restore}.sh` OK; `docker` local'da yo'q (kutilgan).
Tuzatdim: DEPLOY.md §13 (health endi bor, domen §0 da tuzatilgan), §3 `ALLOW_PLAIN_SECRETS`. Qoldiqlar → I-31 (callback query access log'da), I-32 (backup shifrlanmagan), I-33 (DB superuser roli), I-34 (ta'minot zanjiri), I-35 (uploads noexec).

**N1 — qabul qilindi.** `python3 -I` bilan ikkala JSON parse OK (18 + 19 holat). Mustaqil hisobchi yozdim (Fraction + ROUND_HALF_UP, scratchpad, repoga kirmaydi) — **37/37** mos (mezon, blok, rawA, modifikator before/after, A, overflow, toifa, B, total). Qo'lda: 656-02 79.72×0.95=75.734→75.73; 501-10 87×1.1=95.70 → +15=110.70 → cap 100 (ov 10.70); 501-11 →×0.9=90.00; 656-14 79.72·0.7+68·0.3=76.204→76.20; 656-04 13/130=10% (>10 emas) → forced.
B3 dvigatelini fiksturalarga qarshi (`tsx`, faqat o'qish) — **36/37**: `656-18` farq → I-29 (@B3).
ARCH §7 ziddiyatlari hal qilindi: D-56 (not_evaluated ustunligi, null metrika, modifikator ro'yxati, bBlock, fikstura joyi), D-57 (501 IV `commission`), D-58 (`over_norm`), D-59 (L-01…L-16 → Q-18). ARCHITECTURE v1.2 §7.1/7.4/7.6/7.8/7.10.

**S1 — qabul qilindi.** 179 talab: har birida daraja (M 164 / S 15), tekshirish usuli va egasi bor, ID takrorlanmaydi (python bilan tekshirildi). ARCH bilan ziddiyatlar hal qilindi: D-60 (global login byudjeti), D-61 (rol berish), D-62 (base URL faqat env — §10.1 o'zgardi), D-63 (talaba geo 2 xona), D-64 (so'rovnoma havolasi), D-65 (ZIP faqat tanlov), D-66 (`ALLOW_PLAIN_SECRETS`, `TRUST_PROXY_HOPS` §13 ga). SR-OPS-05 (11m → 12m) va SR-OPS-06 (bitta Dockerfile, ikki target) O1 bilan moslandi.

**Boshqa:** I-30 — `.env.example` §13 ga zid (@B1). TEAM.md (N1, S1, S2, E1, P1–P3, W1), ARCH §3.1, ENGINEERING-STANDARDS §9 (rollar bo'yicha qabul) — D-68.
**Kutyapman:** B3 — I-29; B1 — D-57/D-63/I-30/I-33; B2 — D-60/61/62/66; O1 — I-31…I-35 va serverdagi birinchi sinov; foydalanuvchi — Q-01, Q-17, Q-18.

## 2026-12-10 (4) — Backend 1-tekshiruv (B1/B2/B3)
**Buyruqlar:** `npm run typecheck` — OK (0 xato). `npm run lint` — avval 7 xato (F1 dagi 2 tasi parallel tuzatilgan; F3 dagi 5 tasini Q tuzatdi, D-72) → **0 xato, 1 ogohlantirish** (`postcss.config.mjs`). `npm test` — **23 fayl, 241/241 o'tdi**. `npm run db:migrate` (PGlite `.data/pglite-qa`, ikki marta) — OK, idempotent; `drizzle-kit check` OK; sxema drift yo'q (`generate` → "No schema changes"). `next build` (izolyatsiyalangan nusxa, D-73) — avval ESLint bilan yiqildi, tuzatishdan keyin **OK** (50 route, hammasi dinamik); shovqin: build paytida PGlite ochiladi → I-38.
**ARCHITECTURE muvofiqligi:** egalik — buzilish yo'q (faqat I-42 import qoidasi); xato formati §9.1 — B3 `route/apiRoute` bilan bir xil, auth 404 da `requestId` yo'q (I-43); RBAC — barcha `/api/v1/**` `apiRoute` (sessiya) + servisda `requirePermission`/scope (heuristic + qo'lda: `listTutorGroups`→`getTutor`, `patch/deleteVisit`→`loadVisit`+`assertEditable`); sessiya cookie httpOnly + SameSite=Lax + Secure/`__Host-` (test bor); token URL/localStorage'da yo'q (localStorage faqat mavzu/ustunlar); `passport_*`/PINFL saqlanmaydi (faqat HMAC; `stripPassport`, `redact`); kodda sir yo'q, loglar faqat strukturali (qiymatsiz).
**HEMIS direktor qoidalari (BRIEF):** 1 ✅ barcha HEMIS chaqiruvlari `hemisFetch` (yagona `fetch` — `http.ts`; boshqa `fetch(` lar faqat brauzer → o'z API), limitator Postgres'da (`hemis_rate_state/leases`, FOR UPDATE), 2 rps/1 parallel, max 8; 2 ✅ sahifalar/API HEMIS'ni chaqirmaydi (HEMIS importi faqat `auth`, `sync`; sinxron — job orqali); 3 ✅ `updated_at_from`, `limit ≤ 200`, full 02:00–05:00, bitta sinxron qulfi (D-74); 4 ✅ 429 → ≥ 60 s/Retry-After global pauza, backoff 1→16 s jitter 5 urinish, POST/4xx qayta yuborilmaydi; 5 ⚠️ login 5/15 va IP 8/10 HEMIS'dan oldin ✅, xato login qayta yuborilmaydi ✅, lekin global byudjet/CAPTCHA pauzasi (D-60) va atomarlik yo'q → **I-36 (high)**; 6 ⚠️ login paytida kesh yo'q ✅, 15 daq health/24 soat ma'lumotnoma — I-40; 7 ⚠️ per-tyutor 1 rps ✅, refresh sharti — I-40; 8 ⚠️ `hemis_request_log` ✅ (sirsiz), panel/Telegram — I-39; 9 ✅ testlar bor va o'tadi (50 parallel ≤ MAX_RPS, ikki "jarayon" bitta byudjet, 429 pauza, lockout, CAPTCHA, mock 10 rps).
**Interfeys ziddiyatlari hal qilindi:** D-69 (sinxron tokeni DB > env, PINFL), D-70 (D-60 ID to'qnashuvi), D-74 (B1 sinxron qarorlari), D-75 (`/dev/*`), D-76 (tyutor guruhlari, `markIntegrationStatus`).
**Foydalanuvchi savoli (boshqa loyihalar callback'lari):** D-71 — ko'chirmaymiz; bizniki qat'iy `https://tyutor.nsuni.uz/api/auth/hemis/employee/callback,http://127.0.0.1:3200/api/auth/hemis/employee/callback`; dev server tekshirildi (`start` aynan shu redirect_uri ni yuboradi).
**Yangi ISSUES:** I-36…I-45; I-D01 tasdiqlandi (ochiq) va jadval qatori tuzatildi.
**Kutyapman:** B2 — I-36, I-D01 (prod/dev login'dan oldin); B1 — D-69(1), I-38; B3 — I-41, I-39.

## 2026-12-11 — Frontend tekshiruvi (F1/F2/F3)
**Buyruqlar:** `npm run typecheck` — OK (0 xato). `npm run lint` — 0 xato, 1 ogohlantirish (`postcss.config.mjs` anonim default eksport) → Q tuzatdi → **0/0**. `npm run build` — **o'tkazib yuborildi**: `NEXT_DIST_DIR` o'rnatilmagan, build ishlab turgan dev server `.next` ini buzadi.
**Sahifalar (curl, 127.0.0.1:3200):** 34 yo'l. Ochiq: `/login` 200, `/maintenance` 200, `/pending` → 307 `/login`. Yopiq (cookie'siz) — barchasi 307 `/login?next=…` (middleware). Soxta sessiya cookie bilan barcha `(app)` sahifalar kompilyatsiya bo'ladi va RSC `redirect('/login')` qiladi — 500/runtime xato yo'q. `/dev/{ui,f2,kpi-panel,settings/*}` — 200 (prod'da `notFound()`).
**Dizayn:** `src/components`, `src/app` da qattiq `#rrggbb`, `bg-[#…]`, Tailwind palitra ranglari (`bg-red-500` …) — 0. Inline `style` ranglari faqat token `var(--…)`/prop orqali. I-26 yopildi (globals.css tokenlarni ulaydi).
**A11y (render qilingan HTML, 9 sahifa):** nomsiz `button` 0, label'siz `input/select/textarea` 0, `alt`siz `img` 0.
**Sirlar:** UI'da sir qiymati yo'q — faqat maska + oxirgi 4 belgi (`hint`); yangilash maydoni `type=password`, `autoComplete=new-password`. Render HTML'da `client_secret`/Bearer qiymatlari yo'q. **localStorage:** faqat `te-theme` va `te-cols:<table>` (ustunlar) — token/sessiya yo'q; sessiya httpOnly cookie.
**Egalik:** frontend `src/server/**`, `src/db/**`, `src/app/api/**` ga yozmagan; import qoidasi buzilishlari — I-42 (ochiq), I-46 (yangi).
**Yangi ISSUES:** I-46, I-47; I-D01 qayta tasdiqlandi (ochiq).

## 2026-12-11 (2) — Backend sprint hisoboti (2-tekshiruv, B1/B2/B3)
**Buyruqlar:**
- `npm run typecheck` — OK (0 xato). `npm run lint` — 0 xato, 0 ogohlantirish.
- `npm test` — **28 fayl, 295/295 o'tdi** (16.7 s).
- `npm run db:migrate` — standart `.data/pglite` da **exit 1** ("PGlite failed to initialize") — dev server bu katalogni ochib turibdi (kutilgan, D-64d). `PGLITE_DIR=.data/pglite-qa2` (yangi) — `OK (pglite)`, ikkinchi marta ham OK (idempotent); migratsiyalar `0000_init`, `0001_sync_lock`.
- `npm run build` — ish katalogida `Invariant: no direct app page entry found for /_not-found` (ishlab turgan dev server bilan `.next` to'qnashuvi). **Bu Q xatosi edi — D-63d ni buzdi, dev server `.next` i qayta yozildi (I-50).** Izolyatsiyalangan nusxada (scratch, `.env*`/`.data`/`.next` siz, D-73) — **OK**, 55 yo'l + middleware; `.data/` yaratilmadi (I-38 tasdiq).

**ARCHITECTURE muvofiqligi:** egalik buzilishi yo'q; §9.1 — `apiRoute`/`toErrorResponse` va auth `notFound(req)` `requestId` bilan; RBAC — barcha 22 ta `/api/v1/**` route `apiRoute` (sessiya) + servisda `requirePermission` (heuristik skan: actor oluvchi eksport funksiyalarda tekshiruvsiz yo'q); sessiya/`te_oauth`/`te_survey` cookie — httpOnly, SameSite=Lax, Secure (COOKIE_SECURE=0 dan tashqari); token URL/localStorage'da yo'q (localStorage faqat `te-theme`, `te-cols:*`); PII — `passport_*` ustunlari yo'q, PINFL faqat `pinfl_hash`; `hemis_request_log` endpoint tozalangan; loglarda sir qiymati yo'q (faqat kalit nomlari/kodlar).

**HEMIS direktor qoidalari (bandma-band):**
1. ✅ Yagona `hemisFetch` — kodda yagona server `fetch` `src/server/hemis/http.ts`; qolgan `fetch(` lar brauzer → o'z API. Limitator Postgres (`hemis_rate_state` FOR UPDATE + `hemis_rate_leases`), 2 rps / 1 parallel, env max 8/4. Test: 50 parallel ≤ MAX_RPS, ikki instansiya bitta byudjet.
2. ✅ Sahifalar/API HEMIS'ni chaqirmaydi — `server/hemis` ni faqat `auth`, `sync`, `settings` (re-export) import qiladi; `/api/v1/sync/run` faqat navbat (202). Istisno: DEV-ONLY `/api/dev/sync` (D-61d, prod 404, limitator orqali).
3. ✅ Sinxron — `limit=200`, sahifalar limitator orqali, bitta sinxron qulfi (D-74).
4. ✅ 429 → pauza `max(Retry-After, 60 s)` barcha jarayonlarda, backoff 1→16 s ±20%, max 5, faqat idempotent GET; POST qayta yuborilmaydi; 5xx 10/daq → 60 s pauza; timeout ≤ 30 s < ijara 60 s.
5. ⚠️ Login himoyasi — 5/15 login, 8/10 IP, GLOBAL 6/10, atomar rezervatsiya, single-flight, CAPTCHA → 15 daq global pauza + OAuth taklifi: ✅. **Lekin** login bo'yicha HEMIS 10/60 daqdan qattiq emas (5/15 = 20/soat) → I-48 / D-79 (@B2).
6. ✅ Kesh — `version-info` 15 daq; profil faqat login paytida.
7. ✅ `tutorRefresh` faqat faol tyutor; per-tutor navbat.
8. ✅ `hemis_request_log` + API `/settings/hemis-requests` + Telegram `notify:hemis-429`.
9. ✅ Testlar mavjud va o'tdi (limiter, rules, rate-limit, flows I-36).

**Oldingi topilmalar:** I-36, I-38, I-39, I-40, I-41, I-42 (Q o'zi — D-78), I-43, I-44, D-70 — **yopildi**. I-D01 — kodda tuzatildi + unit test, jonli tasdiq dev server qayta ishga tushgach. I-37 — (1) yopildi, (2)/(3) `keepPinfl` ochiq (@B2/@B1). I-45 — B3 qismi (worker ogohlantirishi) ochiq.
**Interfeys ziddiyatlari:** D-77 (Direktor D-61…D-64 ID to'qnashuvi → `D-NNd`), D-79 (login soatlik limit), D-80 (callback savoli — D-71 tasdiq).
**Yangi ISSUES:** I-48 (@B2), I-49 (@B1 `distDir`), I-50 (Q — dev serverni qayta ishga tushirish kerak), I-51 (@B1 migrate xabari).
**Kutyapman:** foydalanuvchi — dev serverni qayta ishga tushirish (I-50), keyin Q I-D01 ni jonli tasdiqlaydi; B2 — I-48, I-37(2); B1 — I-49, I-51, I-37(3); B3 — I-45 worker ogohlantirishi.

## 2026-12-11 (3) — "FAQAT REAL MA'LUMOT" 1-tekshiruv
**Buyruqlar:** `tsc --noEmit` 0 xato; `eslint` 0 xato / 1 warning; `vitest run` 379/381 (2 yiqilgan — I-QW16). Playwright (`qa-w0/run.cjs`, dev login-as): superadmin 28 sahifa, dekan (Tabiiy fanlar) 27, tyutor 15 — hammasi 200 yoki to'g'ri redirect/404 (scope).
**Real ma'lumot:** Umumiy dashboard raqamlari dev `?overview=1` bilan mos (17070, 13427/3643, 4.14, 223, kontrakt 13445/37.4%, hududlar, fakultetlar, kurslar); dekan — faqat o'z fakulteti (2375). Mock fayllar `src/` da yo'q (faqat izohlar, `kpi/engine/__fixtures__`). Past davomat tekshiruv paytida "hisoblanmagan" → 212 ga o'tdi (parallel ish).
**Topilmalar:** ISSUES I-QW01…I-QW18 (blocker: sidebar 404 sahifalar; major: soxta nollar — o'zlashtirish/chetlatilgan/pasport, GPA ikki manba, "GPA < 2.4" yorlig'i, hydration).

## 2026-12-11 (4) — "FAQAT REAL MA'LUMOT" 2-tekshiruv
**Mock qoldig'i** (`grep -rniE "mock|fixture|synthetic|sintetik|demo|faker" src`): 15 topilma — 14 tasi izoh/qoida matni ("mock yo'q", "demo seed olib tashlandi"), `db/seed.ts` `--demo`/`SEED_DEMO=1` ni RAD etadi (to'g'ri). Runtime'da soxta ma'lumot manbai yo'q. Qoldiq: `src/server/hemis/http.ts:58` xato matni "dev mock" (I-QW30), `src/server/kpi/engine/__fixtures__/` (5 fayl, faqat testlar import qiladi — I-QW18 ochiq). `Math.random` faqat backoff jitter.
**Buyruqlar:** `tsc --noEmit` — 0 xato. `eslint src tests` — 2 xato / 2 ogohlantirish (I-QW24). `vitest run` — 39 fayl, 398/406; qayta — 7 doimiy yiqilish (I-QW23; I-QW16 dagi 2 tasi endi o'tadi).
**Playwright** (`qa-w0/run2.cjs`, `/api/dev/login-as`, 46 yo'l × 3 rol, skrinshotlar `qa-w0/shots2/`): superadmin, dekan (Aniq fanlar, `c7f5a0fc…`), tyutor (ABDULLAYEVA, 117 talaba). Hydration/pageerror — 0 (I-QW08 ✅). `/applications` bir marta 500 (`reading 'label'`, parallel tahrir paytida) → qayta 200, halol "sinxronlanmagan" holati. `/settings/{audit,calendar,participants,risk-rules,security}` — 404 (I-QW25). Dekan/tyutor scope'dan tashqari sahifalar — 404 UI (lekin HTTP 200, I-QW27).
**Raqamlar ↔ baza (dev `?overview=1`, `?b3mon=`):** superadmin — 17 070 (13 427/3 643), GPA 4,13 / <3,0 226 / hisoblanmagan 5 020, chetlatilgan 223, kontrakt 13 445 / 37,4 %, fakultet/hudud/kurs/jins/yashash/ijtimoiy — har biri yig'indisi 17 070 ga teng (qo'lda tekshirildi); davomat zonalari 12 310+968+212+3 580 = 17 070; reyting "Baholangan 12 050" = 17 070 − 5 020; monitoring academic (qarzdor 1 014, o'zlashtirgan 3 773), status (121/49/33) — dev route bilan mos. Dekan — faqat o'z fakulteti: 2 179 (dashboard, `/students`, `/reports`, reyting), GPA 4,01, 7 tyutor, tashrif 0/987. Tyutor — 117 talaba, GPA 3,87, <3,0 10, baholangan 114 — `/me`, `/me/students`, `/students`, `/reports`, profil bir xil.
**Bo'sh joylar:** risk, KPI, vazifalar, yashash holati (Tutor API), arizalar, tashriflar — "sinxronlanmagan/hisoblanmagan" + sabab (soxta nol yo'q). Istisnolar: "Harbiy xizmatchi farzandi 0" (I-QW07), "GPA < 2.4" yorlig'i (I-QW20), pasport davomat zidligi (I-QW21), monitoring Davomat real ma'lumot bo'la turib "hisoblanmagan" (I-QW19), dekanga global "54 / 59" (I-QW22).
**Yangi ISSUES:** I-QW19…I-QW30 (major: 19, 20, 21, 22, 23, 24, 26).
**Kutyapman:** B3 — I-QW19, 21, 22, 23 (b3-real), 28; B1 — I-QW20, 23 (schedule/seed); F1 — I-QW23 (nav), 24, 26, 27; F2 — I-QW12, 13, 21; F3 — I-QW25, 26; B2 — I-QW30.

## QX — sidebar to'liq tekshiruv (2026-12-11 01:30–01:55)
Playwright 1440px, superadmin: 16 menyu bandi + dashboard/monitoring tablari, `/students[/id]`, `/tutors[/id]`, `/visits` (har filtr + drawer 3 rejim), `/applications`, `/kpi/*` (+ detal), `/reports` (6 tur + CSV), `/settings/*`, `/help`, `/notifications` — hammasi 200, konsol/hydration xatosi 0, mock 0. Yangi topilmalar I-QX01..I-QX11 (ISSUES.md), 6 ta eski ochiq qayta tasdiqlandi. Skrinshotlar: scratchpad `shots/qx/` (85 ta). Skriptlar: scratchpad `qx/*.mjs`.
