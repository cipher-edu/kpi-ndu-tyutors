# PLAN-QUALITY — sifatni ko'tarishning yagona ustuvor rejasi (W0–W4)

> Muallif: **Q (QA lead, texnik direktor o'rinbosari)** · Sana: 2026-12-11 · Holat: **amalda**, keyingi o'zgarish faqat DECISIONS yozuvi bilan.
> Muhit: **faqat LOCAL** `http://127.0.0.1:3200`. Prod domen hozircha chetda (foydalanuvchi qarori, Q-01 ochiq qoladi).
> Asos (o'qilgan): `docs/reference/BRIEF.md`, `docs/ARCHITECTURE.md` v1.2, `docs/ENGINEERING-STANDARDS.md`, `docs/DESIGN.md`, `docs/UX.md`,
> `docs/kpi/NORMATIVE-SPEC.md`, `docs/board/{DECISIONS,QUESTIONS,ISSUES,SPRINT-1}.md`, spetsifikatsiyalar `docs/pages/*.md`,
> dizayn auditi `docs/design/{DESIGN-REVIEW,DESIGN-V2}.md` + `tokens-v2.css`, kod sharhlari `docs/review/{BACKEND,FRONTEND}-REVIEW.md`.
> Ustunlik: bu reja ARCH §16 (Sprint 2–4) va `SPRINT-1.md` dagi **ochiq** bandlarning **bajarilish tartibidan** ustun (D-78).
> Kontraktlar (jadval/endpoint/rol nomlari) uchun yagona haqiqat — ARCHITECTURE + DECISIONS (D-77 … D-113 shu reja bilan qabul qilindi).

---

## 0. Nega "Google darajasida emas" — tashxis (dalil bilan)

| # | Fakt (2026-12-11) | Dalil | Oqibat |
|---|---|---|---|
| 1 | Local kirish yo'li buzuq: himoyalangan sahifa `localhost` ga otadi | `curl -sI http://127.0.0.1:3200/tutors` → `307 Location: http://localhost:3200/login?next=%2Ftutors` (bugun qayta tekshirildi; BR-01 "qisman tuzatildi" amalda ishlamaydi) | cookie/state boshqa hostda → OAuth `error=state`, login sikli |
| 2 | DoD qizil | `typecheck` 34 xato (users kontrakti), `vitest` 251/253 (Toshkent yarim tuni + beqaror limitator testi), e2e = 0 | "tayyor" deyilgan ish tekshirilmagan |
| 3 | Ilovada sintetik ma'lumot | 13+ fayl `src/**` da mock/fixture importi, `src/db/seed/demo.ts`; F2 sahifalari `DATA_SOURCE="fixture"` | D-62d (FAQAT REAL MA'LUMOT) buzilgan — tyutor.hemis.uz "demo" xatosining takrori |
| 4 | Spetsifikatsiyalar bir-biriga va D-62d ga zid | `ALLOW_FIXTURE_DATA`, `source:"mock"` banneri, `demo` holati, e2e `db:seed:demo` ustiga | jamoa "to'g'ri" nimaligini bilmaydi → D-79 |
| 5 | Xavfsiz build imkonsiz | D-63d `NEXT_DIST_DIR=.next-ci` ni talab qiladi, lekin `next.config.ts` da `distDir` yo'q → har qanday "xavfsiz" build ishlayotgan dev serverning `.next` ini buzadi | bundle byudjeti va prod-build tekshiruvi o'lchanmaydi |
| 6 | Navigatsiyada o'lik havolalar | 22 sahifa yo'q, sidebar/kartalar ularga olib boradi → inglizcha Next 404; global `not-found/error` yo'q | professional bo'lmagan birinchi taassurot |
| 7 | Vizual ijro | Inter yuklanmaydi (fayl ham yo'q, tarmoq taqiq), BarChart shrifti 5.7–25 px masshtablanadi, DESIGN §7 komponentlarining ~55% yo'q → F2/F3 nusxa yozmoqda | nomuvofiqlik — "arzon admin panel" hissi |
| 8 | Bir raqam — bir necha ta'rif | tashrif qamrovi 3 xil (fixture / o'quv yili / KPI davri), backend onlayn tashrifni ham sanaydi; davomat formulasi aniqlanmagan | tyutor.hemis.uz dagi "88.5% vs 40.4%" xatosi takrorlanadi |
| 9 | Xavfsizlikning "oxirgi 10%" | login limitlari atomar emas, D-61 rol berish cheklovi yo'q, `loadGrants` fail-open, bootstrap superadmin poygasi, audit xatoni yutadi | BRIEF qoida 5 (blok) va ASVS V7 |
| 10 | Qaror jurnali ID to'qnashuvi | Direktor yozuvlari D-60…D-66 Q ning D-60…D-66 bilan bir xil raqamda | kod izohlari va ISSUES havolalari chalkashadi → D-77 |

**Xulosa:** muammo bitta odamda emas — **jarayonda**: o'lchanadigan darvoza yo'q, kontrakt bitta joyda emas, sintetik ma'lumot "vaqtinchalik" deb qolib ketgan.
Bu reja har bir ishni **ID + yagona ega + fayllar + bog'liqlik + AC havolasi + sinov usuli** bilan bog'laydi va to'lqin oxirida **kompromissiz darvoza** qo'yadi.

---

## 1. Sifat chizig'i (kompromissiz, hamma sahifa va servisga)

Har spetsifikatsiyadagi "Google bar" bandlari quyidagi yagona ro'yxatga birlashtirildi (ziddiyatlar D-83 … D-100 bilan hal qilingan):

| # | Talab | O'lchov (qaerda tekshiriladi) |
|---|---|---|
| S-01 | **Faqat real ma'lumot.** `src/**` da mock/fixture/synthetic importi yo'q; ma'lumot yo'q → to'g'ri bo'sh holat | `tests/quality/no-mock.test.ts`, ESLint `no-restricted-imports` (D-79) |
| S-02 | **null ≠ 0.** Hisoblanmagan → `—` + sabab; yig'indiga kirmaydi; saralashda oxirida | servis unit (DTO `null`), e2e "hisoblanmagan" holati |
| S-03 | **Har foiz surat/maxraj bilan, har raqam manba + `asOf` bilan** (`asOf` = eng eski manba) | `StatCard/ChartCard` `asOf` siz render — testda fail (DM Q-1), D-88 |
| S-04 | **Invariantlar:** bo'linmalar yig'indisi = jami; bir ko'rsatkich hamma joyda bir xil | DQ-01…DQ-09 servis testlari, `tests/e2e/cross/consistency.spec.ts` (D-87) |
| S-05 | **Deterministik tartib** (yakuniy tie-break `id`), reyting D-86 | property test (100 aralashtirish) |
| S-06 | **Holat URL'da** (D-83) — havola ochilganda aynan shu ekran | e2e: URL yangi kontekstda → bir xil DOM raqamlari |
| S-07 | **Scope sizmaydi**: boshqa fakultet/tyutor → 404; agregat va AI matni faqat scope ichidan | har `/:id` uchun "begona → 404" testi (SR-AZ-01..05) |
| S-08 | **Sahifa HEMIS'ni chaqirmaydi** (BRIEF 2) | `tests/e2e/cross/no-hemis.spec.ts`: render paytida HEMIS mock'ga 0 so'rov |
| S-09 | **Holatlar to'liq**: loading (300 ms kechikish, layoutga mos), empty-first, empty-filter, error (requestId), forbidden, not-found, stale, qisman, feature-off | ekran matritsasi + fault injection (D-80) |
| S-10 | **WCAG 2.2 AA**: axe 0 serious/critical, to'liq klaviatura yo'li, sarlavha ierarxiyasi, grafikda jadval ko'rinishi | §3 G5 |
| S-11 | **Tezlik byudjeti** D-100 | §3 G6 |
| S-12 | **Dizayn tizimi**: faqat token/klass; hex, `text-[..]`, `rounded-[..]`, `shadow-[..]`, `text-white` yo'q; ro'yxat = `DataTable`, grafik = `ChartCard` | ESLint `no-restricted-syntax`, `tests/quality/tokens.test.ts` |
| S-13 | **Mutatsiya naqshi**: Server Action/route → B3 servis (zod + `requirePermission` + scope + audit + `version` 409) | servis testlari, e2e 409 banneri (D-91, D-92) |
| S-14 | **Matnlar** katalogda (`strings.ts`), lotin to'liq; kirill W4 da to'liq (D-110); jadvalda ID emas, NOM (D-66d) | lint qoidasi (o'zbekcha literal), e2e kirill skrinshoti |
| S-15 | **Sirlar va PII**: DOM/RSC payload/log/URL da sir yo'q; sezgir maydon faqat `read_sensitive` + audit | e2e `page.content()` + network grep (AR Q8), D-93 |

---

## 2. Test muhitlari (D-80) va asboblar (D-99)

| Muhit | Manzil | Ma'lumot | Kim ishga tushiradi | Nima tekshiriladi |
|---|---|---|---|---|
| **E-REAL** | `http://127.0.0.1:3200` (mavjud dev server, `.next`, `.data/pglite`) | real HEMIS sinxroni (17 070 talaba, 58 tyutor, 1 913 guruh) | direktor (agentlar to'xtatmaydi/yangisini ochmaydi) | faqat **o'qish** smoke: dev-login persona (D-81) → sahifalar 200, invariantlar (yig'indi = jami), freshness, no-hemis, axe; aniq raqamlar assert qilinmaydi |
| **E-E2E** | `http://127.0.0.1:3201` | deterministik seed `tests/e2e/seed/**` (sintetik — faqat shu yerda ruxsat), ataylab anomaliyalar (DM §7: T-OVER, T-GAP, T-SUM, T-ONLINE…), perf seed 300 tyutor / 15 000 talaba | **faqat** Playwright `webServer` (`NEXT_DIST_DIR=.next-e2e`, `PGLITE_DIR=.data/pglite-e2e`, `APP_ORIGIN=http://127.0.0.1:3201`, `DEV_LOGIN=true`, `TEST_FAULTS=1`, `TEST_NOW=2026-12-11T09:00:00+05:00`, HEMIS mock :3299) | to'liq e2e, ekran matritsasi, holatlar (fault injection), perf, a11y |
| **E-UNIT** | — | xotiradagi PGlite (`memory://`, D-64d) | `npm test` | servis/dvigatel/RBAC/limitator |

Asboblar — **yangi paket o'rnatilmaydi**:
- Playwright `@playwright/test` bor. **axe**: `axe-core` `node_modules` da bor (tranzitiv) → `page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") })`; gate'da `npm ls axe-core` tekshiriladi.
- `eslint-plugin-jsx-a11y` bor → `strict` to'plam yoqiladi (W0-B1-04).
- Lighthouse yo'q → LCP/CLS/INP Playwright `PerformanceObserver` bilan (5 marta, median).
- Bundle: `NEXT_DIST_DIR=.next-ci npm run build` (faqat W0-B1-04 dan keyin; `.next` ga tegmaydi) → route JS/HTML hajmi.
- Coverage (`@vitest/coverage-v8`) yo'q → **Q-20** (direktor); ungacha majburiy testlar ro'yxati (T1–T10 va har vazifaning testlari) darvoza.
- Vaqt determinizmi: brauzer `page.clock`, server `TEST_NOW` (faqat `TEST_FAULTS=1` + devGuard bilan, `src/server/time.ts`).
- Fault injection: cookie `te_fault=<scope>:<error|slow|empty>` faqat `TEST_FAULTS=1` + devGuard (`src/server/testing/faults.ts`, B3).

---

## 3. Jamoa sifat darvozalari (quality gates)

### 3.1 Har topshiriq (DoD qo'shimchasi — egasi o'zi bajaradi, Q 2-ko'z)
1. `npm run gate` (= `typecheck && lint && test`) — **0 xato, 0 ogohlantirish**; o'zgargan modul testlari avval qizil, keyin yashil (bug bo'lsa).
2. Vazifa jadvalidagi **AC havolalari** bo'yicha test(lar) yozilgan va yashil; sahifa vazifasida — o'z `tests/e2e/<domen>/*.spec.ts` (D-95).
3. UI vazifasi: ekran matritsasi (§3.3) o'z sahifasi uchun yangilangan, axe 0 serious/critical, klaviatura bilan AC'lar o'tadi.
4. Faqat o'z fayllari o'zgargan (ARCH §3.1 + D-95). Boshqaga kerak — `QUESTIONS.md`.
5. `docs/board/<KOD>.md`: nima qilindi, **buyruq + natija**, skrinshot yo'li, ochiq xavflar.

### 3.2 To'lqin darvozasi G-Wn (to'lqin yopilishi — Q imzosi; bittasi qizil bo'lsa to'lqin yopilmaydi)

| # | Darvoza | Mezon | Qanday | Imzo |
|---|---|---|---|---|
| G1 | Statik | `typecheck` 0 · `lint` 0 xato **0 ogohlantirish** (jsx-a11y strict, token qoidalari yoqilgan) | `npm run gate` | Q |
| G2 | Unit/integratsiya | 100% yashil, **3 marta ketma-ket**; W0 da `tests/unit/{hemis,sync}` **20/20**; skip faqat ISSUES havolasi bilan | `for i in 1 2 3; do npx vitest run; done` | Q |
| G3 | E2E | to'lqin spec'lari E-E2E da **2 ketma-ket** yashil (flaky = bug); E-REAL smoke yashil; o'lik havola 0, inglizcha 404 0 | `npm run test:e2e`, `tests/e2e/cross/links.spec.ts` | Q |
| G4 | Skrinshot + vizual review | §3.3 matritsasi to'liq; `toHaveScreenshot` diff ≤ 0.1% yoki tasdiqlangan; **D1** (vizual, `docs/design/VISUAL-REVIEW.md` checklist) va **D2** (UX/holat/matn) imzosi har ekran uchun | Playwright `tests/e2e/cross/visual.spec.ts` | D1, D2, Q |
| G5 | A11y | axe (wcag2a/aa, 21aa, 22aa) 0 serious/critical **har skrinshot holatida** (yorug' + qorong'i); `[K]` belgili AC'lar faqat klaviatura bilan o'tadi; fokus ko'rinadi; `prefers-reduced-motion` va `forced-colors` da 3 asosiy sahifa sinmaydi; kontrast testi PASS | `tests/e2e/_harness/axe.ts`, `tests/unit/styles/contrast.test.ts` | Q (+D1 kontrast) |
| G6 | Ishlash | D-100 byudjetlari (W1 dan boshlab o'lchanadi; W4 da to'liq) | `tests/e2e/cross/perf.spec.ts`, `.next-ci` hisobot | Q |
| G7 | Haqiqiylik | no-mock 0; no-hemis 0; consistency (DQ-09) yashil; demo yozuvlari (`hemis_id < 0`) E-REAL bazasida 0 | `tests/quality/*`, cross spec'lar | Q |
| G8 | Xavfsizlik | to'lqindagi `SR-*`/`I-S*` bandlari S1 ko'rigidan o'tgan; `I-S*` high ochiq = to'lqin yopilmaydi; sir/PII grep (DOM, RSC, network) 0 | S1 ko'rigi + `tests/e2e/cross/secrets.spec.ts` | S1, Q |
| G9 | Hujjat va board | ISSUES'da to'lqin doirasida blocker/high ochiq yo'q; har ega board'i yangilangan; `docs/API.md` kod bilan mos (DTO tiplari `import type` bilan) | qo'lda | Q |

### 3.3 Ekran matritsasi (G4/G5 uchun)
- **Asosiy:** har sahifa/tab × {1440×900, 1280×800, 390×844} × {light, dark} — holat `data`.
- **Holatlar** (1440 light + 390 light): `loading` (`te_fault=…:slow`), `empty-first`, `empty-filter`, `error`, `forbidden` (mos persona), sahifaga xos (`stale`, `qisman`, `period-closed`, `conflict`).
- **Kirill:** har to'lqinda 1440 light namunasi (W4 da hamma ekran).
- Fayllar: `tests/e2e/__screenshots__/<domen>/<sahifa>-<holat>-<vp>-<mavzu>.png`; animatsiyalar o'chiq, `page.clock` qotirilgan, shrift — D-97.

---

## 4. Egalik qo'shimchalari (D-95 qisqa ko'rinishi; to'liq — DECISIONS)

| Yo'l | Ega |
|---|---|
| `src/server/dev/**`, `src/app/api/dev/**`, `src/server/auth/landing.ts`, `src/server/security/env.ts` | B2 |
| `src/instrumentation.ts`, `src/server/time.ts`, `src/db/pglite-lock.ts`, `scripts/**`, `tests/setup/**` | B1 |
| `src/server/log.ts`, `src/server/search/**`, `src/server/jobs/inproc.ts`, `src/server/testing/**`, `src/server/visits/coverage.ts`, `src/server/monitoring/{freshness,invariants}.ts` | B3 |
| `src/app/{not-found,error,global-error}.tsx`, `src/app/(app)/{error,not-found}.tsx`, `src/app/(app)/no-access/**`, `src/app/dev/ui/**`, `src/components/ui/urlState.ts` | F1 |
| `src/components/{students,applications,me}/**` | F2 |
| `src/app/(app)/settings/security/**` (W4) | F3 |
| `docs/design/**` | D1 |
| `docs/pages/**`, `docs/help/**` | D2 (Q tasdiqlaydi) |
| `tests/e2e/{playwright.config.ts,_harness,seed,cross}/**`, `tests/quality/**` | Q |
| `tests/e2e/{dashboard,monitoring,people}/**` · `{kpi,settings,reports,survey}/**` · `{auth,shell}/**` · `api/**` | F2 · F3 · F1 · B2 |
| Sahifa ichidagi `actions.ts` (Server Actions, faqat B3 servisini chaqiradi) | sahifa egasi |

Olib tashlanadi: `/dev/f2` (F2), `/dev/kpi-panel`, `/dev/settings`, `/dev/_f3` (F3) — faqat `/dev/ui` qoladi (D-96).

---

## 5. AC havolasi qisqartmalari
- **DM** — `docs/pages/dashboard-monitoring.md` (AC-HOME, AC-OV, AC-KPI, AC-SOC, AC-RAT, AC-RISK, AC-MON-{ST,LG,TS,AC,AT,SS,SO,CT,HV}, AC-AI; DQ-01…09; Q-1…Q-11; DM-G-01…24 = §6).
- **PV** — `docs/pages/people-visits.md` (`PV P1§7` = P1 sahifasi 7-bo'lim qabul mezonlari; F-01…13 = §9).
- **KP** — `docs/pages/kpi.md` (`KP P5§7`; KP-G-1…14 = §0.12; B-1…10).
- **AR** — `docs/pages/admin-reports-auth.md` (`AR §5.7` = 5-bo'lim qabul mezonlari; T-01…16 = §15.1).
- **BR-nn**, **T1–T10** — `docs/review/BACKEND-REVIEW.md`; **FE-nn** — `FRONTEND-REVIEW.md`; **DR-xx** (R-, H-, C-, G-, SH-, DM-) — `DESIGN-REVIEW.md`; **DV2 §n** — `DESIGN-V2.md`.

Vazifa ID formati: `W<to'lqin>-<ega>-<nn>`. "Bog'liqlik" ustunidagi ID tayyor bo'lmaguncha vazifa **boshlanadi** (interfeys bo'yicha), lekin **yopilmaydi**.

---

## 6. W0 — Blokerlar + dizayn v2 tokenlari + asosiy komponentlar ("stop the line")

**Maqsad:** local yo'l ishlaydi, DoD yashil, sintetik ma'lumot yo'q, o'lik havola yo'q, dizayn v2 poydevori va kit 3-qism tayyor, e2e harness ishlaydi.
**Qoida:** W0 darvozasi yashil bo'lmaguncha W1 sahifa ishlari **qabul qilinmaydi** (boshlash mumkin).
Taxminiy davomiylik: 3–4 ish kuni.

### 6.1 B2 — auth / xavfsizlik / middleware
| ID | Vazifa | Fayllar | Bog'liq | Qabul (AC) | Sinov |
|---|---|---|---|---|---|
| W0-B2-01 | Kanonik origin: barcha redirect `APP_ORIGIN` dan; `originAllowed` APP_ORIGIN bilan; dev'da `Host: localhost:3200` → 308 (GET/HEAD), boshqa metod → 421 | `src/middleware.ts`, `src/server/security/ip.ts` | W0-B2-09 | BR-01 (4 band), D-82, AR §1.7 #2, FE-01, DR-R-01 | T1 `tests/unit/auth/middleware.test.ts` (avval qizil); gate: `curl -sI http://127.0.0.1:3200/tutors` → `Location: http://127.0.0.1:3200/login?next=%2Ftutors` |
| W0-B2-02 | Tyutor login himoyasi atomar: `hitRateLimit` (advisory lock), `reserve/settle`, global ≤ 6/10 daq, CAPTCHA → 15 daq pauza; eski atomar bo'lmagan API o'chiriladi; favqulodda login hisoblagichi atomar, allowlist bo'sh + prod → start xatosi | `src/server/security/rate-limit.ts`, `src/server/auth/flows.ts` | — | BR-04, BR-12, BR-31, D-60, I-36, I-S01/S02, AR §1.7 #3–4 | T4; `Promise.all(30×)` → HEMIS mock ≤ 5 (login) / ≤ 6 (global); 3 IP × 3 xato → 7-chi yuborilmaydi |
| W0-B2-03 | RBAC: `canAssignRole` (SUPER_ONLY, o'ziga taqiq) ham add ham remove uchun; `loadGrants` → `isValidGrant` filtri + warn | `src/server/rbac.ts`, `src/server/auth/session.ts` | — | BR-05, BR-07, D-61, I-S04, I-S05 | T5 (admin→admin/chair/superadmin 403; `dean/global` qator → 0 natija) |
| W0-B2-04 | Bootstrap superadmin: advisory lock, majburiy `BOOTSTRAP_SUPERADMIN_HEMIS_ID`, prod ogohlantirish | `src/server/auth/identity.ts`, `src/server/auth/flows.ts` | W0-B2-09 | BR-06, D-60d | T3 (5 holat + parallel 2 callback → 1 superadmin) |
| W0-B2-05 | Yagona landing: `landingPath(grants, ctx)` (D-101); `DEFAULT_NEXT`, `/settings/security`, `/s` redirectlari olib tashlanadi | `src/server/auth/landing.ts` (yangi), `src/server/auth/flows.ts` | — | D-101, FE-11, FE-12, DM AC-HOME-01…06 | unit jadval: 8 rol × (aktiv/rolsiz/pending) → kutilgan yo'l; `?next=//evil` rad |
| W0-B2-06 | Dev-login + `devGuard()` (4 shart) + personalar (real yozuvlarga bog'lanadi, D-81); `/api/dev/{login,logout,personas,purge-demo}`; mavjud `/api/dev/sync` devGuard'ga o'tadi; middleware `/api/dev/*` va `/dev/ui` faqat devGuard'da ochiq | `src/server/dev/{guard,personas}.ts`, `src/app/api/dev/**`, `src/db/schema/auth.ts` (`AUTH_METHODS += dev`), `src/server/auth/session.ts`, `src/middleware.ts` | W0-B1-05, W0-B1-06, W0-B2-09 | BR §4.1–4.4 (D-81 tuzatishlari bilan), BR-29, DR-R-02, FE-13 | T9 (2⁴ kombinatsiya jadvali); prod + `DEV_*` → start exit 1; sessiya `auth_method=dev` faqat dev'da |
| W0-B2-07 | Audit imzosi `writeAudit(e, exec)` + fail-closed ro'yxati (D-92) | `src/server/auth/audit.ts` | — | BR-09 (B2 qismi) | audit insert xatoga majburlanadi → amal bekor (B3 W1 da ishlatadi) |
| W0-B2-08 | Limitator testi barqaror (grant vaqti o'lchanadi, `maxConcurrency:1`) | `tests/unit/hemis/http-mock.test.ts` | — | BR-03(b) | 20/20 |
| W0-B2-09 | Env zod (start): `APP_ORIGIN` majburiy, `DEV_*`/`TEST_*` prod'da taqiq, `ALLOW_PLAIN_SECRETS`, emergency allowlist; nomlar ro'yxati eksporti (D-107 uchun) | `src/server/security/env.ts` (yangi) | — | D-66, D-82, D-107, BR §5 L5, I-S11 | unit: har noto'g'ri kombinatsiya → aniq xabar |
| W0-B2-10 | Sozlamalar uchun real o'qish funksiyalari: `getIntegrationStatus()`, `getHemisRequestStats()`, ulanish testi ≤ 1/15 daq (server tomonda) | `src/server/settings/index.ts` | — | AR §6.7, AR T-06, I-39, I-40 | unit (15 daq ichida 2-test → keshdan, HEMIS mock 1 chaqiruv) |

### 6.2 B1 — ma'lumot / konfig / PGlite
| ID | Vazifa | Fayllar | Bog'liq | Qabul (AC) | Sinov |
|---|---|---|---|---|---|
| W0-B1-01 | Yagona vaqt moduli (`TZ`, `tashkentDate`, `academicYearStart`, `dayRange`, `TEST_NOW` faqat test rejimida); sync shu modulga o'tadi | `src/server/time.ts` (yangi), `src/server/sync/util.ts`, `tests/unit/sync/sync-fake.test.ts`, `tests/unit/time.test.ts` | — | BR-03(a), BR-15, T7 | `vi.setSystemTime` 23:59 / 00:01 / 04:59 Toshkent; 1-sentabr chegarasi; 20/20 |
| W0-B1-02 | PGlite yagona egasi: `.owner.pid` qulfi, migratsiya dev boot'da (`instrumentation.ts`), in-process worker `startInprocWorker()` (B3) chaqiruvi `DEV_INPROC_WORKER=true` da; vitest `memory://` majburiy | `src/db/{client,migrate,seed,pglite-lock}.ts`, `src/instrumentation.ts`, `vitest.config.*`, `tests/setup/no-file-db.ts` | W0-B3-02 | BR-14, D-64d, D-61d (doimiy yechim) | `tests/unit/db/pglite-lock.test.ts` (vaqtinchalik katalog, soxta tirik PID → aniq xato) |
| W0-B1-03 | Demo yo'q (DB tomoni): `seed/demo.ts`, `--demo`, `db:seed:demo` o'chiriladi; `purgeDemoData()` (`hemis_id < 0` + bog'liqlari, dry-run standart, audit) | `src/db/seed/{demo.ts→o'chir,purge-demo.ts,index.ts}`, `src/db/seed.ts` | W0-B2-06 (route) | D-62d, D-79, I-D02 | unit (E-UNIT'da demo qatorlar → purge → 0, real qatorlar daxlsiz); gate: E-REAL'da `hemis_id<0` = 0 |
| W0-B1-04 | Loyiha konfiglari: `distDir = NEXT_DIST_DIR ?? ".next"`, `serverActions.allowedOrigins` = APP_ORIGIN host; ESLint: jsx-a11y strict, mock/fixture import taqiqi (`src/**`), token qoidalari (hex/`text-[`/`rounded-[`/`shadow-[`/`text-white` className'da), SQL `current_date`/`::date` taqiqi, o'zbekcha literal (allowlist bilan; 1-kun `warn`, W0 oxirida `error`); `postcss` ogohlantirishi; skriptlar `gate`, `env:example`, `db:seed:demo` olib tashlanadi | `next.config.ts`, `eslint.config.mjs`, `postcss.config.mjs`, `package.json` | — | D-63d, D-99, BR-32, FE-30, I-S10, S-12 | `NEXT_DIST_DIR=.next-ci npm run build` dan oldin/keyin `.next` mtime o'zgarmaydi (Q tekshiradi); lint 0/0 |
| W0-B1-05 | Migratsiyalar: `sessions.auth_method` CHECK `+dev`; `user_roles (role, scope_kind)` CHECK; `users.employee_id` FK `on delete set null` | `drizzle/00xx_*.sql`, `src/db/schema/*` (auth.ts dan tashqari) | W0-B2-06 (auth.ts) | BR-07, BR-25 | `PGLITE_DIR=.data/pglite-qa db:migrate` ×2 idempotent (D-73); `drizzle-kit check` drift 0 |
| W0-B1-06 | Persona tanlash (deterministik, faqat real yozuvlardan: eng ko'p faol talabali tyutor, eng katta fakultet va h.k.), xaritani qaytaradi; talaba/tyutor YARATMAYDI | `src/db/seed/personas.ts` | — | D-81 | unit: 2 marta → bir xil xarita; prod → rad |
| W0-B1-07 | `.env.example` yozib chiqarish (o'qimasdan) env zod kalitlaridan | `scripts/env-example.ts` | W0-B2-09 | D-107, I-30 | skript chiqishi = `env.ts` kalitlari to'plami (unit, faylni o'qimasdan) |

### 6.3 B3 — servislar / API / ishlar
| ID | Vazifa | Fayllar | Bog'liq | Qabul (AC) | Sinov |
|---|---|---|---|---|---|
| W0-B3-01 | Users kontrakti yagona: `UserDto/RoleDto` `docs/API.md` da, tiplar `src/server/org/index.ts` dan eksport (UI `import type`) | `docs/API.md`, `src/server/org/{users,index}.ts` | — | BR-02, FE-18 | W0-F3-01 bilan typecheck 0 |
| W0-B3-02 | Sinxron API + in-process ishchi: `GET /api/v1/sync/status` (har resurs: oxirgi run, davomiylik, qo'shildi/yangilandi/xato, keyingi reja, xatolar, HEMIS so'rov/daq, oxirgi 429), `POST /api/v1/sync/run` (RBAC `sync:run`, Origin, audit, dedupe, 202; dev — in-process, prod — navbat) | `src/app/api/v1/sync/**`, `src/server/jobs/{inproc.ts,*}`, `src/server/monitoring/hemis-requests.ts` | W0-B2-10 | BRIEF "FAQAT REAL MA'LUMOT", I-41, I-D03, AR §7.7 | integratsiya (HEMIS mock): run → status polling → yakun; parallel 2 run → 1 (dedupe) |
| W0-B3-03 | Strukturali log `{time,level,requestId,module,event,ms}` — barcha servis/route; auth xatolarida ham requestId | `src/server/log.ts` (yangi), `src/server/http/*` | — | BR §6.5, BR-30, ENG-STD §5 | unit: log PII regex 0 |
| W0-B3-04 | CSV "yolg'oni" yopiladi: `format=csv` → 400 (to'liq eksport W1-B3-06) | `src/server/http/query.ts` | — | BR-16 (oraliq) | route testi 400 |
| W0-B3-05 | `+5h` offset → `@/server/time` | `src/server/http/service.ts` | W0-B1-01 | BR-15 | T7 bilan birga |
| W0-B3-06 | Fault injection `withFault(scope, fn)` (faqat `TEST_FAULTS=1` + devGuard) — servis kirishlarida | `src/server/testing/faults.ts` (yangi), servis `index.ts` lari | W0-B2-06 | D-80, S-09 | unit: prod/`TEST_FAULTS` yo'q → no-op |

### 6.4 F1 — UI kit / qobiq / login
| ID | Vazifa | Fayllar | Bog'liq | Qabul (AC) | Sinov |
|---|---|---|---|---|---|
| W0-F1-01 | Xato chegaralari: root/`(app)` `not-found`, `error` (EmptyState + requestId + reset), `global-error`, 403 `Forbidden`, `/no-access`; `EmptyState` server + `RetryButton` client | `src/app/{not-found,error,global-error}.tsx`, `src/app/(app)/{error,not-found}.tsx`, `src/app/(app)/no-access/**`, `src/components/ui/{EmptyState,RetryButton}.tsx` | — | FE-05, FE-15 (umumiy), FE-22, DM §1.6, AR §0.5 | `tests/e2e/shell/errors.spec.ts` (o'zbekcha 404 qobiq ichida, error requestId) |
| W0-F1-02 | O'lik havola yo'q: `NavItemDef.ready` + flag; tayyor bo'lmagan band ko'rinmaydi | `src/components/shell/nav.ts` | — | FE-02, KP-G-1, B-10, DM-G-02 | `tests/e2e/cross/links.spec.ts` (har rol × har band → 200) |
| W0-F1-03 | Tokens v2 ulanishi (`@theme` mapping), mavzu inline nonce skripti (FOUC yo'q), "Tizim" standart, D-97 shrift steki, `te_density` cookie | `src/app/globals.css`, `src/app/layout.tsx` | W0-D1-01 | DR-R-04, DR-R-03 (D-97), FE-37, FE-40, DV2 §9 | skrinshot (dark birinchi yuklash), axe |
| W0-F1-04 | UI kit 3-qism: Tooltip, DropdownMenu, SegmentedControl, Checkbox/Switch/RadioGroup, ConfirmDialog, Sheet, Count; DataTable/ChartCard/LangSwitch ichidagi nusxalar shularga almashadi | `src/components/ui/*` | W0-D1-01 | DR-SH-4, DV2 §6.11, §6.22, §6.23, §11 bosqich 2 | `/dev/ui` holat matritsasi skrinshoti, axe, klaviatura (Esc, Tab, ↑↓) |
| W0-F1-05 | Grafik dvigateli: `useChartSize` (haqiqiy px, shrift masshtablanmaydi), `ChartTooltip` + klaviatura, bo'sh/0/1 element holatlari, v2 palitra, formatlar | `src/components/ui/{chart.ts,BarChart.tsx,Donut.tsx,ChartCard.tsx,ChartTooltip.tsx,useChartSize.ts,Legend.tsx}` | W0-D1-01 | DR-G-1…G-5, G-7, DV2 §4, §8 (1–4, 6) | vizual: har grafik × {bo'sh, 1, 30} × {360, 720}; "Jadval ko'rinishi" mavjud |
| W0-F1-06 | StatCard v2 (trend, `asOf` majburiy), PageHeader, `DataFreshness`, Table/DataTable a11y (stretched link, ustunlar menyusi fokus, skelet 300 ms) | `src/components/ui/{Card,PageHeader,DataFreshness,Table,DataTable,Avatar}.tsx` | W0-F1-04 | DV2 §6.4–6.7, DM Q-1, FE-07a, FE-25, FE-29, FE-31, DR-H-2/H-3 | unit (`asOf` siz → test fail), axe, klaviatura (qatorda 1 tab to'xtashi) |
| W0-F1-07 | Qobiq: statik qism server, orollar client; UserMenu `aria-haspopup/expanded` + scope matni; topbar `SyncIndicator`; DEV LOGIN banneri; stale banner sloti | `src/components/shell/*` | W0-B3-02 | FE-23, FE-26, DR-SH-3, I-D03, D-81 | skrinshot, axe, client JS hajmi (`.next-ci`) |
| W0-F1-08 | Login sayqali: `aria-invalid`, `isLoginErrorCode`, devGuard bo'lsa "DEV: rol bilan kirish" bloki | `src/app/login/**` | W0-B2-06 | AR §1.7 #1–8, DR-L-5, FE-41 | `tests/e2e/auth/login.spec.ts` |
| W0-F1-09 | Bildirishnomalar mock'siz (`mock.ts` o'chiriladi; servis yo'q bo'lsa to'g'ri bo'sh holat) | `src/components/shell/notifications/**` | — | D-79, PV F-12 | no-mock testi |
| W0-F1-10 | `/dev/ui` galereya — neytral kontent, har komponent holat matritsasi, light/dark | `src/app/dev/ui/**` | W0-F1-04…06 | D-96, DV2 P4 | vizual baseline |
| W0-F1-11 | i18n infra: `getStrings(locale)` server, modul katalog qolipi | `src/components/ui/{i18n.tsx,strings.ts}` | — | FE-08 (infra), D-110 | unit |
| W0-F1-12 | `urlState` — D-83 lug'ati bo'yicha parse/serialize (noma'lum → tashlanadi + chip), `listQuery` birlashtiriladi | `src/components/ui/{urlState,listQuery}.ts` | — | D-83, S-06 | property test (round-trip) |

### 6.5 F2, F3 — sintetik ma'lumotdan voz kechish
| ID | Vazifa | Fayllar | Bog'liq | Qabul (AC) | Sinov |
|---|---|---|---|---|---|
| W0-F2-01 | Loader'lar B3 servislariga (`monitoring/dashboard`, `org/tutors`, `students`, `visits`); servis yo'q joyda to'g'ri holat; `__fixtures__/synthetic.ts`, `/dev/f2` o'chiriladi | `src/components/{dashboard,tutors,visits}/**/{load,data}.server.ts`, `src/components/tutors/__fixtures__/**`, `src/app/dev/f2/**` | — | DM-G-01, PV F-01, FE-04, D-79 | no-mock 0; E-REAL smoke: kartalar servis natijasiga teng |
| W0-F2-02 | Ichki reja matnlari ("Sprint N") yo'q; mavjud bo'lmagan sahifaga drill-down yashirin; `h1→h2→h3`; `/me` "Yakuniy" = success | `src/components/dashboard/{DashboardView,Overview,charts}.tsx`, `src/app/(app)/{me,tutors}/**` | W0-F1-02 | FE-17, FE-07b, DM-G-02, DM-G-15, PV F-07 | axe `heading-order`, links spec |
| W0-F3-01 | UsersView B3 tiplariga | `src/components/settings/{UsersView,types}.tsx/ts`, `src/app/(app)/settings/users/page.tsx` | W0-B3-01 | BR-02, FE-03 | typecheck 0 |
| W0-F3-02 | Sozlamalar va KPI mock'lari o'chiriladi (real B2/B3 o'qish; KPI paneli W2 gacha "KPI davri hali ochilmagan"); `/dev/{kpi-panel,settings,_f3}` o'chiriladi | `src/components/settings/{mock,api.server}.ts`, `src/components/kpi/{mock,api.server}.ts`, `src/app/dev/{kpi-panel,settings,_f3}/**` | W0-B2-10, W0-B3-02 | D-79, AR §6.9/§7.9/§8.9, AR T-05 (rad) | no-mock 0, settings e2e |
| W0-F3-03 | `/settings/sync` real: resurslar jadvali, xatolar, HEMIS so'rov/daq, oxirgi 429, "Hozir sinxronlash" (tasdiq, busy, polling) | `src/app/(app)/settings/sync/**`, `src/components/settings/Sync*.tsx`, `RunSyncButton.tsx` | W0-B3-02 | AR §7.7, BRIEF real-data, I-D03 | `tests/e2e/settings/sync.spec.ts` (E-E2E, HEMIS mock) |

### 6.6 D1, D2, Q
| ID | Vazifa | Fayllar | Bog'liq | Qabul (AC) | Sinov |
|---|---|---|---|---|---|
| W0-D1-01 | DESIGN-V2 → `DESIGN.md` v2.0; `tokens-v2` qiymatlari `tokens.css` ga (nomlar saqlanadi), yangi tokenlar (elevation e0–e4, motion, dv-slotlar, `--te-on-*`, `--te-chart-h`, `--te-auth-w`, `text-2xs ≥ 11px`), `@theme` mapping | `docs/DESIGN.md`, `docs/design/**`, `src/styles/{tokens,globals}.css` | — | D-98, DV2 §1–§3, §9, DR-C-1…C-9, FE-35, FE-38 | `tests/unit/styles/contrast.test.ts` (D1) — barcha juftliklar WCAG chegarasida |
| W0-D1-02 | Vizual review checklist (har ekran: P1–P7 tamoyillari, ritm, ierarxiya, holatlar, dark) | `docs/design/VISUAL-REVIEW.md` | — | G4 | — |
| W0-D2-01 | `UX.md` va `docs/pages/*` qarorlarga moslash (D-79, D-83…D-90, D-100…D-102): demo/mock bandlari, URL lug'ati, raqam formati, CSV, freshness, tab tartibi, "Mening KPI", 1000 belgi, `/no-access`, e2e muhiti | `docs/UX.md`, `docs/pages/*.md` | — | DM §9 T-01…T-10, KP §0.13, AR §15 | `grep -E "ALLOW_FIXTURE_DATA|db:seed:demo|source: \"mock\"" docs/pages` = 0 |
| W0-Q-01 | E2E harness: config (E-E2E `webServer`), `axe.ts`, `shots.ts`, `crawl.ts`, `login.ts` (dev-login), `perf.ts`, `hemis.ts` (mock hisoblagich); E-E2E seed | `tests/e2e/{playwright.config.ts,_harness/**,seed/**}` | W0-B1-04, W0-B2-06, W0-B3-06 | D-80, D-99 | harness o'z testi: bo'sh sahifa axe, skrinshot, crawl |
| W0-Q-02 | Sifat testlari: no-mock, tokens/literal, marshrutlar ↔ nav | `tests/quality/*.test.ts` | W0-B1-04 | S-01, S-12 | `npm test` ichida |
| W0-Q-03 | Cross spec'lar: links, no-hemis, secrets, smoke-real (E-REAL), T10 smoke (dev-login: tyutor → /me; admin → rol berish) | `tests/e2e/cross/**` | W0-Q-01 | BR T10, S-08, S-15 | 2 ketma-ket yashil |
| W0-Q-04 | ARCH §3.1/§16 ni D-95/D-78 ga moslash; ISSUES yangilash (BR/FE topilmalari ID bilan) | `docs/ARCHITECTURE.md`, `docs/board/ISSUES.md` | — | D-95 | — |

**G-W0 (qo'shimcha aniq mezonlar):** 3 ta curl (`/`, `/tutors`, `localhost:3200/login`) to'g'ri; T1–T9 yashil, T10 E-E2E da yashil; `/login`, `/dev/ui`, `/no-access`, 404 — matritsa + D1/D2 imzosi; ISSUES'da BR-01…06, FE-01…05, I-36, I-S01…S05, I-D02, I-D03 **yopilgan** (Q tasdig'i).

---

## 7. W1 — Barcha sahifalar spetsifikatsiya bo'yicha (dashboard/monitoring · odamlar/tashriflar · sozlamalar/auth/yordam)

Taxminiy davomiylik: ~2 hafta. Kritik yo'l: **B1 snapshot/metrikalar → B3 API → F2 sahifalar**. B3 eng yuklangan ega — tartib: W1-B3-03 → 01 → 02 → 05 → 09 → qolganlari.

### 7.1 B1
| ID | Vazifa | Fayllar | Bog'liq | Qabul (AC) | Sinov |
|---|---|---|---|---|---|
| W1-B1-01 | `metrics:build` + `snapshot_batches(date,status)` (asOf = oxirgi to'liq batch), `metric_defs.sort_order`, kontrakt bucketlari yarim ochiq, GPA 0 → null | `src/server/sync/metrics/**`, `src/db/schema/monitoring.ts`, `src/db/seed/metric-defs.ts`, `drizzle/*` | — | DM-G-05, DM-G-06, DM-G-13, DQ-01/02/05, BR-17, D-109, D-65d | integratsiya: qisman batch → asOf o'zgarmaydi; bucket yig'indisi = jami |
| W1-B1-02 | Talaba darajasidagi metrikalar `student_metrics` (davomat soat bo'yicha, GPA, qarz, kontrakt) + sinxron resurslari (limitator orqali, tunda to'liq) | `src/db/schema/students.ts`, `src/server/sync/resources/*`, `drizzle/*` | — | PV F-08, DQ-04, D-87, D-49, S-09 (D-104) | integratsiya (HEMIS mock): incremental, 429 → pauza |
| W1-B1-03 | Tyutor JWT ma'lumotlari (kirish, task, ijtimoiy faollik, arizalar) — faqat tokeni borlar, qamrov hisoblanadi | `src/server/sync/resources/tutor-*.ts` | W1-B2-01 | DM §1.3 "qisman", PV P6, Q-17 standart | integratsiya: tokensiz tyutor → `null`, qamrov `n/N` |
| W1-B1-04 | `sync:tutor_groups_from_profile` handleri | `src/server/sync/resources/assignments.ts` | W1-B2-01 | D-76, BR-18 | payload'da token/PINFL yo'q testi |
| W1-B1-05 | Tashrif modeli: `client_request_id` UNIQUE(tutor_id, …), `living_check jsonb`, `deleted_reason`, `visit_files`; `student_profile_ext.sport_rank` | `src/db/schema/{visits,students}.ts`, `drizzle/*` | — | BR-11, PV F-06, F-10, D-94, D-104 | migratsiya ×2 idempotent |

### 7.2 B2
| ID | Vazifa | Fayllar | Bog'liq | Qabul (AC) | Sinov |
|---|---|---|---|---|---|
| W1-B2-01 | Tyutor login → `enqueue(sync:tutor_groups_from_profile)` (dedupe `tutor_groups:<userId>`) | `src/server/auth/flows.ts` | — | BR-18, D-76 | login → `jobs` da 1 qator |
| W1-B2-02 | HEMIS client: host allowlist, tana o'qish chegarasi, timeout clamp, DB soati (`clock_timestamp`), `uniqueLogin` on conflict, `type` yo'qligi metrikasi; OAuth limit D-108 | `src/server/hemis/{http,limiter}.ts`, `src/server/auth/{identity,flows}.ts`, `src/server/security/rate-limit.ts` | — | BR-13, BR-19, BR-21, BR-22, BR-26, I-S07, I-S14 | T2; 100 brauzer bitta IP → hammasi 302 |
| W1-B2-03 | Maintenance DB rejimi + `/api/auth/hemis/**` ozod + `Retry-After`; `error=config` | `src/middleware.ts`, `src/server/settings/index.ts`, `src/server/auth/flows.ts` | — | AR T-01, T-04 (D-112), AR §1.7 #7, §3.7 | `tests/e2e/auth/maintenance.spec.ts` |
| W1-B2-04 | Upload-guard (magic bytes, EXIF tozalash, ≤ 10 MB) — tashrif foto/akt uchun | `src/server/security/upload-guard.ts` | — | D-32, D-94, SR-UP-* | unit (soxta kengaytma, EXIF GPS olib tashlangan) |
| W1-B2-05 | Kontakt/foto ko'rish auditi va `read_sensitive` tekshiruvi umumiy helper | `src/server/rbac.ts` | — | D-93, BR-10, BR-27 | T6 (B3 bilan) |

### 7.3 B3
| ID | Vazifa | Fayllar | Bog'liq | Qabul (AC) | Sinov |
|---|---|---|---|---|---|
| W1-B3-01 | Dashboard API: overview filtrlari, `meta.sources/warnings/coverage`, DQ-01…06, "Xavf guruhida", median yuklama, risk `null`; `/dashboard/{risk,social,rating,tutor-kpi}` | `src/server/monitoring/{dashboard,overview-real,freshness,invariants}.ts`, `src/app/api/v1/dashboard/**`, `docs/API.md` | W1-B1-01, W1-B3-03 | DM AC-OV-01…13 (server qismi), AC-RISK/SOC/RAT (server), DM-G-03/04/10/11/12, D-88, D-89, D-65d, D-66d | integratsiya: DQ invariantlari, dekan scope (Q-7), `null` vs `0` |
| W1-B3-02 | Monitoring API: 9 tab, `sort_order`, scope jami, qatorda `snapshotDate`, `?date`, delta, `asOfByMetric`, scope filtri | `src/server/monitoring/service.ts`, `src/app/api/v1/monitoring/**` | W1-B1-01 | AC-MON-*, DM §4.R, DM-G-06/07/08, BR-17 | integratsiya: jami qatori = qatorlar yig'indisi (scope) |
| W1-B3-03 | Yagona `visitCoverage(scope, window)` (onlayn hisoblanmaydi) — dashboard, monitoring, `/visits`, `/me` (KPI W2) | `src/server/visits/coverage.ts` | — | DQ-09, DM-G-09, PV F-02, D-87 | unit: 4 chaqiruvchi bir xil natija |
| W1-B3-04 | Ishlar: `risk:score` v1, `anomaly:check` (DQ, `tutor_overload`, biriktirish xatosi ehtimoli, `attendance_gap`, `stale_sync`, `kpi_coverage_low`) | `src/server/{anomalies,jobs}/**` | W1-B1-01 | DM §1.4, DM §9 T-08, ARCH §11.1, D-89 | integratsiya (E-E2E seed anomaliyalari aniqlanadi) |
| W1-B3-05 | Students/visits: sezgir qism ajratish, `createVisit` idempotent, PATCH/DELETE sabab bilan, fayllar, ro'yxatda geo faqat ruxsat bilan, `getStudent` parallel, deshifr xatosi signali, audit tx (fail-closed), takror util'lar umumlashtiriladi | `src/server/{students,visits}/**`, `src/server/http/query.ts` | W0-B2-07, W1-B1-05, W1-B2-05 | BR-09/10/11/23/24/27, PV F-03/F-10, D-92, D-93, D-94 | T6; 2× POST bir kalit → 1 qator |
| W1-B3-06 | CSV eksport (D-85): `csv()` util, ruxsat, rate-limit 20/soat, audit, sezgir ustunlar checkbox bilan | `src/server/http/{csv,query}.ts`, ro'yxat route'lari | — | BR-16, D-85, DM §1.7 | T8 |
| W1-B3-07 | Arizalar API, bildirishnomalar (sessiya bo'yicha, `markRead`), qidiruv (⌘K, scope bilan) | `src/server/{applications,notify,search}/**`, `src/app/api/v1/{applications,notifications,search}/**` | W1-B1-03 | PV P6§7, P8§7, PV F-12, DV2 §6.3 | integratsiya + scope 404 |
| W1-B3-08 | Sozlamalar API: flaglar (`version`), integratsiyalar (+test → B2 throttle), audit ro'yxati, risk-rules GET yagona shakl, HEMIS stats | `src/app/api/v1/settings/**`, `src/server/org/**` | W0-B2-10 | AR §5.7, §6.7, §8.7, §11.7 (o'qish), §12.7, DM-G-19 | route testlari, 409 |
| W1-B3-09 | Tyutorlar: ro'yxat (risk, gistogramma, tyutorsiz talabalar), profil tablari (guruhlar, monitoring, vazifalar, arizalar, tarix) | `src/server/org/tutors.ts`, `src/app/api/v1/tutors/**` | W1-B3-03 | PV P1§7, P2§7, PV F-11 | integratsiya, deterministik tartib |
| W1-B3-10 | "Asosiy signallar" (AI kartasi fallback, flag o'chiq) | `src/server/ai/**`, `src/app/api/v1/monitoring/signals/**` | W1-B3-04 | DM §4.0, AC-AI (fallback), D-111 | grounding: har raqam manbada bor |

### 7.4 F1
| ID | Vazifa | Fayllar | Bog'liq | Qabul (AC) | Sinov |
|---|---|---|---|---|---|
| W1-F1-01 | Topbar v2: ⌘K CommandPalette, PeriodPicker (`periodId`), Bell popover; til/mavzu → user menyu | `src/components/shell/{Topbar,CommandPalette,PeriodPicker,BellPopover}.tsx` | W1-B3-07 | DV2 §6.3, DR-SH-1, UX §1.1 | `tests/e2e/shell/topbar.spec.ts` [K] |
| W1-F1-02 | Sidebar v2 + Workspace kartasi (OTM, davr, sinxron) | `src/components/shell/Sidebar*.tsx` | — | DV2 §6.2, DR-SH-2 | skrinshot (collapsed/expanded/mobil sheet) |
| W1-F1-03 | Kit 4-qism: Combobox, DateRangePicker, FileDropzone, Timeline, Sparkline, LineChart, Histogram, Heatmap | `src/components/ui/*` | — | DV2 §6.19–6.20, §8.5, DR-SH-4 | `/dev/ui` matritsa, axe, klaviatura |
| W1-F1-04 | `/notifications` real; `/help` (`docs/help/**` dan statik) | `src/app/(app)/{notifications,help}/**`, `src/components/shell/notifications/**` | W1-B3-07, W1-D2-02 | PV P8§7, AR §14.7 | `tests/e2e/shell/{notifications,help}.spec.ts` |
| W1-F1-05 | Global klaviatura (`J/K`, `G`+harf, `?` modal) | `src/components/shell/Keyboard*.tsx` | — | UX §3.6, DV2 P5 | [K] e2e |
| W1-F1-06 | `tests/e2e/{auth,shell}/**` to'ldirish (AR §1–§3 e2e ro'yxati) | `tests/e2e/{auth,shell}/**` | W0-Q-01 | AR §1.7, §2.7, §3.7 | 2 ketma-ket yashil |

### 7.5 F2
| ID | Vazifa | Fayllar | Bog'liq | Qabul (AC) | Sinov |
|---|---|---|---|---|---|
| W1-F2-01 | `/` → `landingPath` | `src/app/(app)/page.tsx` | W0-B2-05 | AC-HOME-01…06 | `tests/e2e/dashboard/home.spec.ts` |
| W1-F2-02 | `/dashboard/overview` to'liq: filtrlar (urlState), StatGrid, grafiklar (F1), invariant ogohlantirishlari, freshness, CSV/bosma, Suspense streaming, tabga xos skelet | `src/app/(app)/dashboard/**`, `src/components/dashboard/**` | W1-B3-01 | AC-OV-01…13, DM Q-1…Q-11, DM-G-17/18/20, FE-19 | `dashboard-overview.spec.ts`, matritsa |
| W1-F2-03 | `/dashboard/{tutor-kpi (ramka + no-period), risk, social, rating}`; tab tartibi D-102 | shu | W1-B3-01 | AC-RISK-*, AC-SOC-*, AC-RAT-*, DM-G-03, DM-G-24 | `dashboard-{risk,social,rating}.spec.ts` |
| W1-F2-04 | `/monitoring/[tab]` 9 tab + "Asosiy signallar" kartasi, sticky F.I.O (390) | `src/app/(app)/monitoring/**`, `src/components/monitoring/**` | W1-B3-02, W1-B3-10 | AC-MON-*, DM §4.R, §4.0 (fallback) | `monitoring-{frame,tabs,ai}.spec.ts` |
| W1-F2-05 | `/tutors`, `/tutors/[id]` (8 tab, Arizalar va Tarix yangi) | `src/app/(app)/tutors/**`, `src/components/tutors/**` | W1-B3-09 | PV P1§7, P2§7 | `tutors-list.spec.ts`, `tutor-card.spec.ts` |
| W1-F2-06 | `/students/[id]` (8 tab; sezgir maydonlar faqat ruxsat bilan) | `src/app/(app)/students/**`, `src/components/students/**` | W1-B3-05, W1-B1-02 | PV P3§7, D-93 | `student-card.spec.ts` (leadership'da sezgir yo'q) |
| W1-F2-07 | `/visits`, `/visits/new`, `/visits/[id]/edit` (geo, foto/akt, idempotent `clientRequestId`, PII'siz qoralama, Server Action) | `src/app/(app)/visits/**`, `src/components/visits/**` | W1-B3-05, W1-B2-04, W1-F1-03 | PV P4§7, P5§7, D-94 | `visits-{list,create}.spec.ts` (geo mock, 2× bosish → 1 yozuv) |
| W1-F2-08 | `/applications`, `/me`, `/me/students`, `/me/tasks` ("Bugungi reja") | `src/app/(app)/{applications,me}/**`, `src/components/{applications,me}/**` | W1-B3-07 | PV P6§7, P7§7 | `applications.spec.ts`, `me.spec.ts` |
| W1-F2-09 | Umumiylashtirish: `DataTable`/`ChartCard` ga o'tish, vaqtinchalik nusxalar o'chiriladi, zone'lar API'dan, `generateMetadata`, sanalar `formatDate`, katalog matnlari | `src/components/{dashboard,tutors,visits}/**` | W0-F1-04…06, W0-F1-12 | FE-06, FE-10, FE-24, FE-27, FE-28, FE-32, FE-36, DM-G-19 | `tests/quality/tokens.test.ts`, lint |
| W1-F2-10 | Consistency: bitta tyutor qamrovi `/dashboard`, `/monitoring/visits`, `/visits`, `/me` da bir xil | `tests/e2e/people/consistency.spec.ts` | W1-B3-03 | DQ-09, PV §11 | 2 ketma-ket yashil |

### 7.6 F3
| ID | Vazifa | Fayllar | Bog'liq | Qabul (AC) | Sinov |
|---|---|---|---|---|---|
| W1-F3-01 | `/settings/users` to'liq (Server Actions, 409, D-61 bo'yicha filtr, identity tasdig'i) | `src/app/(app)/settings/users/**`, `src/components/settings/Users*.tsx` | W1-B3-08 | AR §5.7 | `tests/e2e/settings/users.spec.ts` |
| W1-F3-02 | `/settings/integrations` (callback faqat o'qish + nusxa; prod qatori "tasdiqlanmagan"; test ≤ 1/15 daq; sir DOM'da yo'q) | `src/app/(app)/settings/integrations/**` | W1-B3-08 | AR §6.7, AR T-06/T-07 | `integrations.spec.ts` + secrets grep |
| W1-F3-03 | `/settings/sync` + "Anomaliyalar" tabi | `src/app/(app)/settings/sync/**` | W1-B3-04 | AR §7.7 | `sync.spec.ts` |
| W1-F3-04 | `/settings/features` + texnik xizmat (flag bog'liqliklari) | `src/app/(app)/settings/features/**` | W1-B3-08, W1-B2-03 | AR §8.7, AR T-08 | `features.spec.ts` |
| W1-F3-05 | `/settings/audit`, `/settings/risk-rules` (o'qish) | `src/app/(app)/settings/{audit,risk-rules}/**` | W1-B3-08 | AR §11.7 (o'qish), §12.7 | `audit.spec.ts`, `risk-rules.spec.ts` |

### 7.7 D1, D2
| ID | Vazifa | Fayllar | Bog'liq | Qabul | Sinov |
|---|---|---|---|---|---|
| W1-D1-01 | Har W1 ekrani vizual review; bo'sh holat ikonlari/illyustratsiya tokenlari; chart palitrasi amalda | `docs/design/**`, `src/styles/**` | F2/F3 sahifalari | G4, DR §8, §10 | imzo jadvali D1.md da |
| W1-D2-01 | Persona yo'llari (tyutor, dekan, rahbariyat, admin) — skript bilan qo'lda o'tish, topilmalar ISSUES'ga | `docs/board/D2.md` | W1 sahifalari | UX §2 | — |
| W1-D2-02 | `/help` mazmuni (rollar bo'yicha qisqa yo'riqnoma, sinxron, HEMIS kirish) | `docs/help/**` | — | AR §14 | F1 sahifasida ko'rinadi |

**G-W1 qo'shimcha:** E-REAL da 9 monitoring tab va 5 dashboard tab ochiladi, invariant ogohlantirishlari "jim" emas; perf byudjeti birinchi o'lchovi (§3 G6) — chetga chiqish ISSUES'ga (W4 da majburiy).

---

## 8. W2 — KPI moduli to'liq (Sprint 2)

Taxminiy davomiylik: ~1.5 hafta. Birinchi ish — dvigatel to'g'riligi (36/37 → 37/37), chunki noto'g'ri toifa intizomiy oqibatli.

| ID | Ega | Vazifa | Fayllar | Bog'liq | Qabul (AC) | Sinov |
|---|---|---|---|---|---|---|
| W2-B3-01 | B3 | N1 golden fiksturalarini ulash (37 holat) + I-29 (`656-18` → `not_evaluated`, D-56) | `tests/unit/kpi/golden-normative.test.ts`, `src/server/kpi/engine/**` | — | KP-G-4, KP-G-5, D-56, ARCH §15.5 | 37/37; engine coverage ≥ 95% (Q-20 javobigacha — qo'lda filial ro'yxati) |
| W2-B1-01 | B1 | KPI sxemasi (§6 #29–53) + seed `vm656`, `otfiv501` (barcha bloklar `commission`, D-57), `internal_b` | `src/db/schema/kpi*.ts`, `src/db/seed/kpi-*.ts`, `drizzle/*` | — | KP-G-2, D-57, D-16, D-21, D-22 | migratsiya ×2; N1 seed ko'rigi |
| W2-B1-02 | B1 | `kpi_input_snapshots` builder; `kpi_participants.student_count` davr ochilganda qotiriladi; ish kalendari jadvali | `src/server/sync/kpi-inputs/**`, `src/db/schema/*` | W2-B1-01, W1-B1-02 | KP §0.14, D-58 | integratsiya |
| W2-B2-01 | B2 | Dalil upload-guard (makros, ≤ 10 fayl), `files → evidence → submission → tutor` scope zanjiri; dekan faqat `kpi.dean_precheck` flag bilan (`precheck_note|return`); `kpi.contest.read/apply` | `src/server/security/upload-guard.ts`, `src/server/rbac.ts` | — | D-23, D-32, D-45, KP-G-11, I-27, SR-AZ-04 | unit + scope 404 |
| W2-B3-02 | B3 | Modellar/versiyalar/validate/**deterministik** simulyatsiya/publish; og'irliklar (hujjat №) | `src/server/kpi/{models,weights}/**`, `src/app/api/v1/kpi/models/**` | W2-B1-01 | KP P1§7, P2§7, P3§7, D-106 (B-2) | integratsiya; simulyatsiya 2× = bir xil |
| W2-B3-03 | B3 | Davrlar: kesishma taqiqi, ochish tekshiruvi (yuklama, guruhlar > 15 — D-89), yopish checklisti (`over_norm` bayonnoma), qayta ochish | `src/server/kpi/periods/**` | W2-B1-02 | KP P4§7, D-58, D-89 | 400/409 testlari |
| W2-B3-04 | B3 | Dalil holat mashinasi, SLA (18:00 kesimi → keyingi ish kuni), review navbati (parallel olish 409, 5 s bekor qilish), flaglar | `src/server/kpi/{submissions,review,flags}/**` | W2-B2-01 | KP P5§7, P6§7, D-22, D-23, D-39, D-106 (B-3/B-4) | soxta soat bilan SLA; parallel olish |
| W2-B3-05 | B3 | Natijalar API + `meta.invariants` (buzilsa eksport bloklanadi), `kpi:recalc*`; tahlil paneli DTO | `src/server/kpi/results/**`, `src/app/api/v1/kpi/results/**` | W2-B3-01 | KP P7§7, P8§7, P9§7, KP §0.14 | invariant testi |
| W2-B3-06 | B3 | Qatnashuvchilar va ish kalendari API (`due_at` qayta hisob — ixtiyoriy checkbox, standart o'chiq) | `src/server/kpi/participants/**`, `src/app/api/v1/settings/{participants,calendar}/**` | W2-B1-02 | AR §9.7, §10.7, AR T-16 | integratsiya |
| W2-F1-01 | F1 | KPI primitivlari: KpiScaleBar, KpiGauge, KpiCategoryBadge, ZoneValue, SlaIndicator, Stepper, FormRenderer (`fields_schema`) | `src/components/ui/*` | — | DV2 §6.16–6.18, D-47 | `/dev/ui` matritsa, axe |
| W2-F3-01 | F3 | `/kpi/models`, konstruktor `/kpi/models/[id]/versions/[v]`, `/kpi/models/weights` | `src/app/(app)/kpi/models/**`, `src/components/kpi/**` | W2-B3-02, W2-F1-01 | KP P1§7, P2§7, P3§7 | `tests/e2e/kpi/kpi-{models,builder}.spec.ts` |
| W2-F3-02 | F3 | `/kpi/periods`, `/kpi/periods/[id]` | `src/app/(app)/kpi/periods/**` | W2-B3-03 | KP P4§7 | `kpi-period-*.spec.ts` |
| W2-F3-03 | F3 | `/kpi/my` ("Mening KPI") + dalil drawer (`open=submission:<id>`) | `src/app/(app)/kpi/my/**` | W2-B3-04 | KP P5§7, D-106 (B-7) | `kpi-golden-path.spec.ts` (1-qism) |
| W2-F3-04 | F3 | `/kpi/review`, `/kpi/review/flags` (klaviatura T/A/R/⇧R/U/V) | `src/app/(app)/kpi/review/**` | W2-B3-04 | KP P6§7 | `kpi-review-*.spec.ts` [K] |
| W2-F3-05 | F3 | `/kpi/results` + `KpiAnalysisPanel` real (flag taklifi, bosma) | `src/app/(app)/kpi/results/**`, `src/components/kpi/**` | W2-B3-05 | KP P7§7, P9§7, KP-G-6, KP-G-7 | `kpi-results.spec.ts` |
| W2-F3-06 | F3 | `/settings/participants`, `/settings/calendar` | `src/app/(app)/settings/{participants,calendar}/**` | W2-B3-06 | AR §9.7, §10.7 | e2e |
| W2-F2-01 | F2 | `/dashboard/tutor-kpi` (F3 paneli, qulflangan tartib, teng o'rin) | `src/app/(app)/dashboard/**`, `src/components/dashboard/**` | W2-B3-05, W2-F3-05 | KP P8§7, AC-KPI-01…07, D-86 | `dashboard-tutor-kpi.spec.ts` |
| W2-F2-02 | F2 | `/me` KPI kartasi (progress, muddat, qaytarilganlar, A/toifa) | `src/app/(app)/me/**`, `src/components/me/**` | W2-B3-05 | KP-G-9, KP P5 §3 | `me.spec.ts` |
| W2-D2-01 | D2 | KPI UX ko'rigi (tasdiqlash oqimi, holat matnlari, "Mening KPI") | `docs/UX.md` | W2 sahifalari | KP §0.4, D-46 | persona yo'li (tyutor, komissiya, rais) |

**G-W2 qo'shimcha:** golden 37/37; `kpi-golden-path` (admin davr ochadi → tyutor dalil → komissiya qaytaradi → tuzatish → tasdiq → rais yopadi → natija) E-E2E da 2 ketma-ket yashil; N1 seed imzosi; KPI 1.1 qamrovi = `/visits` qamrovi (DQ-09).

---

## 9. W3 — Reyting, so'rovnoma, hisobot, risk (Sprint 3)

| ID | Ega | Vazifa | Fayllar | Bog'liq | Qabul (AC) | Sinov |
|---|---|---|---|---|---|---|
| W3-B1-01 | B1 | Reyting snapshotlari va so'rovnoma sxemasi (ballot ⟂ response, vaqt bucket hafta/davr) | `src/db/schema/{rating,surveys}.ts`, `drizzle/*` | W2 | D-37, D-64, I-S12 | migratsiya |
| W3-B1-02 | B1 | Excel namuna maketi ma'lumotlari (N1 bilan): F ustunini ikki songa bo'lish, "kiritilmagan" | `src/server/sync/**`, `src/db/seed/**` | — | AR T-13 | N1 ko'rigi |
| W3-B2-01 | B2 | `te_survey` ballot kaliti `HMAC(key, survey_id:h)`; so'rovnoma rate-limit; CSP (nonce, middleware) + HSTS yakuni | `src/server/auth/survey-cookie.ts`, `src/server/security/csp.ts`, `src/middleware.ts` | — | KP-G-12, D-105, I-S10 | unit; CSP buzilishi 0 (e2e console) |
| W3-B3-01 | B3 | Reyting (D-86 teng o'rin, `not_evaluated` alohida) | `src/server/kpi/rating/**`, `src/app/api/v1/kpi/rating/**` | W3-B1-01 | KP P10§7 | property test, "=3" |
| W3-B3-02 | B3 | Rag'bat (taklif qiluvchi ≠ tasdiqlovchi, cap) | `src/server/kpi/incentives/**` | W3-B3-01 | KP P11§7, D-25, D-106 (B-5) | 400/403 |
| W3-B3-03 | B3 | So'rovnoma admin + public API (k-anonimlik ≥ 5, `max_uses ≤ guruh`, tyutor havolani boshqarmaydi) | `src/server/surveys/**`, `src/app/api/v1/{surveys,public/surveys}/**` | W3-B1-01, W3-B2-01 | KP P13§7, P14§7, D-64 | DB + network assertlari |
| W3-B3-04 | B3 | Hisobotlar: katalog, 202 job, CSV, bosma HTML, ichki minimal `.xlsx` yozuvchi (`node:zlib`, paketsiz) | `src/server/reports/{catalog,jobs,xlsx}.ts`, `src/app/api/v1/reports/**` | W1-B3-06 | AR §13.7, D-85, D-54 | `.xlsx` Excel/LibreOffice'da ochiladi (Q qo'lda), unit (zip tuzilmasi) |
| W3-B3-05 | B3 | Risk qoidalari `PUT` + `preview`; anomaliya `ack/resolve`; 429 → Telegram (BRIEF 8) | `src/server/{anomalies,notify}/**`, `src/app/api/v1/settings/risk-rules/**` | W1-B3-04 | AR §11.7, AR T-11, I-39 | integratsiya |
| W3-B3-06 | B3 | AI xulosa — **faqat** Q-14 javob berilsa (aks holda fallback qoladi) | `src/server/ai/**` | Q-14 | AC-AI-01…06, D-111 | PII regex, grounding |
| W3-F3-01 | F3 | `/kpi/rating` | `src/app/(app)/kpi/rating/**` | W3-B3-01 | KP P10§7 | `kpi-results/rating.spec.ts` |
| W3-F3-02 | F3 | `/kpi/incentives` | `src/app/(app)/kpi/incentives/**` | W3-B3-02 | KP P11§7 | `kpi-incentives.spec.ts` |
| W3-F3-03 | F3 | `/kpi/surveys` | `src/app/(app)/kpi/surveys/**` | W3-B3-03 | KP P13§7 | `survey-admin.spec.ts` |
| W3-F3-04 | F3 | `/s/[token]` (390 asosiy, JS ≤ 40 KB) + `/s/invalid` | `src/app/s/**`, `src/components/survey/**` | W3-B3-03 | KP P14§7, D-101 | `survey-public.spec.ts` |
| W3-F3-05 | F3 | `/reports` (katalog, holatlar, yuklab olish) | `src/app/(app)/reports/**`, `src/components/reports/**` | W3-B3-04 | AR §13.7 | `reports.spec.ts` |
| W3-F3-06 | F3 | `/settings/risk-rules` tahrir + preview | `src/app/(app)/settings/risk-rules/**` | W3-B3-05 | AR §11.7 | `risk-rules.spec.ts` |
| W3-F2-01 | F2 | Dashboard risk/monitoring: qoidalarga havola, anomaliya holatlari, AI kartasi (flag yoqilsa) | `src/components/{dashboard,monitoring}/**` | W3-B3-05/06 | AC-RISK-*, AC-AI-* | e2e |
| W3-F1-01 | F1 | Bosma qolipi (`@media print`: sarlavha, filtrlar, asOf, sahifa raqami, grafik + jadval) | `src/components/ui/Print*.tsx`, `src/app/globals.css` | — | DM §1.7, D-54 | bosma skrinshoti (Playwright `emulateMedia print`) |

**G-W3 qo'shimcha:** reyting tartibi e2e (teng o'rin), so'rovnoma anonimligi (DB'da ballot↔response bog'lanmaydi), hisobot `.xlsx` ochilishi, CSP buzilishi 0.

---

## 10. W4 — E2E, xavfsizlik auditi, a11y, ishlash, qo'llanma (Sprint 4)

| ID | Ega | Vazifa | Fayllar | Bog'liq | Qabul | Sinov |
|---|---|---|---|---|---|---|
| W4-Q-01 | Q | To'liq regressiya: barcha spec'lar E-E2E da 3 ketma-ket yashil; E-REAL smoke; flaky 0 | `tests/e2e/**` | W1–W3 | G3 | CI-ga mos buyruq |
| W4-Q-02 | Q | Ishlash to'plami: perf seed (300/15 000) va E-REAL (17 070/58), D-100 hammasi | `tests/e2e/cross/perf.spec.ts`, `tests/e2e/seed/perf/**` | — | D-100 | median 5 o'lchov |
| W4-Q-03 | Q | A11y to'liq: har ekran × light/dark × uz/uz-Cyrl; klaviatura-faqat skriptlar; `forced-colors`, `reduced-motion`; 200% zoom (1280) | `tests/e2e/cross/a11y.spec.ts` | — | G5, WCAG 2.2 AA | axe + qo'lda checklist |
| W4-B2-01 | B2 | S1/S2 auditi (`docs/security/AUDIT-CHECKLIST.md`) topilmalarini yopish; prod cookie prefiks; sessiya rotatsiyasi testlari; `/settings/security` backend (favqulodda parol almashtirish) | `src/server/{auth,security}/**`, `src/middleware.ts` | S1/S2 | G8, SR-* (M) | audit checklist PASS |
| W4-B1-01 | B1 | Indekslar va `EXPLAIN` (perf topilmalari bo'yicha); README "Local ishga tushirish" (L7) | `drizzle/*`, `README.md` | W4-Q-02 | D-100, BR §5 L7 | p95 byudjetda |
| W4-B3-01 | B3 | "Eng yaxshi tyutor" API (flag) + `contest_members` | `src/server/kpi/contest/**` | — | KP P12§7, D-45, D-65 | integratsiya |
| W4-F3-01 | F3 | `/kpi/contest` (flag), `/settings/security` | `src/app/(app)/kpi/contest/**`, `src/app/(app)/settings/security/**` | W4-B3-01, W4-B2-01 | KP P12§7, D-43 | e2e |
| W4-F1-01 | F1 | Kirill to'liq (qobiq, kit), a11y/responsive tuzatishlari | `src/components/{ui,shell}/**` | — | D-110 | kirill skrinshotlari |
| W4-F2-01 | F2 | Kirill to'liq (o'z sahifalari), perf tuzatishlari | `src/components/{dashboard,monitoring,tutors,visits,students,applications,me}/**` | W4-Q-02 | D-110, D-100 | matritsa |
| W4-F3-02 | F3 | Kirill to'liq (o'z sahifalari), perf tuzatishlari | `src/components/{kpi,settings,reports,survey}/**` | W4-Q-02 | D-110, D-100 | matritsa |
| W4-D1-01 | D1 | Yakuniy vizual audit (dark sayqal, ikonografiya, harakat) | `docs/design/**`, `src/styles/**` | — | DR §12, DV2 §3.5 | imzo |
| W4-D2-01 | D2 | Foydalanuvchi qo'llanmasi (rollar bo'yicha, E-E2E skrinshotlari bilan) + admin yo'riqnomasi | `docs/help/**` | W4-Q-01 | AR §14, ENG-STD §9 (hujjatlar) | D2 + Q o'qish ko'rigi |

**G-W4 (qabul):** hamma darvoza G1–G9 yashil; S1/S2 imzosi; D-100 byudjetlari bajarilgan; qo'llanma joriy UI'ga mos.

---

## 11. Xavflar va choralar

| Xavf | Ta'sir | Chora |
|---|---|---|
| B3 W1 da eng ko'p ish (10 vazifa) — kritik yo'l | F2/F3 kutib qoladi | tartib §7; F egalar `docs/API.md` shakli bo'yicha **real bo'sh holat** bilan quradi (fixture emas); B3 kontraktni 1-kuni e'lon qiladi |
| Tyutor JWT faqat token bergan tyutorlarda (Q-17) | logins/tasks/social/arizalar qisman | "qisman" holati va qamrov `n/N` majburiy (DM §1.3); bo'sh emas, `—` |
| HEMIS ma'lumot shakli noma'lum (S-09 davomat birligi) | DQ-04 noto'g'ri bo'lishi mumkin | integratsiya testi mock + E-REAL invariant; buzilsa `attendance_gap` ogohlantirishi |
| `axe-core` tranzitiv bog'liqlik | yangilanishda yo'qolishi mumkin | gate'da `npm ls axe-core`; yo'qolsa — direktor ruxsati bilan to'g'ridan-to'g'ri devDependency (Q-20 bilan birga) |
| Inter fayllari yo'q (tarmoq taqiq) | skrinshot baseline'lari shrift kelganda o'zgaradi | D-97: tizim steki rasmiy, baseline yagona platformada; fayl kelganda bir martalik qayta baseline |
| PGlite bitta jarayon | E-E2E va dev server bir katalogni ochsa buzilish | D-80: alohida `PGLITE_DIR`, `.owner.pid` qulfi (W0-B1-02) |
| Parallel agentlar bir faylga | konflikt | §4 egalik + "bir to'lqinda bir faylga bitta ega"; buzilish — Q ishni qaytaradi |

---

## 12. Foydalanuvchi/direktorga yangi savollar (javobgacha standart ishlatiladi)

| ID | Savol | Standart |
|---|---|---|
| Q-19 | Inter Variable (OFL) `woff2` fayllarini `src/styles/fonts/` ga qo'yasizmi (tarmoq taqiq)? | tizim shrift steki + `tnum` (D-97) |
| Q-20 | `@vitest/coverage-v8` (va ixtiyoriy `@axe-core/playwright`) devDependency o'rnatishga ruxsat? | coverage darvozasi o'rniga majburiy testlar ro'yxati; axe — `axe-core` in'ektsiyasi (D-99) |
| Q-21 | E-E2E uchun Playwright 2-dev-server (`:3201`, alohida `.next-e2e` va `.data/pglite-e2e`) ni test paytida ishga tushirishga ruxsat (mavjud `:3200` ga tegmaydi)? | ha (D-80); ruxsat berilmasa — e2e faqat E-REAL da o'qish rejimida, holat skrinshotlari qisqaradi |

Mavjud Q-01…Q-18 standartlari o'zgarmaydi; Q-14 (AI) javobigacha W3-B3-06 bajarilmaydi.

---

## 13. SPRINT-1 bilan bog'lanish
`SPRINT-1.md` ning yopilmagan bandlari shu rejaga ko'chdi: B2-* (auth/limit) → W0-B2-01…06, W1-B2-*; B1-5 (metrics) → W1-B1-01; B3 API → W0-B3-*, W1-B3-*; F1-2/F1-3 → W0-F1-*; F2-* → W0-F2-*, W1-F2-*; F3-* → W0-F3-*, W1-F3-*.
SPRINT-1 §0 demo stsenariysidagi "mock ma'lumoti bilan kartalar" va "demo seed" bandlari D-79 bilan bekor; o'rniga E-REAL (real) va E-E2E (test seed).
