# KPI moduli — sahifalar bo'yicha funksional spetsifikatsiya (`/kpi/*`, `/dashboard/tutor-kpi`, `/s/[token]`)

> Muallif: Product Design + PM (UX lead) · 2026-12-11 · holat: **taklif → Q qabul qiladi**.
> Manbalar (ustunlik tartibi): `docs/board/DECISIONS.md` (D-xx) > `docs/kpi/NORMATIVE-SPEC.md` (normativ) > `docs/ARCHITECTURE.md` (§5 RBAC, §6 jadvallar, §7 dvigatel, §8 dalil, §9 API) > `docs/UX.md` §4.9/§5 > `docs/DESIGN.md` §5–§7 > shu hujjat.
> Shu hujjat UX.md ni **takrorlamaydi**, uni o'lchanadigan talablar, ustun spetsifikatsiyalari, holatlar katalogi, qabul mezonlari va e2e stsenariylari bilan **to'ldiradi**. Ziddiyat topilsa — §0.6 "Hujjatlar ziddiyatlari" va `QUESTIONS.md`.
> Muhit: **faqat local** — `http://127.0.0.1:3200` (D-48; prod domen hozircha chetda, Q-01). Barcha havolalar nisbiy yoki `APP_ORIGIN` dan quriladi; kodda domen yozilmaydi.

Belgilar: **[N]** normativ, **[T]** talqin (ichki hujjat bilan tasdiqlanadi), **[P]** shu hujjat taklifi (Q qarori kerak), **M** majburiy, **S** tavsiya.

---

## 0. Barcha KPI sahifalari uchun umumiy qoidalar

### 0.1 Sahifalar xaritasi

| # | URL | Sahifa | Kim (ruxsat, §5.2) | Egasi | Sprint |
|---|---|---|---|---|---|
| P1 | `/kpi/models` | Modellar va versiyalar | `kpi.models.manage` (superadmin, admin) | F3 | 2 |
| P2 | `/kpi/models/[id]/versions/[v]` | **Mezon konstruktori** | `kpi.models.manage`; boshqalar o'qish yo'q | F3 | 2 |
| P3 | `/kpi/models/weights` | A/B og'irliklari (wA/wB, ichki hujjat №) | `kpi.models.manage` | F3 | 2 |
| P4 | `/kpi/periods`, `/kpi/periods/[id]` | Davrlar | `kpi.periods.manage` (admin), `kpi.periods.close` (chair) | F3 | 2 |
| P5 | `/kpi/my` | **Mening KPI** (tyutor: dalillar, natija, tarix) | `kpi.evidence.manage_own` (O) | F3 | 2 |
| P6 | `/kpi/review`, `/kpi/review/flags` | Komissiya navbati (SLA 3 ish kuni) + flaglar | `kpi.evidence.review` (S), `kpi.flags.*` | F3 | 2 |
| P7 | `/kpi/results` | Natijalar (jadval, matritsa) | `kpi.read` (xodimlar) | F3 | 2 |
| P8 | `/dashboard/tutor-kpi` | Universitet dashboard → "Tyutor KPI" tabi | `dashboard.read` + `kpi.read` | F2 (panel — F3) | 2 |
| P9 | komponent `KpiAnalysisPanel` (drawer `?tutor=`) | "Tyutor KPI tahlili" paneli | `kpi.read` (scope) | F3 | 1–2 |
| P10 | `/kpi/rating` | Reyting | `kpi.rating.read` | F3 | 3 |
| P11 | `/kpi/incentives` | Rag'bat / ustama | `kpi.incentives.read/manage` | F3 | 3 |
| P12 | `/kpi/contest` | "Eng yaxshi tyutor" tanlovi | `kpi.contest.*` + `contest_members` | F3 | 4 |
| P13 | `/kpi/surveys` | So'rovnomalar (admin/dekan) | `surveys.manage` | F3 | 3 |
| P14 | `/s/[token]` | Talaba anonim so'rovnomasi (login'siz) | token | F3 | 3 |

### 0.2 Layout panjarasi (barcha sahifalar)

| Breakpoint | Kenglik | Sidebar | Kontent | Grid | KPI kartalar | Drawer |
|---|---|---|---|---|---|---|
| Desktop | 1440 | 248 px ochiq | max 1192 px, padding 24 | 12 ustun, gutter 16 | 4–5 qatorda | 560 / 720 px, kontent ustida (overlay emas, `≥1440` da yon panel — jadval toraymaydi, qorong'ilashtirish yo'q) |
| Laptop | 1280 | 248 px (`[` bilan 64 px ga yig'iladi) | max 1032 px, padding 20 | 12 ustun | 4 qatorda (5-chi keyingi qatorga) | 560 / 720 px overlay (scrim 40%) |
| Mobil | 390 | hamburger sheet | padding 16 | 4 ustun | 2×N (kichik) | to'liq ekran sahifa, pastki yopishqoq amal paneli |

- Sahifa skeleti (UX §3.1): `PageHeader` → (ixtiyoriy) `Banner`lar → `StatGrid` → grafik(lar) → `Toolbar` → `DataTable` → `Pagination` → `BulkBar`.
- Har sahifa sarlavhasi yonida **`DataFreshness`** chipi (§0.5) va **davr tanlagich** (`PeriodPicker`, topbar'da; mobil — sahifa ichida).
- Teginish nishoni ≥ 44 px (mobil), fokus halqasi 2 px `--te-focus`, kontrast AA (DESIGN §4, §9).

### 0.3 URL holati (query) — yagona kalitlar

| Kalit | Qiymat | Qayerda | Izoh |
|---|---|---|---|
| `periodId` | uuid | hamma | yo'q bo'lsa — eng so'nggi `open`/`review`, bo'lmasa oxirgi `closed`; tanlangani URL'ga yoziladi (`router.replace`) |
| `faculty` | uuid[] (vergul) | P6–P8, P10, P11 | dekan uchun qulflangan chip, URL'dan o'chirib bo'lmaydi (server baribir scope qo'llaydi) |
| `course` | 1–6 (vergul) | P7, P8, P10 | talaba kursi — tyutorning **asosiy** kursi (biriktirilgan talabalar modasi) |
| `group` | uuid | P7, P8 | tyutor shu guruhga biriktirilgan bo'lsa |
| `tutor` | uuid | P6, P7, P8, P10 | drawer ochiq bo'lsa ham shu kalit (UX §1.4) |
| `category` | toifa kodi(lari) | P7, P8, P10, P11 | `not_evaluated` ham |
| `forced` | `1` | P7, P8 | faqat chegaraviy buzilishlar |
| `block`, `criterion` | kod | P6, P7 | |
| `sla` | `overdue\|today\|normal` | P6 | |
| `mine` | `1\|0` | P6 | standart `1` (URL'da yo'q = 1) |
| `view` | `board\|table`, `table\|matrix` | P6, P7 | |
| `tab` | sahifaga xos | P4, P5, P12, P13 | yo'l segmenti emas — query (UX §4.9 bilan bir xil) |
| `submission` | uuid | P5, P6 | dalil drawer |
| `scope` | `total\|A\|B` | P10 | |
| `q` | matn | ro'yxatlar | 300 ms debounce, F.I.O / HEMIS ID |
| `sort` | `-total,fullName` | ro'yxatlar | whitelist; **P8/P10 da reyting tartibi qulflangan** (§0.8) |
| `page`, `size` | 1…, `50\|100\|200` | ro'yxatlar | |

Qoidalar (M): noma'lum qiymat jimgina tashlanadi va URL tozalanadi; filtr o'zgarsa `page=1`; "Orqaga" tugmasi oldingi filtr holatini tiklaydi; havolani boshqa foydalanuvchiga yuborish — u o'z scope'ida bir xil natijani ko'radi (scope tashqarisi — 404, §0.4).

### 0.4 Holatlar katalogi (har sahifada M; DoD — ENGINEERING-STANDARDS §6)

| Kod | Qachon | Ko'rinish | Matn (uz) |
|---|---|---|---|
| `loading` | birinchi yuklash, filtr o'zgarishi | 300 ms dan keyin skelet: kartalar — plitka, jadval — 8 qator (sarlavha saqlanadi), drawer — skelet bloklar; filtr o'zgarishida eski ma'lumot 60% shaffoflikda + yuqorida 2 px progress (jadval "sakramaydi") | — (sr-only "Yuklanmoqda…") |
| `empty-first` | modulda hali obyekt yo'q | `EmptyState` + asosiy amal | sahifaga xos (§6 har sahifada) |
| `empty-filter` | filtr natijasiz | `EmptyState no-results` | "Filtrlarga mos natija yo'q. · [Filtrlarni tozalash]" |
| `error` | 5xx / tarmoq | panel ichida `Alert danger` + requestId | "Ma'lumotni yuklab bo'lmadi. [Qayta urinish] · ID: {requestId}" |
| `forbidden` | 403 | to'liq sahifa `EmptyState forbidden` | "Bu bo'limga kirish huquqingiz yo'q. Kerak bo'lsa administratorga murojaat qiling." |
| `not-found` | 404 (scope tashqarisi ham) | to'liq sahifa / drawer ichida | "Sahifa topilmadi yoki sizda ko'rish huquqi yo'q." |
| `feature-off` | flag o'chiq | tugma yashirin; URL — info panel | "Bu funksiya hozircha o'chirilgan." |
| `no-period` | ochiq/yopilgan davr yo'q | info `EmptyState` | "KPI davri hali ochilmagan." |
| `period-review` | davr `review` | warning banner | "Topshirish muddati tugadi ({sana}). Faqat qaytarilgan dalillarni tuzatish mumkin." |
| `period-closed` | davr `closed/archived` | neutral banner, formalar faqat o'qish | "Davr yopilgan ({sana}, {rais}). Natijalar yakuniy — o'zgartirish mumkin emas." |
| `provisional` | natija `provisional` | qiymat yonida `StatusPill warning` | "Oraliq" (tooltip: "Davr yopilmagan — ball o'zgarishi mumkin. Oxirgi hisob: {vaqt}") |
| `stale` | §0.5 chegarasidan oshdi | `DataFreshness` warning/danger | "Ma'lumot {N} soat oldin yangilangan" |
| `conflict` | 409 | forma tepasida sariq banner | "Bu yozuvni {ism} {vaqt} da o'zgartirdi. [Yangisini yuklash]" |
| `maintenance` | 503 | `/maintenance` | — |
| `offline` | `navigator.onLine=false` | toast, mutatsiya tugmalari o'chiq | "Internet aloqasi yo'q. O'zgarishlar saqlanmadi." |
| `demo` | ko'rinayotgan ma'lumotda demo yozuv (`hemis_id < 0`) | sahifa tepasida **doimiy** danger lenta, eksportda suv belgisi | "DEMO MA'LUMOT — haqiqiy qaror uchun ishlatmang" |

### 0.5 Ma'lumot yangiligi (`DataFreshness`) — M

Har KPI ekranida ikki vaqt ko'rsatiladi (tooltip bilan), manba `GET /api/v1/kpi/results?periodId` → `meta.asOf` va `GET /settings/sync` agregati:
- **HEMIS sinxroni:** `max(sync_runs.finished_at)` kerakli resurslar bo'yicha (students, attendance, gpa, visits-tutor-api). Sahifalar HEMIS'ni **chaqirmaydi** (BRIEF qoida 2) — faqat lokal bazadan o'qiydi.
- **KPI hisobi:** `max(kpi_results.updated_at)` (nightly 04:00 + `kpi:recalc-on-event`).

| Yoshi | Ton | Matn |
|---|---|---|
| ≤ 6 soat | neutral | "Yangilangan: bugun 04:00" |
| 6–48 soat | warning | "Ma'lumot 30 soat oldin yangilangan" |
| > 48 soat (`stale_sync`, §11.1) | danger | "HEMIS sinxroni 52 soat bo'lmagan — avtomatik mezonlar eskirgan bo'lishi mumkin" + admin uchun [Sinxron holati] → `/settings/sync` |

### 0.6 Raqam, sana, ball formati
- Ball — **2 xona**, `te-num`, o'ngga tekislangan. Hozirgi kod `formatScore` → `uz-UZ` (vergul: `79,72`), UX §3.1 esa "79.72 (nuqta)". **[P] Qaror kerak (Q):** UI'da bitta format; tavsiya — `uz-UZ` (vergul), UX §3.1 tuzatiladi. CSV/Excel'da raqam **son turi** (Excel) yoki nuqtali xom qiymat (CSV), matn emas.
- Foiz: `84%` / `84,2%`; sana `25.12.2026`; vaqt `18:00`, Asia/Tashkent; nisbiy vaqt tooltip'da mutlaq vaqt bilan.
- Bo'sh qiymat `—`; `null` ≠ `0` — ekranda hech qachon `0` deb ko'rsatilmaydi (`∅ ma'lumot yo'q`).

### 0.7 Eksport (UX §3.4 + aniqlik)
- CSV (UTF-8 BOM, `;` emas `,`, RFC 4180) ≤ 2 000 qator — darhol; Excel/PDF va katta — `POST /reports` (202) → `/reports`. D-54: v1 PDF = bosmaga moslangan HTML (`@media print`), server PDF/XLSX — Sprint 3 direktor ruxsati bilan.
- Eksport **joriy filtr, saralash va scope**ni oladi; fayl nomi `kpi-{sahifa}_{davr-slug}_{YYYY-MM-DD}.csv`; birinchi 3 qator — meta: davr, model versiyasi + `model_hash` (8), eksport vaqti, kim, "Oraliq/Yakuniy". Demo ma'lumot bo'lsa — har sahifada "DEMO".
- Har eksport audit (`report.export`, filtrlar bilan). Shaxsiy ma'lumot (telefon) KPI eksportlarida **yo'q**.

### 0.8 Reyting tartibi va o'rin — M (kpi-nsuni xatosi)
- Tartib (ARCH §7.8): `total DESC, score_a DESC, raw_a DESC, full_name ASC` — server bajaradi; UI saralashni **qayta tartiblamaydi**.
- **[P] O'rin hisobi:** `full_name` faqat **ko'rsatish** tartibi uchun. `(total, score_a, raw_a)` uchlik teng bo'lsa — **bir xil o'rin** (standart musobaqa: 1, 2, =3, =3, 5), "=" belgisi va tooltip "Teng ball: Jami → A → xom A bo'yicha ham teng". Alifbo bo'yicha o'rin berish — ustama/tanlovga ta'sir qiluvchi adolatsizlik.
- `not_evaluated` tyutorlar reyting oxirida, o'rinsiz (`—`), alohida bo'limda "Baholanmagan (N)".
- Boshqa ustun bo'yicha saralash (P7) mumkin, lekin sariq chip: "Reyting tartibi emas · [Reyting tartibiga qaytarish]"; P8 va P10 da saralash umuman yo'q.

### 0.9 Klaviatura (UX §3.6 + KPI)
`⌘K` palitra · `/` qidiruv · `J/K` keyingi/oldingi qator yoki karta · `Enter` ochish · `Esc` yopish · `⌘S` saqlash · `?` yordam. P6: `T` olish, `A` tasdiqlash, `R` qaytarish, `⇧R` rad, `U` qo'yib yuborish, `V` doska/jadval. P2: `⌘↑/⌘↓` mezonni ko'chirish, `N` yangi mezon, `⌘⏎` tekshirish. Bir harfli tugmalar input fokusda bo'lsa ishlamaydi; `?` modalda ro'yxat.

### 0.10 Sifat byudjetlari (o'lchanadigan) — M
| Metrika | Chegara | Qanday o'lchanadi |
|---|---|---|
| LCP (1280, 4× CPU throttling yo'q, local) | < 2.5 s | Playwright `PerformanceObserver` |
| INP (navbat, jadval filtr) | < 200 ms | Playwright trace |
| API p95 (local PGlite, 300 tyutor × 32 mezon) | ro'yxat < 300 ms, `results/:tutorId` < 150 ms, review-queue (500 dalil) < 300 ms | vitest integratsiya + `X-Response-Time` |
| Client JS (route, gzip) | P5/P6/P2 ≤ 120 KB, P14 ≤ 40 KB | `next build` hisobot |
| Layout shift | CLS < 0.05 | skelet o'lchamlari yakuniy bilan bir xil |
| A11y | axe-core 0 "serious/critical" | Playwright + `@axe-core/playwright` (paket o'rnatish — direktor ruxsati; ungacha qo'lda checklist) |

### 0.11 Audit va xavfsizlik (har mutatsiya)
Autentifikatsiya → `requirePermission` + `scopeWhere` → zod → servis → audit (`kpi.*` hodisalari) → `kpi_submission_events`. Mutatsiyalar `Origin === APP_ORIGIN` (local `http://127.0.0.1:3200`), `version` majburiy (409). Fayllar `GET /files/:id` (scope zanjiri `files → evidence → submission → tutor`, `attachment`, `nosniff`).

---

## 0.12 Hozirgi holat → kerak (modul darajasida, kod o'qildi 2026-12-11)

| # | Hozirgi holat (fayl) | Kerak | Egasi | Jiddiylik |
|---|---|---|---|---|
| G-1 | `src/app/(app)/kpi/**` **umuman yo'q**; sidebar (`src/components/shell/nav.ts`) esa 9 ta `/kpi/*` bandini ruxsati bor rollarga ko'rsatadi → bosilsa 404 | Sahifa tayyor bo'lguncha band yashirin (`flag: "kpi.module"` yoki `ready:false` maydoni) yoki stub sahifa `EmptyState` "Sprint 2 da ishga tushadi" — 404 hech qachon | F1/F3 | high |
| G-2 | `src/db/schema/` da `kpi.ts`, `kpi-evidence.ts`, `rating.ts`, `surveys.ts` yo'q (§6 #29–#59) | B1 Sprint 2 migratsiyasi; F3 ungacha `components/kpi/api.server.ts` mock qatlami orqali | B1 | blocker |
| G-3 | `/api/v1/kpi/*`, `/surveys/*`, `/public/surveys/*` route'lari yo'q | §9.2 ro'yxati to'liq; `docs/API.md` da shakllar | B3 | blocker |
| G-4 | Dvigatel `src/server/kpi/engine` (v0.2.0) bor, `tests/unit/kpi` 41/41 yashil — **lekin** ular `__fixtures__/golden-cases.json` (7 holat) ni o'qiydi; N1 normativ fiksturalari `tests/fixtures/kpi/golden-{501,656}.json` (37 holat) **hech bir testga ulanmagan** | `tests/unit/kpi/golden-normative.test.ts` — 37/37 (D-56, DoD) | B3 | high |
| G-5 | Mustaqil tekshiruv (scratch skript, shu hujjat muallifi): dvigatel N1 fiksturalariga **36/37**; `656-18` → `unsatisfactory, forced=true`, kutilgan `not_evaluated, forced=false` (I-29 ochiq) | UI'da ma'lumoti yo'q tyutor "Qoniqarsiz (majburiy)" deb ko'rinadi — intizomiy oqibatli xato. Tuzatilmaguncha P7/P8/P10 qabul qilinmaydi | B3 | high |
| G-6 | `KpiAnalysisPanel` (`src/components/kpi/*`) mock bilan ishlaydi (`/dev/kpi-panel`); PDF va "Flag taklif qilish" tugmalari `disabled` | Real API ulanishi, flag drawer, bosma ko'rinish (§P9) | F3 | medium |
| G-7 | `components/kpi/types.ts` flag turi `falseData \| seriousOffense \| studentWinners`, DB/ARCH `false_data \| serious_offense \| student_winner` | API kodlari bilan bir xil snake_case; DTO o'girish yo'q | F3/B3 | low |
| G-8 | `/dashboard/tutor-kpi` — `DashboardView.tsx` da "Sprint 2" placeholder | §P8 | F2 | — |
| G-9 | `/me` KPI kartasi — placeholder ("Sprint 2") | §P5.0 karta: progress, muddat, qaytarilganlar soni, A/toifa | F2 | — |
| G-10 | `nav.ts`: tanlov bandi `perm: "kpi.read"` + rollar ro'yxati; rbac'da esa `kpi.contest.read` (dekan S) bor, UX §1.2 dekanga "—" | `perm: "kpi.contest.read"`; dekan bo'yicha UX↔rbac ziddiyatini Q hal qiladi | F1/Q | low |
| G-11 | `rbac.ts`: `kpi.evidence.review` dekanga **shartsiz** S; D-23 bo'yicha faqat `kpi.dean_precheck` flag bilan va faqat izoh/qaytarish | servisda flag + `decision ∈ {precheck_note, return}` tekshiruvi va test | B2/B3 | medium |
| G-12 | `src/server/auth/survey-cookie.ts` (talaba OAuth → `te_survey`) tayyor; `h = HMAC("student:<id>")` — barcha so'rovnomalar uchun **bir xil** | ballot kaliti `HMAC(key, survey_id + ":" + h)` (so'rovnomalararo bog'lab bo'lmasin) | B2/B3 | medium |
| G-13 | `formatScore` vergul, UX nuqta (§0.6) | bitta qaror | Q/D2 | low |
| G-14 | Sidebar nomi "Dalillarim" (`strings.ts`) | **[P]** "Mening KPI" — sahifada natija va tarix ham bor; tyutor tilida "KPI" tanish | D2/F1 | low |

### 0.13 Hujjatlar ziddiyatlari (Q ga)
1. ARCH §8.1 "Marshrut: 501 — commission, **IV — prevention_inspector**" ↔ D-57 / ARCH §7.10 (501 hammasi `commission`). §8.1 tuzatilsin; UI D-57 bo'yicha.
2. UX §4.9.7 "Faol v3 bilan solishtirish — **10 ta tasodifiy** tyutor" — natija qayta takrorlanmaydi. **[P]** deterministik: oxirgi yopilgan (yo'q bo'lsa joriy) davrning **barcha** qatnashuvchilari snapshoti (§P2).
3. UX §1.2 dekan tanlovni ko'rmaydi ↔ rbac `kpi.contest.read` dekan S (G-10).
4. UX §3.1 ball formati ↔ kod (G-13).

---

## 0.14 BRIEF anomaliyalari → bizdagi himoya (modul darajasi)

| Kuzatilgan (tyutor.hemis.uz / kpi-nsuni.uz) | Ildiz sababi | Bizda himoya (M) | Qayerda ko'rinadi |
|---|---|---|---|
| 1 tyutorga **260 talaba / 57 guruh** (me'yor 150) | biriktirish tekshirilmaydi | (a) `kpi_participants.student_count` davr ochilganda **qotiriladi**; (b) davr ochish tekshiruvida `> norm_max` va `groups > 12` **[P]** bo'lgan tyutorlar ro'yxati — admin har birini "Tasdiqlayman (sabab)" qiladi yoki chiqaradi; (c) anomaliya `tutor_overload` ⚠ har jadvalda; (d) 501 `over_norm` ×1.10 natija `provisional` va yopishda bayonnoma bilan (D-58) | P4 tekshiruv, P7/P8 ⚠, P9 nishon "×1.10 (tasdiq kutilmoqda)" |
| Kontrakt bo'linmalari yig'indisi **> jami** | agregatlar alohida so'rovlardan, yig'indi tekshirilmaydi | **Invariantlar** server tomonda hisoblanadi va `meta.invariants` da qaytadi: Σ toifalar soni = hisoblangan qatnashuvchilar; hisoblangan ≤ qatnashuvchilar; har blok ≤ blok max; Σ blok = rawA; respondentlar ≤ eligible. Buzilsa — `anomalies.kpi_invariant` (high), sahifada danger banner, **eksport bloklanadi** | P7, P8, P10, P11, P13 |
| Davomat **kunlik 88.5% vs oylik 40.4%** | ikki xil formula bir nom ostida | Har avtomatik metrika **bitta** `metric_defs.key` (`attendance.avg_pct` — davr bo'yicha dars soatlari ulushi, NORMATIVE §3); UI'da qiymat doim **formula + surat/maxraj + davr oralig'i + manba + asOf** bilan ("Davomat 92% — 3 680/4 000 soat, 01.10–31.12, HEMIS attendance-stat, 04:00"); bir ekranda bitta nom ikki qiymat bilan chiqmaydi; `attendance_gap` anomaliyasi | P5, P9 "Hisob:" |
| KPI tabida **demo ma'lumot** (3 tyutor) | demo va real aralash | demo yozuvlari `hemis_id < 0`, prod'da demo seed rad etiladi (B1); `demo` holati (§0.4) lenta + eksport suv belgisi; `demo_data` anomaliyasi (natija < 20% tyutorda) — banner "Natijalar faqat 3/214 tyutorda — ma'lumot to'liq emas" | hamma KPI sahifalari |
| Reyting **JAMI bo'yicha saralanmagan** (kpi-nsuni) | klient saralash, standart yo'q | §0.8: server tartibi, qulflangan, teng o'rinlar, e2e test | P8, P10, P11 |
| Davr sanalari **teskari/ustma-ust** (kpi-nsuni) | validatsiya yo'q | DB `CHECK (starts_on ≤ ends_on)` + EXCLUDE gist / servis tekshiruvi; formada maydon ostida xato | P4 |

---

# P1. Modellar va versiyalar — `/kpi/models`

### 1) URL, maqsad, rollar
- **URL:** `/kpi/models` (ro'yxat), `/kpi/models?model=<id>` (o'ng panelda versiyalar). Tab qatori: **Modellar** · **Og'irliklar** (`/kpi/models/weights`, P3).
- **Savol:** "Hozir qaysi KPI modeli amal qiladi, qaysi hujjat asosida, qaysi versiya qaysi davrda ishlatilgan?"
- **Rollar:** superadmin/admin — to'liq (`kpi.models.manage`); boshqalar — sidebar'da yo'q, URL → 403. Faol A-model almashtirish — admin (D-38).

### 2) Ma'lumot manbalari
- Jadvallar: `kpi_models`, `kpi_model_versions`, `kpi_periods` (ishlatilgan davrlar). API: `GET /kpi/models`, `GET/POST /kpi/models/:id/versions`, `POST /kpi/models/:id/activate`.
- HEMIS: yo'q (konfiguratsiya). Yangilanish: so'rov bo'yicha; mutatsiyadan keyin `revalidatePath`.

### 3) Layout
- **1440/1280:** `PageHeader` "Modellar va mezonlar" + [Yangi B-model] (A-modellar faqat seed — normativ, yangi A-model yaratish yo'q **[N]**) → 3 model kartasi (gorizontal, 3 ustun) → tanlangan model versiyalar jadvali.
- **Model kartasi:** nomi ("VM 656 · A-blok"), huquqiy asos ("VM 656-son qarori, 17.10.2025"), faol nishon, oxirgi nashr versiyasi, qoralama bor-yo'qligi, "Matn tasdiqlanmagan [T]" warning (656 — Q-07/L-13).
- **Versiyalar jadvali:**

| Ustun | Format | Sort | Filtr | Kenglik |
|---|---|---|---|---|
| Versiya | `v3` + holat pill | standart `-version_no` | holat | 96 |
| Holat | Qoralama/Nashr qilingan/Arxiv | — | ✓ | 140 |
| Kuchga kirish | sana | ✓ | — | 120 |
| Hujjat № / sana | `№ 45-b · 01.12.2026` | — | — | 180 |
| Nashr qilgan | ism + vaqt | ✓ | — | 180 |
| Model hash | mono 8 belgi, nusxalash | — | — | 110 |
| Ishlatilgan davrlar | chiplar (max 3 + "+2") | — | — | auto |
| Amal | `⋯`: Ochish · Yangi versiya (nusxa) · Solishtirish | — | — | 48 |

- **Mobil 390:** kartalar 1 ustun; versiyalar — karta ro'yxati; tahrirlash amallari yashirin ("Kompyuterda oching").
- Grafik yo'q (ma'lumot ro'yxat tabiatida).

### 4) Interaksiyalar
- [Faol qilish] (A uchun) → modal: "VM 656 v3 faol model bo'ladi. Ochiq davr (2026 1-chorak) o'z versiyasida qoladi; o'zgarish keyingi ochiladigan davrdan qo'llanadi." → audit `kpi.model.activate`.
- [Yangi versiya (nusxa)] → `POST …/versions {fromVersion}` → P2 ga o'tadi. Bitta modelda bir vaqtda **bitta** qoralama (ikkinchisi — 409 "Qoralama allaqachon bor: v4 · [Ochish]").
- [Solishtirish] → ikki versiya diff drawer (qo'shilgan/o'chirilgan/o'zgargan mezonlar, max, kind, config) — P2 §diff bilan bir komponent.
- Eksport: "Model tavsifi (PDF/HTML bosma)" — barcha bloklar/mezonlar/qoidalar, tyutorlarni tanishtirish uchun (NORMATIVE §8 "oldindan tanishtirish").

### 5) Holatlar
`empty-first` (seed bajarilmagan): "KPI modellari topilmadi. Administrator `npm run db:seed` ni bajarishi kerak." · `error` · `forbidden`.

### 6) Mikro-matnlar
Sarlavha "Modellar va mezonlar" · tugmalar "Faol qilish", "Yangi versiya", "Ochish", "Solishtirish" · nishon "Faol", "Matn tasdiqlanmagan" (tooltip: "656-qaror rasmiy matni repoda yo'q; oraliqlar ichki hujjat bilan tasdiqlanishi kerak").

### 7) Qabul mezonlari
1. **Given** admin, **When** `/kpi/models` ochilsa, **Then** 3 seed model (`otfiv501`, `vm656`, `internal_b`) va A-modellardan aynan bittasi "Faol".
2. **Given** `vm656` faol va `2026-Q1` `open`, **When** admin `otfiv501` ni faol qilsa, **Then** `2026-Q1.a_version_id` o'zgarmaydi, keyingi yangi davr formasida standart `otfiv501` tanlanadi.
3. **Given** modelda `v4` qoralama bor, **When** yana "Yangi versiya" bosilsa, **Then** 409 va mavjud qoralamaga havola.
4. **Given** komissiya a'zosi, **When** `/kpi/models` ga to'g'ridan kirsa, **Then** 403 sahifa, sidebar'da band yo'q.
5. **Given** A-model, **When** UI'da "Yangi model" izlansa, **Then** faqat B-model yaratish mumkin.
- **E2E:** `kpi-models.spec.ts` — faol qilish modal matni, 403, qoralama dublikati.

### 8) tyutor.hemis.uz / kpi-nsuni.uz
Olindi: kpi-nsuni "3 KPI modeli" kartalari. **Yaxshilandi:** model = versiyalangan, nashrdan keyin o'zgarmas, hujjat № bilan; har natija `model_hash` ga bog'langan (qaysi qoidalar bilan hisoblangani isbotlanadi); faol model almashuvi ochiq davrni buzmaydi.

### Hozirgi holat → kerak
Sahifa yo'q → yaratish (F3). API yo'q (G-3). Seed modellar dvigatel fiksturalarida bor (`__fixtures__/model-*.json`), DB seed — B1 (G-2).

---

# P2. Mezon konstruktori — `/kpi/models/[id]/versions/[v]`

### 1) URL, maqsad, rollar
- **URL:** `/kpi/models/[id]/versions/[v]?node=<blockCode|criterionCode>&tab=<structure|policy|scales|thresholds|modifiers|stages|diff>`
- **Savol:** "Yangi/o'zgargan mezon to'g'ri yozilganmi, ball qanday chiqadi, kim baholaydi va nashr qilsak tyutorlarga qanday ta'sir qiladi?"
- **Rollar:** `kpi.models.manage`. Faqat `draft` tahrirlanadi; `published/archived` — o'qish + [Yangi versiya]. A-model (501/656) **bloklar va max ballar normativ** — tahrirlash qulflangan (🔒 "Normativ: 501-ilova2 §3"); ruxsat etilgan: rubrika (`levels`), `fields_schema`, "Hisob:" shabloni, `[T]` qoidalar (ichki hujjat № bilan). B-model — to'liq.

### 2) Ma'lumot manbalari
- `kpi_model_versions`, `kpi_blocks`, `kpi_criteria`, `kpi_scales`, `kpi_thresholds`, `kpi_modifier_defs`, `kpi_approval_stages`, `metric_defs` (manba ro'yxati + oxirgi qiymat namunasi — `monitoring_snapshots`).
- API: `GET/PATCH …/versions/:v`, `POST/PATCH/DELETE …/blocks[/:id]`, `…/criteria[/:id]`, `POST …/validate` (dvigatel `validateModel`), `POST …/simulate`, `POST …/publish`.
- HEMIS: bevosita yo'q; metrika namunalari sinxron natijasidan (`monitoring_snapshots`, asOf ko'rsatiladi).
- Avto-saqlash: o'zgarishdan 1.5 s keyin `PATCH` (version bilan); tekshiruv har saqlashdan keyin (debounce 500 ms) server tomonda.

### 3) Layout
- **1440:** uch ustun — Tuzilma daraxti 320 · Muharrir (oraliq) · Tekshiruv paneli 320. Yuqorida yopishqoq sarlavha: breadcrumb `KPI / Modellar / Ichki B-blok / v2`, holat pill, "Saqlandi 14:32", [Sinov hisobi] [Tekshirish] [Nashr qilish].
- **1280:** Tekshiruv paneli yig'iladi (o'ngda 48 px rels, ikonka + xato soni nishoni; bosilsa overlay).
- **390:** faqat o'qish — bloklar akkordeoni; banner "Konstruktor katta ekran uchun mo'ljallangan (≥ 1280 px)".
- Muharrir tablari (versiya darajasi): **Tuzilma** (blok/mezon) · **Siyosat** (cap, missing, zero) · **Toifalar** (A) · **Chegaraviy talablar** (A) · **Modifikatorlar** (A) · **Tasdiqlash bosqichlari** · **O'zgarishlar** (oldingi versiyaga diff).

**Daraxt:** har tugun — kod, nomi (truncate), max, turi ikonkasi (🔄 avto / 📎 dalil / ✎ qo'lda / 📊 so'rov / 🏁 raqobat), ⚠ xato soni; blok sarlavhasida "Σ 25 / 30" (qizil, mos kelmasa). Pastda: [+ Blok] [+ Mezon], sudrab tartiblash (klaviatura: `⌘↑/↓`). Jami "100 / 100 ✓".

**Mezon kartasi** — UX §4.9.7 jadvalidagi barcha maydonlar (kod, nomi, mexanizm, muddat, hisoblash usuli, max, ball qoidasi, manba, tasdiqlovchi rol, dalil majburiy, qo'shimcha maydonlar, ko'rinish, "Hisob:" shabloni, og'irlik — B). Qo'shimcha talablar:

| Bo'lim | Talab (M) |
|---|---|
| **Dalil turi** | ko'p tanlov: `Fayl` (accept: PDF/JPG/PNG/DOCX; maxCount ≤ 10; ≤ 10 MB — D-32; ZIP yo'q — D-65), `Havola` (faqat https/http, domen allowlist ixtiyoriy), `Maydonlar` (`fields_schema`). Kamida bittasi, agar `evidence_required` |
| **Og'irlik ball** | A: `max_score` (0.5 qadam); B: `max_score` + `weight > 0`; yonida "B-blokdagi ulushi: 15/100 → 15%" jonli |
| **Ball qoidasi** (kind bo'yicha muharrir) | `range`: oraliqlar jadvali (dan, gacha, `[ ) ( ]` tugmalari, ball yoki chiziqli `linearFrom→linearTo`); jadval ostida **1D vizual chiziq** (0…max metrika o'qi, oraliqlar rangli segmentlar, bo'shliq — qizil shtrix, kesishma — to'q qizil) — *nima uchun:* xatoni ko'z bir zumda ko'radi. `auto_metric linear_to_threshold`: threshold + mini grafik (x — metrika, y — ball, sinish nuqtasi). `quantity_capped`: perUnit, cap, birlik → "3 tadbir × 2 = 6, chegara 6". `manual_scale`: step 0.5/1 + `levels` (nomi, ball, tavsif — rubrika). `survey`: scale 1..5, minRespondents (5), minShare (30%). `boolean`: "Tasdiqlansa = max". `competitive` (faqat B): "O'rin 1 → max, oxirgi → 0" |
| **Ma'lumot manbai** | `metric_defs` combobox: nomi, birlik, **formula matni**, manba (HEMIS endpoint yoki ERP), oxirgi universitet qiymati va asOf ("Davomat, %, dars soatlari ulushi · HEMIS attendance-stat · 92.4% · 04:00") |
| **Baholovchi rol** | select: `commission`, `commission_chair`, `leadership`, `prevention_inspector` (blokdan meros, ustidan yozish mumkin). 501 da `commission` qulflangan (D-57) |
| **Qo'shimcha maydonlar** | `FieldBuilder`: turlar UX §4.9.2; har maydon: kalit (`^[a-z][a-z0-9_]{1,31}$`), label, yordam matni, majburiy, min/max, variantlar, `visible_if`; [Tyutor formasini ko'rish] — haqiqiy `FormRenderer` bilan modal (390 va 1280 ko'rinishi almashtirgichi) |
| **"Hisob:" shabloni** | o'rinbosar chiplar; jonli ko'rinish oxirgi simulyatsiya qiymatlari bilan; noma'lum o'rinbosar — xato |

**Tekshiruv paneli:** server `validate` natijasi — har xato: matn, havola (daraxt tuguniga fokus), kod (`criteria_sum`, `range_gap`…). Holat: "✓ Nashrga tayyor" / "✗ 3 ta xato". Normativ farq ogohlantirishlari (xato emas): "501 mezoni turi `manual_scale` dan o'zgartirildi — ichki hujjat raqami nashrda majburiy [T]".

**Simulyatsiya (Sinov hisobi)** — modal 1040 px, 3 rejim:
1. **Bitta tyutor:** tyutor combobox (joriy snapshot) → natija `KpiAnalysisPanel` ko'rinishida (A, toifa, modifikator zanjiri, "Hisob:").
2. **Qo'lda kiritish:** har mezon uchun qiymat / dalil tasdiqlandi belgisi / miqdor → natija; chegaraviy qiymatlar uchun tayyor "stress" tugmalari (0, chegara−0.01, chegara, max).
3. **Ommaviy ta'sir [P]** (deterministik, UX §4.9.7 "10 tasodifiy" o'rniga): bazaviy versiya (faol) vs qoralama, **oxirgi yopilgan davr barcha qatnashuvchilari** snapshoti (`kpi_input_snapshots`) bo'yicha → (a) **toifa o'tish matritsasi** 5×5 (qatorlar — eski toifa, ustunlar — yangi; diagonal kulrang, yuqoriga yashil, pastga qizil) — *nima uchun:* qaror qabul qiluvchi uchun "nechta tyutor ustamasidan ayriladi" yagona eng muhim savol; (b) A taqsimoti — ikki ustma-ust histogramma (10 ballik oraliq) — *nima uchun:* siljish shaklini ko'rsatadi; (c) eng katta farqlar jadvali (Tyutor · Eski A · Yangi A · Δ · Eski/Yangi toifa), Δ bo'yicha sort, CSV. Natija `simulation_id` bilan nashr modaliga biriktiriladi.

**Nashr qilish** (modal, danger): talab — tekshiruv yashil; maydonlar: tasdiqlovchi hujjat №* (`^[\p{L}\d\-/ .№]{1,40}$`), sana* (≤ bugun), kuchga kirish sanasi* (≥ bugun), hujjat fayli (PDF, ixtiyoriy), izoh. Ko'rsatiladi: diff xulosasi, oxirgi ommaviy simulyatsiya xulosasi ("12 tyutor toifasi pasayadi, 4 tasi ko'tariladi"), ogohlantirish "Nashrdan keyin versiya o'zgarmaydi". Tasdiq uchun model kodini yozish (`internal_b`) — **[P]** xavfli amal uchun ikki bosqich.

### 4) Interaksiyalar
- Drill-down: daraxt → mezon kartasi → "Qaysi davrlarda ishlatilgan" → P4.
- Bulk: daraxtda ko'p tanlash (`⇧`) → "Baholovchi rolini o'zgartirish", "Tyutorga ko'rinish", "O'chirish" (qoralamada).
- Eksport: versiya JSON (`kpi-model@1` formati, import uchun — **[P]** boshqa OTM bilan almashish), bosma tavsif.
- Klaviatura: §0.9.
- Bir vaqtda ikki admin: `version` → 409 banner; **[P]** sahifa ochiq bo'lganda boshqa muharrir avatari ("Rahimov A. ham tahrirlamoqda").

### 5) Holatlar
`loading` (daraxt + karta skelet) · `published` banner "Nashr qilingan 01.12.2026 (№ 45-b) — tahrirlash uchun yangi versiya yarating · [Yangi versiya]" · `archived` · tekshiruv xatosi — daraxtda ⚠ · simulyatsiya uchun snapshot yo'q — "Simulyatsiya uchun yopilgan davr ma'lumoti yo'q. Qo'lda kiritish rejimidan foydalaning." · `conflict` · `forbidden`.

### 6) Mikro-matnlar
Sarlavha "{Model} · v{N} ({holat})" · "Saqlanmoqda…/Saqlandi 14:32/Saqlanmadi — qayta urinish" · tugmalar "Blok qo'shish", "Mezon qo'shish", "Sinov hisobi", "Tekshirish", "Nashr qilish" · xatolar: "Blok B2: mezonlar yig'indisi 25, kerak 30", "Oraliqlar orasida bo'shliq: 50…55", "Oraliqlar kesishadi (80)", "Kod takrorlangan: B2.1", "Noma'lum o'rinbosar: {foo}" · nashr dialogi: sarlavha "Versiyani nashr qilish", matn "Nashrdan keyin v2 o'zgarmaydi va keyingi ochiladigan davrdan qo'llanishi mumkin. Tasdiqlash uchun model kodini yozing.", tugma "Nashr qilish" · o'chirish: "'{kod} {nomi}' mezoni o'chirilsinmi? Qoralamadan olib tashlanadi."

### 7) Qabul mezonlari
1. **Given** B qoralama, B2 bloki max 30, **When** mezonlar Σ 25 bo'lsa, **Then** daraxtda ⚠, panelda "criteria_sum" xatosi, [Nashr qilish] o'chiq (tooltip sababi bilan).
2. **Given** `range` mezoni `[0,50) [55,100]`, **When** saqlansa, **Then** vizual chiziqda 50–55 qizil, xato "bo'shliq 50…55".
3. **Given** `otfiv501` qoralama, **When** IV.a max'ni o'zgartirishga urinilsa, **Then** maydon qulflangan, tooltip "Normativ: 501-ilova2 §3".
4. **Given** qoralama va yopilgan davr snapshoti, **When** "Ommaviy ta'sir" ishga tushsa, **Then** natija ikki marta ishga tushirilganda **bir xil** (deterministik) va matritsa yig'indisi = snapshot tyutorlar soni.
5. **Given** tekshiruv yashil, **When** hujjat №siz nashr qilinsa, **Then** 400 `VALIDATION fields.approval_doc_number`, versiya `draft` qoladi.
6. **Given** nashr qilingan versiya, **When** `PATCH …/criteria/:id`, **Then** 409/400 `INVALID_TRANSITION`, audit yozilmaydi.
7. **Given** "Hisob:" shablonida `{foo}`, **Then** saqlash xatosi va jonli ko'rinishda qizil chip.
- **E2E:** `kpi-builder.spec.ts`: B-model yaratish → blok+3 mezon (range, quantity_capped, manual_scale + 2 dinamik maydon) → tekshiruv → simulyatsiya (qo'lda) → nashr → tyutor formasida maydonlar ko'rinadi (P5).

### 8) kpi-nsuni.uz dan nima olindi / yaxshilandi
Olindi: mezon kartasi maydonlari (nomi, mexanizm, muddat, ball qoidasi "0–1 → 6", hisoblash usuli Oraliq/Raqobatlashish, manba, tasdiqlovchi rol, qo'shimcha maydonlar, ko'rinish). **Yaxshilandi:** (1) oraliqlar avtomatik tekshiriladi (bo'shliq/kesishma) va vizual; (2) nashrdan oldin ommaviy ta'sir simulyatsiyasi — nashr "ko'r-ko'rona" emas; (3) versiya o'zgarmas, hujjat № majburiy; (4) "Hisob:" shabloni — har ball tushuntiriladi; (5) normativ A-blok tasodifan buzilmaydi.

### Hozirgi holat → kerak
Sahifa, API, `FieldBuilder`, `CriterionEditor`lar yo'q. `validateModel` bor (bo'shliq/kesishma, Σ, competitive faqat B) — **qo'shimcha kerak:** `auto_metric ranges` bali ≤ max tekshiruvi (hozir faqat `range` kind uchun; dvigatel `clamp` qiladi, lekin muallif xatoni ko'rmaydi); `fields_schema` kalit unikalligi; `explain` o'rinbosarlari; `evaluator_role` majburiyligi (dalil bo'lsa).

---

# P3. A/B blok og'irliklari — `/kpi/models/weights`

### 1) URL, maqsad, rollar
- **URL:** `/kpi/models/weights?set=<id>`. **Savol:** "Umumiy reyting A va B dan qanday nisbatda va qaysi ichki hujjat asosida tuziladi, bu qaysi davrlarga ta'sir qiladi?"
- **Rollar:** `kpi.models.manage` — yaratish; o'qish — shu rollar. (Tyutor va komissiya o'z davri og'irligini P9 "Hisob zanjiri"da ko'radi.)

### 2) Ma'lumot manbalari
`kpi_weight_sets` (CHECK `w_a + w_b = 1`, `doc_number`, `doc_date` NOT NULL), `kpi_periods.weight_set_id`, `kpi_criteria.weight` (B, o'qish). API `GET/POST /kpi/weight-sets`. HEMIS yo'q.

### 3) Layout
- **1440/1280:** `PageHeader` "Og'irliklar" + [Yangi to'plam] → info `Alert`: "Umumiy reyting = A × wA + B × wB. Toifa va ustama faqat A-blokdan (501-ilova2 §8)." → jadval → pastda "B mezon vaznlari (faol B versiya)" jadvali (o'qish).

| Ustun | Format | Sort | Kenglik |
|---|---|---|---|
| Nomi | matn | ✓ | auto |
| wA / wB | `0.70 / 0.30` + ikki rangli mini-bar (A — teal, B — ko'k; *nima uchun:* nisbatni bir qarashda ko'rsatadi, ikki raqamdan tezroq) | ✓ (wA) | 160 |
| Hujjat № | mono | — | 140 |
| Hujjat sanasi | sana | ✓ (standart `-doc_date`) | 110 |
| Fayl | 📄 havola | — | 64 |
| Tasdiqlagan | ism | — | 160 |
| Ishlatilgan davrlar | chiplar | — | auto |
| Yaratilgan | sana-vaqt | ✓ | 140 |

- **Drawer (560):** nomi*, wA/wB bog'langan `Slider` (qadam 0.05) + inputlar (0.00–1.00, 2 xona, yig'indi doim 1.00), hujjat №*, sana*, PDF fayl, izoh; jonli misol "A 79.72, B 68.00 → Jami 76.20" (faol davrdan median tyutor qiymatlari bilan, bo'lmasa golden misol).
- **390:** kartalar; drawer to'liq ekran.

### 4) Interaksiyalar
To'plam **tahrirlanmaydi** (faqat yangi); ishlatilgan to'plam o'chirilmaydi (`⋯` → "Nusxa olish"). Davrga ulash — P4 formasida; `open/review` davrga ulashga urinish → 400 "O'zgarish faqat keyingi davrdan kuchga kiradi". Eksport CSV.

### 5) Holatlar
`empty-first`: "Hali og'irliklar to'plami yo'q. Standart: wA = 1, wB = 0 (faqat A-blok)." · B-model nashr qilinmagan bo'lsa, wB > 0 slayderi o'chiq: "B-model nashr qilinmagan — wB faqat 0".

### 6) Mikro-matnlar
"Yangi to'plam" · "Ichki tartib-qoida hujjati raqami" · "Hujjat sanasi" · "Saqlangandan keyin to'plamni o'zgartirib bo'lmaydi" · xato "wA + wB = 1 bo'lishi kerak" · "Hujjat raqami majburiy (mehnat huquqi: xodimlar oldindan tanishtiriladi)".

### 7) Qabul mezonlari
1. **Given** drawer, **When** wA 0.7 kiritilsa, **Then** wB avtomatik 0.30, misol "76.20".
2. **Given** hujjat № bo'sh, **When** saqlansa, **Then** maydon xatosi, so'rov yuborilmaydi; API'ga to'g'ridan — 400.
3. **Given** `2026-Q1 open`, **When** PATCH bilan boshqa weight set ulansa, **Then** 400 `INVALID_TRANSITION`.
4. **Given** to'plam ishlatilgan, **Then** o'chirish amali yo'q, API DELETE — 409.
5. **Given** B-model yo'q, **Then** wB > 0 kiritib bo'lmaydi.
- **E2E:** `kpi-weights.spec.ts`.

### 8) Olindi / yaxshilandi
BRIEF §4 qarori. **Yaxshilandi:** hujjat № va sana DB darajasida majburiy, o'zgarmas, "keyingi davrdan" qoidasi server tomonda — og'irlikni davr o'rtasida jimgina o'zgartirib reytingni burish imkonsiz.

---

# P4. Davrlar — `/kpi/periods`, `/kpi/periods/[id]`

### 1) URL, maqsad, rollar
- **URL:** ro'yxat `/kpi/periods?status=&year=`; sahifa `/kpi/periods/[id]?tab=overview|participants|evidence|results|log`.
- **Savol:** "Qaysi davr hozir qaysi bosqichda, yopishga nima to'sqinlik qilyapti?"
- **Rollar:** admin — yaratish, ochish, ko'rib chiqishga o'tkazish, arxivlash; chair — **yopish**; superadmin — qayta ochish; leadership/commission — o'qish (`kpi.read`) **[P]** (hozir sidebar'da yo'q; davr holati P6/P7 bannerlarida yetarli).

### 2) Ma'lumot manbalari
`kpi_periods`, `kpi_participants` (ochilganda qotiriladi: `student_count`, `load_coef`), `kpi_submissions` (holatlar), `kpi_flags`, `kpi_results`, `audit_log`. API: `GET/POST /kpi/periods`, `GET/PATCH /kpi/periods/:id`, `…/participants`, `…/checklist`, `POST …/transition`, `POST …/reopen`.
HEMIS: talabalar soni — `tutor_students` (sinxron students har 2 soat, D-31) → ochilganda qotiriladi. Yangilanish: checklist har 60 s (sahifa ochiq bo'lsa) yoki qo'lda.

### 3) Layout
**Ro'yxat (1440/1280):** `PageHeader` "Davrlar" + [Yangi davr] → **Gantt-chiziq** (o'quv yili bo'ylab: yil davri va 4 chorak gorizontal chiziqlar, bugungi kun vertikal chiziq, holat rangi) — *nima uchun:* ustma-ust/bo'shliq va "hozir qaysi chorak" bir qarashda; kesishma bo'lsa qizil → jadval:

| Ustun | Format | Sort | Filtr | Kenglik |
|---|---|---|---|---|
| Nomi | matn + ota davr | ✓ | yil | auto |
| Turi | Chorak/Yil | — | ✓ | 90 |
| Boshlanish – Tugash | `01.10–31.12.2026` | ✓ (standart `-starts_on`) | — | 170 |
| Topshirish muddati | sana + "6 kun qoldi" | ✓ | — | 150 |
| A / B versiya | `VM 656 v3` / `B v2` | — | — | 180 |
| Og'irliklar | `0.70/0.30` | — | — | 100 |
| Qatnashuvchilar | son | ✓ | — | 110 |
| Ko'rib chiqilgan | progress `186/214 dalil · 87%` | ✓ | — | 160 |
| Holat | pill | — | ✓ | 130 |

**Davr sahifasi:** sarlavha + **Stepper** `Qoralama → Ochiq → Ko'rib chiqish → Yopilgan → Arxiv` (joriy bosqich ta'kidlangan, har bosqich sanasi va kim) → joriy bosqich **tekshiruv kartasi** (UX §4.9.9 eskizi) → tablar.
- **Umumiy tab:** KPI kartalar (4): Qatnashuvchilar · Topshirilgan dalillar % · Ko'rib chiqilmagan (SLA o'tgan alohida qizil) · Hal qilinmagan flaglar. Grafik: **kunlik kumulyativ topshirish chizig'i** (davr boshidan muddatgacha, ideal chiziq bilan) — *nima uchun:* muddat oxirida "to'planish"ni oldindan ko'rsatadi.
- **Qatnashuvchilar tab:** Tyutor · Fakultet · Talabalar (qotirilgan) · Joriy talabalar (Δ bo'lsa ⚠) · Guruhlar · Koef · Kiritilgan · Sabab. `draft` da tahrirlanadi; `open` dan keyin o'qish. ⚠ `> 150` / `< 120` / guruhlar > 12 **[P]**.
- **Dalillar holati tab:** **heatmap** mezon (qator) × holat (ustun: qoralama, yuborildi, ko'rib chiqilmoqda, qaytarildi, tasdiqlandi, rad, topshirilmagan) — son va % — *nima uchun:* qaysi mezon "tiqilib" qolganini ko'rsatadi; katak → P6 filtr bilan.
- **Natijalar tab:** P7 ga havola (`?periodId=`).
- **Jurnal tab:** `Timeline` audit (o'tishlar, sabablar, bayonnoma №).
- **390:** o'qish; o'tish tugmalari yashirin ("Kompyuterda bajaring").

**Yangi davr drawer (560):** nomi*, turi*, ota davr (chorak uchun yil)*, boshlanish*, tugash* (≥ boshlanish), topshirish muddati* (≥ tugash, ≤ tugash + 10 kun **[P]**), A versiya* (faqat `published`), B versiya, og'irliklar*. Kesishma xatosi: "1-chorak bilan kesishadi (01.10–31.12)".

**Tekshiruvlar (checklist API, server hisoblaydi):**
- *Ochish:* versiyalar nashr qilingan; og'irliklar tanlangan; sanalar to'g'ri va kesishmaydi; qatnashuvchilar ≥ 1; **yuklama anomaliyalari ko'rib chiqilgan** (`> norm_max` yoki `groups > 12` har tyutor — "Tasdiqlayman" yoki chiqarish, sabab bilan); HEMIS sinxroni ≤ 24 soat (aks holda warning, bloklamaydi); so'rovnoma (VII/1.3) mavjud yoki "so'rovnomasiz — 0 ball" tasdig'i.
- *Yopish (chair):* `submit_deadline` o'tgan; ko'rib chiqilmagan dalillar = 0 **yoki** "ko'rib chiqilmaganlar ball olmaydi" checkbox (soni bilan); `proposed` flaglar = 0; oxirgi qayta hisob barcha qatnashuvchilar bo'yicha davr holatidan keyin; invariantlar yashil (§0.14); `over_norm` qo'llangan tyutorlar ro'yxati bayonnomaga kiritilganini tasdiqlash (D-58); yillik davr — Ilmiy kengash qarori № va sana (Q-16).

### 4) Interaksiyalar
O'tishlar — danger modal + oqibat matni; Ochish → bildirishnoma tyutorlarga (§UX 5.5); Yopish → natijalar `final`, `rating_snapshots(final)`, bayonnoma (bosma HTML); Qayta ochish (superadmin) — sabab ≥ 20 belgi, natija diff `kpi_result_diffs`. Eksport: qatnashuvchilar CSV, bayonnoma. Drill-down: heatmap katagi → P6; qatnashuvchi → P9 drawer.

### 5) Holatlar
`empty-first`: "Hali KPI davri yaratilmagan. Birinchi davrni yarating — masalan '2026-2027 o'quv yili, 1-chorak'. [Yangi davr]" · checklist yuklanmadi — xato panel · `period-closed` · `archived`.

### 6) Mikro-matnlar
Tugmalar: "Davrni ochish", "Ko'rib chiqishga o'tkazish", "Davrni yopish", "Arxivlash", "Qayta ochish". Ochish modali: "Qatnashuvchilar ro'yxati qotiriladi (214 tyutor). Tyutorlarga bildirishnoma yuboriladi. Davr ochilgach versiya va og'irliklarni o'zgartirib bo'lmaydi." Yopish modali: "Natijalar yakuniy bo'ladi va reyting qotiriladi. 3 ta ko'rib chiqilmagan dalil ball olmaydi. Bu amalni faqat superadmin bekor qila oladi." Qayta ochish: "Sabab (majburiy, kamida 20 belgi)" · "Natija farqlari saqlanadi".

### 7) Qabul mezonlari
1. **Given** `2026-Q1 01.10–31.12`, **When** `2026-Q2 15.12–31.03` yaratilsa, **Then** maydon xatosi va API 409/400; Gantt'da qizil.
2. **Given** `draft`, tyutor 260 talaba, **When** "Ochish", **Then** tekshiruvda ⚠ "Karimov B.: 260 talaba / 57 guruh — tasdiqlang yoki chiqaring"; hal qilinmaguncha [Ochish] o'chiq.
3. **Given** `open`, **When** tyutorga yangi 10 talaba biriktirilsa, **Then** `kpi_participants.student_count` o'zgarmaydi; qatnashuvchilar tabida "Joriy 142 (Δ +10) ⚠".
4. **Given** `review`, 3 dalil ko'rib chiqilmagan, **When** chair checkbox'siz yopmoqchi bo'lsa, **Then** tugma o'chiq; checkbox bilan — yopiladi, 3 mezon `missing`.
5. **Given** admin (chair emas), **Then** [Davrni yopish] ko'rinmaydi; API — 403.
6. **Given** `closed`, **When** superadmin sababsiz qayta ochsa, **Then** 400; sabab bilan — `review`, diff yozuvi.
- **E2E:** `kpi-period-lifecycle.spec.ts` (yaratish → ochish → muddat → yopish → bayonnoma ko'rinishi), `kpi-period-overlap.spec.ts`.

### 8) Olindi / yaxshilandi
kpi-nsuni "KPI davrlari (nomi, boshlanish, tugash)". **Yaxshilandi:** sanalar teskari/ustma-ust bo'lishi imkonsiz (DB + forma); davr holat mashinasi; qatnashuvchilar va talabalar soni qotiriladi (260/57 holati qayta ko'rib chiqiladi); yopish checklisti va bayonnoma.

---

# P5. Mening KPI (tyutor) — `/kpi/my`

### 1) URL, maqsad, rollar
- **URL:** `/kpi/my?periodId=&tab=evidence|result|history&filter=action&submission=<id>&criterion=<code>`. Sidebar nomi **[P] "Mening KPI"** (G-14), nishon — qaytarilganlar soni.
- **Savol:** "Bu chorakda nima qilishim kerak, qaysi dalilim qaytarildi va nima uchun, hozir nechchi ball va qaysi toifadaman?"
- **Rollar:** faqat `tutor` (O). Boshqa rol URL → 403. Tyutor boshqa tyutor ma'lumotini ko'rmaydi (`?tutor=` e'tiborsiz).

### 2) Ma'lumot manbalari
`kpi_periods`, `kpi_participants`, model versiya (bloklar/mezonlar, `visible_to_tutor=true`), `kpi_submissions` + `kpi_evidence_items` + `files` + `kpi_reviews` + `kpi_submission_events`, `kpi_results` (provisional/final), `kpi_scores`. API: `GET /kpi/submissions?periodId&mine=1`, `POST/PATCH /kpi/submissions`, `POST/DELETE …/files`, `POST …/transition` (`submit, withdraw, resubmit`), `GET /kpi/results/:tutorId?periodId` (o'zi).
HEMIS (faqat sinxron orqali): avtomatik mezonlar — tashriflar (ERP `visits` + Tutor API `visit-list`), davomat, o'zlashtirish, ijtimoiy faollik, tizim foydalanish (`statistics/rating`). Yangilanish: sinxron (D-31/D-49) → `metrics:build` → nightly 04:00 qayta hisob; dalil tasdiqlanganda darhol (`recalc-on-event`).

### 3) Layout
**/me KPI kartasi (F2, shu spetsifikatsiya bo'yicha):** davr nomi + holat · "Topshirishga 6 kun (25.12 18:00)" · progress "9/13 mezon" · "Qaytarilgan: 2" (warning, bosilsa `?filter=action`) · A + toifa nishoni (Oraliq) · [Dalillarni to'ldirish].

**Sarlavha (hamma breakpoint):** "Mening KPI" · davr tanlagich · holat pill · muddat chipi (> 3 kun neutral, ≤ 3 warning, ≤ 1 danger) · progress · `DataFreshness`.
**Banner'lar (ustuvorlik tartibida, bittasi ko'rinadi + "yana 1"):** qaytarilgan dalillar → davr `review` → flag `kpi.tutor_upload` o'chiq → qatnashuvchi emas.

**Tab "Dalillar" (standart):**
- **1440:** chap — bloklar akkordeoni (8/12 ustun), o'ng — yopishqoq "Xulosa" kartasi (4/12): KpiRing (sm, oraliq), "Taxminiy A", toifa chegarasigacha masofa ("Yaxshi toifasigacha 3.20 ball"), "Harakat kerak" ro'yxati (qaytarilgan → to'ldirilmagan → qoralama) — *nima uchun:* tyutor keyingi qadamni izlamaydi.
- **1280:** xulosa kartasi akkordeon ustida gorizontal qator.
- **390:** xulosa — ixcham qator; mezon — karta (kod+nomi, holat pill, ball, bitta asosiy tugma 44 px); drawer → to'liq ekran.
- **Mezon qatori ustunlari:**

| Ustun | Format | Kenglik (1440) |
|---|---|---|
| Kod | mono | 56 |
| Mezon | nomi + 1 qator mexanizm (truncate, tooltip) | auto |
| Max | `7` | 56 |
| Turi | 🔄 Avtomatik / 📎 Dalil / ✎ Baholovchi qo'yadi / 📊 So'rovnoma | 120 |
| Holat | pill (UX §3.7) yoki avtomatik uchun "Hisob:" qisqa | 180 |
| Ball | tasdiqlangan — qalin; taxminiy — kulrang kursiv + "taxminiy"; yo'q — `—` | 90 |
| Muddat/SLA | "Baholash: 18.12 gacha" | 140 |
| Amal | To'ldirish / Tuzatish / Ko'rish / E'tiroz | 120 |

- Filtr: (•) Hammasi ( ) Harakat kerak (N) — `?filter=action`. Saralash — model tartibi (o'zgarmaydi).

**Dalil drawer (560; 390 — to'liq ekran):** UX §4.9.2 tartibi va maydonlari. Qo'shimcha talablar:
- Avto-saqlash 10 s (o'zgarish bo'lsa) + `⌘S`; holat matni; sahifani yopishda saqlanmagan o'zgarish — `beforeunload`.
- Fayl: progress, magic-bytes, ≤ 10 MB, ≤ 10 fayl, skan holati; `infected` — topshirish bloklanadi; sha256 dublikat — warning (bloklamaydi). Mobil — kamera/galereya; rasm EXIF geolokatsiyasi serverda tozalanadi (B2) — UI matni "Rasm metama'lumotlari (joylashuv) olib tashlanadi".
- Havola: faqat http/https; ko'rinishda domen ajratib ko'rsatiladi.
- `date` maydonlari davr ichida bo'lishi shart ("Sana davrdan tashqarida: 01.10–31.12").
- **Topshirish modali:** "Topshirgandan so'ng baholovchi 3 ish kuni ichida ko'rib chiqadi (muddat: 18.12.2026 18:00). Baholovchi olmaguncha qaytarib olishingiz mumkin. Ma'lumot haqqoniyligi uchun javobgarsiz: asossiz yoki soxta ma'lumot — umumiy baldan −10% (501-ilova2 §10)." Checkbox* "Ma'lumotlar to'g'riligini tasdiqlayman".
- **Qaytarilgan:** drawer tepasida sariq panel — baholovchi, vaqt, izoh (to'liq), "Urinish 2"; tuzatilgan maydonlar oldingi urinishga nisbatan "o'zgartirildi" belgisi.
- **E'tiroz (avtomatik mezon):** "Tizimdagi qiymat: Qamrov 72% — 95/132 (04:00)" · "Sizningcha to'g'ri qiymat*" · izoh* (≥ 20 belgi) · dalil fayli*.

**Tab "Natijam":** `KpiAnalysisPanel viewer="tutor"` to'liq sahifada (P9); ustama chegarasi va (davr yopilgan, tasdiqlangan bo'lsa) ustama foizi; reyting o'rni (flag `rating.visible_to_tutors`).
**Tab "Tarix":** jadval Davr · Model · A · Toifa · Holat · Ustama % — qator → shu davr "Natijam"; grafik — **chorak bo'yicha A chizig'i** toifa chegaralari fon zonalari bilan — *nima uchun:* dinamika va toifa o'tishlari.

### 4) Interaksiyalar
Drill-down: /me karta → `/kpi/my?filter=action` → mezon → drawer. Bildirishnomadan `?submission=` — drawer to'g'ridan ochiladi. Eksport: "Mening KPI hisobotim" (bosma HTML, flag `export.pdf`). Bulk: yo'q (har dalil alohida tasdiq). Klaviatura: `J/K` mezonlar, `Enter` ochish, `⌘S`.

### 5) Holatlar
`no-period`: "Hozir ochiq KPI davri yo'q. Keyingi davr ochilganda bildirishnoma olasiz." · qatnashuvchi emas: "Siz {davr} KPI qatnashuvchilari ro'yxatida emassiz. Sabab: {reason}. Savol bo'lsa — Yoshlar bilan ishlash bo'limi." · `period-review` · `period-closed` ("Natijalar yakuniy") · flag o'chiq: "Dalil yuklash vaqtincha o'chirilgan" · avtomatik mezon ma'lumoti yo'q: "∅ Ma'lumot yo'q — HEMIS sinxronidan keyin paydo bo'ladi (oxirgi: {vaqt})" · HEMIS tutor tokeni yo'q (Q-17): "Tashriflar faqat ERP'da yozilganlari hisoblanmoqda. HEMIS'dagi tashriflaringizni ham hisobga olish uchun HEMIS login/paroli bilan bir marta kiring." · offline: topshirish tugmasi o'chiq.

### 6) Mikro-matnlar
"Mening KPI" · "Dalillar" · "Natijam" · "Tarix" · "Harakat kerak" · "To'ldirish" · "Tuzatish" · "Qayta topshirish" · "Qaytarib olish" · "E'tiroz bildirish" · "Qoralama saqlandi 14:32" · "Topshirildi. Baholash muddati: {sana} 18:00" · bo'sh blok "Bu blokda sizdan dalil talab qilinmaydi — ball avtomatik hisoblanadi" · xato "Fayl turi qo'llab-quvvatlanmaydi (PDF, JPG, PNG, DOCX)", "Fayl 10 MB dan katta", "Ko'pi bilan 10 ta fayl", "Xavfli fayl — bloklandi. Boshqa fayl yuklang." · qaytarib olish dialogi "Dalil qoralamaga qaytadi va navbatdan chiqariladi. Davom etasizmi?"

### 7) Qabul mezonlari
1. **Given** `open` davr, `draft` dalil, **When** tyutor topshirsa, **Then** holat "Yuborildi", `due_at = addWorkingDays(submitted_at, 3)` 18:00 (6 kunlik hafta), muddat UI'da aynan shu.
2. **Given** dalil `returned` izoh bilan, **When** tyutor `/kpi/my` ochsa, **Then** banner "2 ta dalil qaytarildi", qator "Tuzatish", drawer'da izoh; qayta topshirishda `attempt=2`, yangi SLA.
3. **Given** `submitted` va baholovchi hali olmagan, **When** "Qaytarib olish", **Then** `draft`; baholovchi olgan bo'lsa — tugma yo'q, API 400 `INVALID_TRANSITION`.
4. **Given** davr `review`, **When** `draft` dalilni topshirishga urinilsa, **Then** tugma yo'q; API 403 `period_closed`.
5. **Given** fayl `infected`, **Then** [Topshirish] o'chiq va sababi ko'rsatiladi.
6. **Given** tyutor A, **When** `/kpi/my?submission=<tyutor B dalili>`, **Then** 404 drawer, mavjudlik oshkor qilinmaydi.
7. **Given** 390 px, **Then** to'ldirish → fayl (kamera) → topshirish oqimi gorizontal scrollsiz, barcha nishonlar ≥ 44 px.
- **E2E:** `kpi-tutor-evidence.spec.ts` (golden yo'l: login → /me karta → dalil → topshirish → komissiya qaytaradi → tuzatish → tasdiq → ball "Natijam"da), `kpi-tutor-mobile.spec.ts` (390), `kpi-tutor-scope.spec.ts`.

### 8) Olindi / yaxshilandi
tyutor.hemis.uz'da tyutor o'z KPI'sini dalil bilan boshqara olmaydi (faqat rahbariyat ko'rinishi). **Yaxshilandi:** dalil hayot sikli, sabab bilan qaytarish, SLA vaqti ko'rinadi, taxminiy ball, avtomatik mezonga e'tiroz; har avtomatik qiymat surat/maxraj bilan (88.5/40.4 tipidagi chalkashlik yo'q).

### Hozirgi holat → kerak
Sahifa yo'q; `/me` KPI kartasi placeholder (G-9); `FormRenderer`, `FileUpload` (F1, Sprint 2) holatini F1.md dan tekshirish; `KpiAnalysisPanel viewer="tutor"` bor (flaglardan faqat `confirmed` ko'rsatadi — to'g'ri).

---

# P6. Komissiya review navbati — `/kpi/review`, `/kpi/review/flags`

### 1) URL, maqsad, rollar
- **URL:** `/kpi/review?periodId=&view=board|table&tab=queue|done&mine=1&sla=&block=&criterion=&faculty=&tutor=&attempt=2&submission=<id>`; flaglar `/kpi/review/flags?status=`.
- **Savol:** "Menda nechta dalil bor, qaysilari muddatdan o'tyapti, keyingisi qaysi?"
- **Rollar/scope:** `kpi.evidence.review` — o'z bloki: 501 — `commission` (hammasi, D-57); 656 — 3-blok `leadership`, 4-blok `prevention_inspector`, qolgani `commission`; chair — hammasi (A); dekan — faqat `kpi.dean_precheck` bilan, faqat izoh/qaytarish (G-11). O'z dalili navbatda yo'q (`reviewer.user_id ≠ tutor.user_id`). Flag taklifi — `kpi.flags.propose`; tasdiq — faqat chair.

### 2) Ma'lumot manbalari
`kpi_submissions` (+items, files, reviews, events), `kpi_approval_stages`, `app_settings.calendar` (ish kunlari), `kpi_flags`. API: `GET /kpi/review-queue` (server SLA hisoblaydi: `sla_state`, `due_at`, `remaining_work_minutes`), `POST /kpi/submissions/:id/transition` (`take, release, approve{score|approved_quantity}, return{comment}, reject{comment}, precheck_note`), `GET/POST /kpi/flags`, `…/confirm`, `…/revoke`. HEMIS yo'q. Yangilanish: navbat 30 s polling (sahifa ko'rinib turganda; `visibilitychange`) **[P]** — 30 s ichida boshqa a'zo olgan karta "olingan" bo'lib yangilanadi; mutatsiyadan keyin darhol.

### 3) Layout
- **SLA chizig'i (sarlavha ostida):** 3 chip-karta: "Muddati o'tgan N" (danger) · "Bugun tugaydi N" (warning) · "Normal N" — bosilsa `?sla=` filtr. Chair/admin uchun 4-chi: "Uzoq ushlab turilgan N" **[P]** (`in_review` > 4 ish soati).
- **1440 Doska:** 5 ustun (UX §4.9.3): Yangi · Ko'rib chiqilmoqda (Men/Boshqalar) · Qaytarilgan · Tasdiqlangan · Rad. Ustun kengligi teng, har ustun vertikal virtualizatsiya (> 50 karta). Saralash `due_at ASC`. Sudrab o'tkazish yo'q.
- **1280:** 3 ustun ko'rinadi (Yangi, Menda, Qaytarilgan), qolgani segment orqali.
- **390:** segment tablar (Yangi | Menda | Qaytarilgan | Yakunlangan), karta ro'yxati; drawer to'liq ekran (dalil yuqorida, baholash pastda yopishqoq panel).
- **Karta:** SLA nishoni · tyutor (avatar, ism, fakultet) · mezon kodi va nomi · taklif ("5 tadbir") · 📎3 · "2-urinish" · baholovchi avatar.
- **Jadval ko'rinishi:**

| Ustun | Format | Sort | Filtr | Kenglik |
|---|---|---|---|---|
| SLA | `SlaIndicator` ("1 kun kechikdi") | ✓ standart `due_at` | ✓ | 140 |
| Tyutor | avatar + ism | ✓ | ✓ | 200 |
| Fakultet | matn | ✓ | ✓ | 140 |
| Mezon | `3.2 Tadbirlar` | ✓ | ✓ | 200 |
| Blok | kod | — | ✓ | 70 |
| Taklif | qiymat + birlik | — | — | 110 |
| Fayllar | son | — | — | 64 |
| Urinish | `2` | ✓ | `≥2` | 70 |
| Yuborilgan | sana-vaqt | ✓ | — | 130 |
| Holat | pill | — | ✓ | 140 |
| Baholovchi | avatar | — | "Men" | 120 |

- **Baholash drawer (720):** UX §4.9.3 eskizi. Qo'shimcha: `FilePreview` (PDF birinchi sahifa, rasm, DOCX — faqat yuklab olish); "Shu tyutorning shu mezon bo'yicha oldingi davr dalili" havolasi; dublikat fayl ogohlantirishi (sha256 boshqa mezon/tyutorda) — **flag taklif uchun asos**; kind bo'yicha ball inputi; [Tasdiqlash · 4.00] ball kiritilmaguncha o'chiq.

**SLA qoidalari (M, ARCH §8.2 aniqlashtirilgan):**
- `due_at = addWorkingDays(submitted_at, 3)`, kun oxiri 18:00, Asia/Tashkent, ish kalendari (6 kunlik, bayramlar).
- **[P]** 18:00 dan keyin yoki dam olish kuni topshirilgan dalil — hisob keyingi ish kunining boshidan (08:00).
- `returned` → SLA to'xtaydi; qayta topshirishda yangi 3 ish kuni.
- Holat: > 1 ish kuni — neutral "2 kun qoldi"; ≤ 1 ish kuni — warning "Bugun 18:00 gacha"/"Ertaga 18:00"; o'tgan — danger "1 kun kechikdi". **Avtomatik tasdiqlash yo'q** — UI buni SLA tooltip'ida yozadi.
- **[P]** `in_review` 4 ish soatidan ko'p — "Uzoq ushlab turilgan"; chair [Qayta taqsimlash] (`release` + boshqa a'zoga tayinlash, izoh bilan).

**Flaglar tabi:** jadval Tyutor · Turi (Soxta ma'lumot / Og'ir huquqbuzarlik / Talaba g'olib) · Asos (dalil havolasi) · Taklif qilgan · Sana · Holat · **Oqibat** (server hisoblaydi: "A 87.00 → 78.30 (×0.90)"; 656 og'ir huquqbuzarlik: "Toifa: Samarali → Qoniqarsiz (majburiy)"). Chair: [Tasdiqlash] (modal: oqibat + izoh*), [Bekor qilish] (izoh*). Taklif qiluvchi ≠ tasdiqlovchi (M).

### 4) Interaksiyalar
- Oqim: karta → `T` olish (409 bo'lsa toast "Bu dalilni Rahimov A. allaqachon oldi", karta yangilanadi) → drawer → `A/R/⇧R` → keyingi karta avtomatik ("Keyingi: …" toast) → navbat tugasa "Navbatda dalil qolmadi. Ajoyib!".
- **[P] Bekor qilish oynasi:** Tasdiqlash/Qaytarish so'rovi **5 s kechiktirib** yuboriladi (toast "Tasdiqlandi · [Bekor qilish 5]"), sahifa yopilsa darhol yuboriladi (`sendBeacon`). `kpi_reviews` o'zgarmasligi saqlanadi — xato bosish narxi kamayadi. Rad etish — har doim modal.
- Bulk: **yo'q** baholash uchun (har qaror ball/izoh talab qiladi); bulk faqat chair uchun "Qayta taqsimlash" va "Qo'yib yuborish".
- Eksport: Excel/CSV "Navbat va SLA hisoboti" (chair/admin): mezon, tyutor, yuborilgan, olingan, qaror, SLA bajarildi/yo'q, kechikish soati.
- Drill-down: SLA chip → filtrlangan ro'yxat → drawer → "Tyutor KPI tahlili" (P9).

### 5) Holatlar
`empty-first` (davr ochilmagan): "Navbat bo'sh — davr hali ochilmagan." · "Navbatda dalil qolmadi" · `mine=1` va bo'sh, umumiy navbatda bor: "Sizga tegishli dalil yo'q. Umumiy navbatda 4 ta bor · [Hammasini ko'rish]" · `period-closed` (o'qish) · 409 · fayl ko'rinishi yuklanmadi: "Faylni ko'rsatib bo'lmadi · [Yuklab olish]" · flag_disabled (dekan).

### 6) Mikro-matnlar
"Tasdiqlash navbati" · "Olish" · "Qo'yib yuborish" · "Tasdiqlash · {ball}" · "Qaytarish" · "Rad etish" · "Flag taklif qilish" · izoh placeholder "Tyutor nimani tuzatishi kerak? (majburiy)" · rad dialogi: sarlavha "Dalilni rad etish", matn "Rad etilgan dalil qayta topshirilmaydi va mezon 0 ball oladi. Tyutor faqat komissiya raisiga e'tiroz bildira oladi.", tugma "Rad etish" · flag tasdiq dialogi: "Flagni tasdiqlash: Soxta ma'lumot — Karimova D.", "Natija: A 87.00 → 78.30. Tyutorga bildirishnoma yuboriladi.", izoh*.

### 7) Qabul mezonlari
1. **Given** dalil dushanba 17:00 topshirilgan (6 kunlik hafta, bayram yo'q), **Then** `due_at` = payshanba 18:00 va karta seshanbagacha neutral, chorshanba 18:00 dan keyin warning, payshanba 18:00 dan keyin danger.
2. **Given** ikki a'zo bir kartani bir vaqtda olsa, **Then** bittasi 200, ikkinchisi 409 va toast; DB'da bitta `reviewer_id`.
3. **Given** `manual_scale` mezoni, **When** ball kiritilmagan, **Then** [Tasdiqlash] o'chiq; API — 400 `fields.score`.
4. **Given** "Qaytarish" izohsiz, **Then** 400 va maydon xatosi.
5. **Given** a'zo ham tyutor, **Then** o'z dalili navbatda yo'q; to'g'ridan API — 403.
6. **Given** 656 model, prevention_inspector, **Then** navbatda faqat 4-blok dalillari; 3-blok kartasini URL bilan ochsa — 404.
7. **Given** komissiya a'zosi flag taklif qilsa, **Then** natija o'zgarmaydi (panelda "Rais tasdig'ini kutmoqda"); chair tasdiqlagach `recalc-on-event` va A ×0.90.
8. **Given** dekan, flag o'chiq, **Then** navbat sidebar'da yo'q va API 403 (G-11).
- **E2E:** `kpi-review-flow.spec.ts`, `kpi-review-sla.spec.ts` (soat soxtalashtirilgan — Playwright `clock`), `kpi-review-concurrency.spec.ts` (2 kontekst), `kpi-flags.spec.ts`.

### 8) Olindi / yaxshilandi
kpi-nsuni: "Yangi → Mudir tasdiqladi → Bo'lim tasdiqladi; rad". tyutor.hemis.uz "Arizalar monitoringi" (baholash %). **Yaxshilandi:** bitta bosqich (SLA 3 ish kuni bilan mos, D-23), SLA ish kalendari bilan, qaytarish ≠ rad, izoh majburiy, bir vaqtda olish qulfi, klaviatura bilan ishlash (dalilga < 60 s maqsad), avtomatik tasdiqlash yo'q, flag — taklif/tasdiq ajratilgan.

---

# P7. Natijalar — `/kpi/results`

### 1) URL, maqsad, rollar
- **URL:** `/kpi/results?periodId=&view=table|matrix&faculty=&course=&group=&category=&forced=1&missing=1&q=&sort=&page=&tutor=<id>`.
- **Savol:** "Har tyutor qaysi mezon bo'yicha qancha oldi, qayerda ma'lumot yo'q, natija ishonchlimi?"
- **Rollar:** admin, leadership, chair — global; commission, prevention, dean — scope; tyutor — yo'q (o'zi P5). [Qayta hisoblash] — `kpi.results.recalculate` (admin).

### 2) Ma'lumot manbalari
`kpi_results`, `kpi_scores`, `kpi_participants`, `kpi_result_diffs`, `anomalies` (KPI), `jobs` (qayta hisob holati). API: `GET /kpi/results?periodId[&view=matrix]` (`meta: asOf, engineVersion, modelHash, invariants, demo`), `GET /kpi/results/:tutorId`, `POST /kpi/results/recalculate` (202). HEMIS — sinxron orqali (P5 §2). Yangilanish: nightly 04:00 + hodisa; sahifada qayta hisob job'i holati 5 s polling.

### 3) Layout
- **KPI kartalar (5):** Hisoblangan / qatnashuvchilar ("212/214") · O'rtacha A (median kichik matnda) · Chegaraviy buzilishlar (danger) · Baholanmagan · Ochiq dalillar (bosilsa P6).
- **Grafik:** `KpiScaleBar` ustida **taqsimot nuqtalari (strip/beeswarm)** — har tyutor nuqta, o'rtacha marker — *nima uchun:* histogrammadan farqli, chegaralar yonidagi tyutorlarni (85.9 vs 86) ko'rsatadi, bu ustama uchun muhim; 390 da histogrammaga almashadi.
- **Jadval ko'rinishi:**

| Ustun | Format | Sort | Filtr | Kenglik |
|---|---|---|---|---|
| # | reyting o'rni (§0.8) | — | — | 56 |
| Tyutor | avatar, F.I.O, fakultet (2 qator), ⚠ anomaliya | ✓ | `q`, fakultet | 240 sticky |
| Talabalar | `132` yoki `110 ×0.95` (warning) yoki `160 ×1.10` | ✓ | — | 110 |
| Blok 1…N | `21.40/25` + mini-bar (dinamik, model bloklaridan) | ✓ | — | 96 har biri |
| A | qalin, 2 xona; overflow "+10.70" | ✓ (standart reyting) | — | 80 |
| B / Jami | B-model bo'lsa | ✓ | — | 80/80 |
| Toifa | `KpiCategoryBadge` (+🔒 forced) | — | ✓ | 150 |
| To'liqlik | `∅ 2` (missing), `⏳ 1` (pending) | ✓ | `missing=1` | 90 |
| Holat | Oraliq / Yakuniy | — | — | 100 |
| Δ | "+1.20" (oldingi hisobdan, `kpi_result_diffs`) | ✓ | — | 80 |

- **Matritsa ko'rinishi (`view=matrix`):** tyutor (qator, sticky) × mezon (ustun, blok bo'yicha guruhlangan ikki qatorli sarlavha); katak — ball, fon — ketma-ket (sequential teal) ball/max bo'yicha, belgilar `∅` missing, `⏳` pending, `✎` override; ustun sarlavhasida mezon o'rtachasi — *nima uchun heatmap:* 214×19 jadvalda "qaysi mezon hammada past" va "qaysi tyutorda bo'sh" naqshlari faqat rang orqali ko'rinadi. 1280 da gorizontal scroll, blok sarlavhalari yopishqoq.
- **390:** faqat Jadval; karta: #, ism, KpiRing sm, toifa, to'liqlik.

### 4) Interaksiyalar
- Drill-down: karta "Chegaraviy buzilishlar" → `?forced=1` → qator → P9 drawer → mezon → dalil (P6 drawer o'qish rejimi).
- [Qayta hisoblash] (admin): modal "Ochiq davr bo'yicha 214 tyutor qayta hisoblanadi. Faqat kirish ma'lumoti o'zgarganlar yangilanadi." → 202 → toast + job progress → yakunda "12 ta natija o'zgardi · [Farqlarni ko'rish]".
- Eksport: CSV/Excel — tyutor × blok × mezon + "Hisob:" (matritsa); bayonnoma (faqat yopilgan davr). Invariant buzilgan bo'lsa eksport o'chiq.
- Bulk: tanlangan tyutorlar → "Natija PDF (har biri)" (Sprint 3), "Flag taklif" emas (har biri asos talab qiladi).

### 5) Holatlar
`empty-first`: "Bu davr uchun KPI hisoblanmagan. Davr holati: {holat}." · hisob bajarilmoqda: info banner progress bilan · `demo` · `demo_data` anomaliyasi: "Natijalar faqat 3/214 tyutorda — ma'lumot to'liq emas" · invariant buzilgan: danger "Natijalar yaxlitligi buzilgan: toifalar yig'indisi 210 ≠ hisoblangan 212. Administratorga xabar berildi. Eksport vaqtincha o'chirilgan." · `stale`.

### 6) Mikro-matnlar
"KPI natijalari" · "Jadval" · "Matritsa" · "Qayta hisoblash" · "Navbatga qo'yildi" · "Faqat chegaraviy buzilishlar" · "Ma'lumoti to'liq emaslar" · tooltip `∅` "Ma'lumot yo'q — 0 ball (siyosat: missing = zero)", `✎` "Komissiya qo'lda tuzatgan (izoh bilan)" · footer "Dvigatel {v} · model {hash8} · hisob {vaqt}".

### 7) Qabul mezonlari
1. **Given** 656 natija A 79.72, koef 0.95, **Then** Talabalar ustunida "110 ×0.95" warning va A 75.73.
2. **Given** barcha metrikalar null va A=0, **Then** toifa "Baholanmagan" (kulrang), **emas** "Qoniqarsiz (majburiy)" (D-56; G-5 tuzatilishi sharti).
3. **Given** dekan (Tarix), **When** `?faculty=<Fizika>` URL bilan, **Then** faqat Tarix natijalari, chip qulflangan.
4. **Given** invariant buzilishi (fixture), **Then** danger banner va eksport tugmasi o'chiq; API `meta.invariants.ok=false`.
5. **Given** admin [Qayta hisoblash], **When** job tugasa, **Then** o'zgargan qatorlarda Δ va `kpi_result_diffs` yozuvi; o'zgarmaganlar `updated_at` o'zgarmaydi (hash).
6. **Given** matritsa, **Then** 214×19 katak 1280 da < 200 ms INP bilan scroll (virtualizatsiya).
- **E2E:** `kpi-results.spec.ts`, `kpi-results-scope.spec.ts`, `kpi-recalc.spec.ts`.

### 8) Olindi / yaxshilandi
tyutor.hemis.uz "Tyutor KPI" reyting jadvali (blok ballari). **Yaxshilandi:** mezon darajasidagi matritsa; ma'lumot yo'q ≠ 0; har natija dvigatel versiyasi + model hash bilan; qayta hisob farqlari; invariantlar (kontrakt yig'indisi tipidagi xatolar ko'rinadi va eksport bloklanadi); demo belgisi.

---

# P8. Universitet dashboard → "Tyutor KPI" — `/dashboard/tutor-kpi`

### 1) URL, maqsad, rollar
- **URL:** `/dashboard/tutor-kpi?periodId=&model=&faculty=&course=&category=&forced=1&tutor=<id>`.
- **Savol (rahbariyat):** "Universitetda tyutorlar KPI'si qanday, kim eng yaxshi, kim chegaraviy talabni buzgan, yuklama me'yordami?"
- **Rollar:** `dashboard.read` + `kpi.read`: admin/leadership/chair global; commission/prevention/dean scope. Tyutor — yo'q.

### 2) Ma'lumot manbalari
`GET /dashboard/tutor-kpi?periodId` (agregat + qatorlar, `-total`), `GET /kpi/results/:tutorId` (drawer). Jadvallar: `kpi_results`, `kpi_participants`, `rating_snapshots`. HEMIS — sinxron orqali. Yangilanish: P7 bilan bir xil.

### 3) Layout
- **KPI kartalar (5, UX §4.2.5):** O'rtacha KPI · Eng yuqori (ism, ball) · Yuklama "o'rtacha 124 / me'yor 120–150" (`ZoneValue`) · Chegaraviy buzilishlar (danger) · Baholanmagan.
- **Shkala + taqsimot:** `KpiScaleBar` (model chegaralari) + har toifadagi tyutorlar soni segment ustida ("Samarali 92") + o'rtacha marker.
- **Ikkinchi grafik (1440 da yonma-yon, 1280/390 da ostida):** **fakultetlar bo'yicha 100% stacked bar** (toifa ulushlari, gorizontal, fakultet nomi chapda, n o'ngda) — *nima uchun:* fakultetlar hajmi har xil; mutlaq son emas, ulush taqqoslanadi; gorizontal — uzun o'zbekcha nomlar sig'adi.
- **Reyting jadvali** (qulflangan tartib): # · Tyutor · Talabalar (×koef) · Blok ballari (dinamik) · A · (B, Jami) · Toifa · Holat. Saralash yo'q (§0.8). Sahifalash 50.
- **390:** kartalar 2×N, grafiklar to'liq kenglik, jadval → karta (#, ism, KpiRing sm, toifa).

### 4) Interaksiyalar
Karta "Chegaraviy buzilishlar" → `?forced=1`; qator → P9 drawer (720, URL `?tutor=`); grafik segmenti → `?category=` / `?faculty=`. Eksport: Excel (tyutor × blok × mezon + "Hisob:"), PDF — faqat yopilgan davr. Klaviatura `J/K` qatorlar, `Enter` drawer.

### 5) Holatlar
P7 bilan bir xil + davr `draft`: "Bu davr uchun KPI hisoblanmagan. Davr: Qoralama." Model filtri ochiq davr modelidan farqli bo'lsa: "Bu davr {model} bo'yicha baholanadi".

### 6) Mikro-matnlar
Tab "Tyutor KPI" · kartalar "O'rtacha KPI", "Eng yuqori", "Biriktirilgan talabalar / me'yor", "Chegaraviy buzilishlar", "Baholanmagan" · shkala izohi "Toifa chegaralari {model} v{N} dan".

### 7) Qabul mezonlari
1. **Given** 3 tyutor teng `total`, `A`, `rawA`, **Then** uchalasi bir xil o'rin "=3", keyingisi "6".
2. **Given** jadval, **When** sarlavha bosilsa, **Then** saralash o'zgarmaydi (sarlavhalar tugma emas).
3. **Given** natija 214 dan 3 tasida, **Then** `demo_data` banneri.
4. **Given** stacked bar, **Then** har fakultet satri yig'indisi 100% va `n` = shu fakultet qatnashuvchilari (invariant).
5. **Given** qator bosilsa, **Then** URL'da `?tutor=` va "Orqaga" drawer'ni yopadi.
- **E2E:** `dashboard-tutor-kpi.spec.ts`.

### 8) Olindi / yaxshilandi
tyutor.hemis.uz "Tyutor KPI" tabi (kartalar, shkala chizig'i, reyting jadvali, o'ng panel). **Yaxshilandi:** demo 3 tyutor o'rniga haqiqiy qatnashuvchilar va demo ogohlantirishi; reyting qulflangan va teng o'rinlar; fakultet kesimi ulushlarda; yuklama me'yori zonasi.

### Hozirgi holat → kerak
`DashboardView.tsx` placeholder "Sprint 2" (G-8). `GET /dashboard/tutor-kpi` yo'q.

---

# P9. "Tyutor KPI tahlili" paneli (`KpiAnalysisPanel`)

### 1) URL, maqsad, rollar
- Drawer 720 px: P7, P8, P10, `/tutors/[id]?tab=kpi` — URL `?tutor=<id>&periodId=`; tyutor — `/kpi/my?tab=result` (to'liq sahifa, `viewer="tutor"`).
- **Savol:** "Bu tyutor nima uchun aynan shu ballni oldi?" — har raqamning kelib chiqishi.
- **Rollar:** `kpi.read` scope; scope tashqarisi — drawer ichida 404.

### 2) Ma'lumot manbalari
`GET /kpi/results/:tutorId?periodId` → `{ result: KpiResultDto, context: KpiPanelContext }` (`components/kpi/types.ts`); `context.decisions` — `kpi_reviews` (kim, qachon), `context.flags` — `kpi_flags`. HEMIS: yo'q (natija ichidagi metrikalar asOf bilan).

### 3) Layout (UX §5.4 eskizi — o'zgarishsiz) + aniqlashtirishlar
- Sarlavha nishonlari; KpiRing (lg 140; drawer'da md 96 **[P]** — 720 px ichida joy); A/B/Jami; toifa; ustama chegarasi; **Hisob zanjiri** (har modifikator `before → after`); chegaraviy talablar; flaglar; bloklar (eng past foizli blok birinchi ochiq — mobil); har mezon: progress, ball, manba nishoni, "Hisob:" (≤ 2 qator + "ko'proq").
- **[P] "Ma'lumot manbalari" ixcham bo'limi (pastda):** har avtomatik metrika: nomi, qiymat, surat/maxraj, davr oralig'i, manba (HEMIS endpoint yoki ERP), asOf — 88.5/40.4 tipidagi savollarga javob.
- Footer: [Dalillar ro'yxati] [PDF/bosma] [Flag taklif qilish] · "Dvigatel {v} · hash {8}".

### 4) Interaksiyalar
Mezon → dalil drawer (ruxsat bo'lsa) yoki tavsif popover; [Flag taklif qilish] → drawer (turi, asos dalil — combobox shu tyutor dalillaridan, izoh*) — tyutor uchun yo'q; bosma — `@media print` A4 (bloklar ochiq, ranglar + matn). `Esc` yopadi; `J/K` (ro'yxat kontekstida) keyingi tyutor **[P]**.

### 5) Holatlar
Skelet (aylana + 5 blok) — mavjud (`KpiAnalysisPanelSkeleton`); natija yo'q — mavjud (`KpiAnalysisEmpty`); xato — mavjud; forced; not_evaluated; provisional; overflow; flag `proposed` ("Natijaga hali ta'sir qilmaydi").

### 6) Mikro-matnlar
Mavjud koddagi matnlar qabul qilinadi; qo'shimcha: "Ma'lumot manbalari", "Flag taklif qilish", "Asos (dalil)*", "Izoh*", "Taklif yuborildi — rais tasdig'ini kutmoqda".

### 7) Qabul mezonlari
1. **Given** 501 golden `501-10`, **Then** zanjir "87.00 → ×1.10 → 95.70 → +15 → 110.70 → cap 100 → 100.00", overflow "+10,70".
2. **Given** 656 golden 3 (og'ir huquqbuzarlik), **Then** ball 79.72 ko'rinadi, toifa "Qoniqarsiz (chegaraviy talab)" 🔒, sabab matni.
3. **Given** `656-18`, **Then** "Baholanmagan", aylana bo'sh, forced emas.
4. **Given** tyutor viewer, **Then** flag tugmasi yo'q, `proposed` flaglar ko'rinmaydi.
5. **Given** progress barlar, **Then** `aria-valuenow/max` va matnli qiymat; axe 0 serious.
- **E2E/vizual:** `kpi-panel.spec.ts` (golden 1, forced, not_evaluated, overflow — skrinshot 1440/390, yorug'/qorong'i).

### 8) Olindi / yaxshilandi
tyutor.hemis.uz o'ng paneli (avatar, nishonlar, aylana, blok kartalari, "Hisob:", chegaraviy talablar). **Yaxshilandi:** modifikator zanjiri, manba nishoni (kim tasdiqlagan), flaglar holati, overflow, not_evaluated, ma'lumot manbalari bo'limi, tyutorning o'zi ham aynan shu panelni ko'radi.

### Hozirgi holat → kerak
Komponent tayyor va sifatli (holatlar, a11y). Kerak: real loader (`api.server.ts` mock → API), PDF/flag tugmalari (hozir `disabled`), flag kodlari snake_case (G-7), "Ma'lumot manbalari" bo'limi, KpiRing drawer'da md.

---

# P10. Reyting — `/kpi/rating`

### 1) URL, maqsad, rollar
- **URL:** `/kpi/rating?periodId=&scope=total|A|B&faculty=&category=&q=&page=`.
- **Savol:** "Tyutorlar qaysi tartibda va bu tartib qanchalik barqaror (oldingi davrga nisbatan)?"
- **Rollar:** `kpi.rating.read` (leadership, commission, chair, prevention R; dean S); tyutor — flag `rating.visible_to_tutors` bilan (O + hamma ismlar), o'z qatori ajratilgan.

### 2) Ma'lumot manbalari
`rating_snapshots` / `rating_snapshot_rows` (`provisional` — har kecha, `final` — davr yopilganda), oldingi davr snapshoti (Δ o'rin). API `GET /kpi/rating?periodId&scope=`. HEMIS — bilvosita.

### 3) Layout
- Sarlavha: "Reyting" · almashtirgich **Jami | A-blok | B-blok** · holat "Oraliq reyting (har kecha 04:00 yangilanadi)" yoki "Yakuniy — 30.12.2026".
- **Kartalar:** O'rtacha · Median · Toifalar taqsimoti (bitta **gorizontal stacked bar** — 4 toifa + baholanmagan, son va %) — *nima uchun:* bitta qatorda nisbatni beradi, donutdan aniqroq solishtiriladi.
- **Jadval:** O'rin (=3, medal 1–3) · Tyutor · Fakultet · Talabalar · A · B · Jami · Toifa · O'zgarish (▲3 / ▼1 / "yangi") — saralash **yo'q** (scope bo'yicha DESC, §0.8). Teng o'rinlar tooltip.
- **390:** karta (o'rin, ism, Jami, toifa); tyutor uchun yopishqoq "Mening o'rnim" tugmasi.

### 4) Interaksiyalar
Qator → P9 (xodimlar); tyutor — faqat o'z qatori bosiladi. "Mening o'rnim" — scroll + ta'kid. Eksport Excel/PDF (xodimlar). Filtr fakultet — o'rinlar **universitet bo'yicha** qoladi, yonida "fakultet ichida #4" **[P]** (aks holda filtr o'rinni buzadi).

### 5) Holatlar
Snapshot yo'q: "Reyting birinchi tungi hisobdan keyin paydo bo'ladi (04:00)." · flag o'chiq (tyutor URL bilan) — `feature-off` · `provisional` banner.

### 6) Mikro-matnlar
"Reyting" · "Jami" · "A-blok" · "B-blok" · "Mening o'rnim" · tooltip "Teng ball: Jami → A → xom A bo'yicha ham teng — bir xil o'rin" · "Baholanmagan tyutorlar reytingga kirmaydi (N)".

### 7) Qabul mezonlari
1. **Given** snapshot, **Then** qatorlar `total DESC, A DESC, rawA DESC`, teng uchlik — bir xil o'rin.
2. **Given** `scope=A`, **Then** A bo'yicha tartib, B-mezonlar ta'sir qilmaydi.
3. **Given** tyutor, flag o'chiq, **Then** sidebar'da yo'q, URL → "Bu funksiya hozircha o'chirilgan".
4. **Given** fakultet filtri, **Then** o'rin raqamlari universitet o'rni, qo'shimcha "fakultet ichida #N".
5. **Given** davr yopilgan, **Then** "Yakuniy" va qiymatlar keyingi qayta hisobda o'zgarmaydi (snapshot `final`).
- **E2E:** `kpi-rating.spec.ts` (tartib, teng o'rin, tyutor ko'rinishi).

### 8) Olindi / yaxshilandi
kpi-nsuni xatosi (JAMI bo'yicha saralanmagan) va tyutor.hemis.uz reytingi. **Yaxshilandi:** server tartibi qulflangan, adolatli teng o'rinlar, yakuniy snapshot o'zgarmas, Δ o'rin.

---

# P11. Rag'bat / ustama — `/kpi/incentives`

### 1) URL, maqsad, rollar
- **URL:** `/kpi/incentives?periodId=&faculty=&category=&status=proposed|approved&group=`.
- **Savol:** "Kim qancha ustama oladi, bu toifa chegarasiga mosmi va qaysi buyruq bilan?"
- **Rollar:** admin, chair — tahrir (`kpi.incentives.manage`, Q-15 standart); leadership — o'qish; dean — scope o'qish; tyutor — o'z ustamasi P5 "Natijam"da. **[P] Vakolat ajratish:** foizni taklif qilgan foydalanuvchi uni tasdiqlay olmaydi (admin taklif → chair tasdiq yoki aksincha).

### 2) Ma'lumot manbalari
`incentives` (CHECK `percent ≤ bonus_cap_pct`), `incentive_groups`, `kpi_results` (`final`), toifa `bonus_cap_pct`. API: `GET /kpi/incentives`, `PUT /kpi/incentives/:tutorId`, `POST …/fill-by-category`, `POST …/approve` (bulk), `POST …/groups`. HEMIS yo'q. Ustama — **bazaviy oylik foizi**; ERP summa hisoblamaydi (NORMATIVE §4).

### 3) Layout
- **Kartalar:** toifalar soni (A'lo/Yaxshi/Qoniqarli/Qoniqarsiz) · Taklif / Tasdiqlangan · O'rtacha ustama %.
- **Grafik:** ball oraliqlari histogrammasi (10 ballik, toifa chegaralari vertikal chiziqlar) — *nima uchun:* kpi-nsuni "ball oraliqlari statistikasi" + chegara yonidagi to'planishni ko'rsatadi.
- **Jadval:**

| Ustun | Format | Sort | Filtr | Kenglik |
|---|---|---|---|---|
| O'rin | §0.8 | — | — | 64 |
| Tyutor | ism, fakultet | ✓ | ✓ | 220 |
| A | 2 xona | ✓ (standart reyting) | — | 80 |
| Toifa | badge | — | ✓ | 140 |
| Chegara | `≤ 50%` | — | — | 90 |
| **Ustama %** | inline input 0–cap, qadam 5 **[P]**; > cap → qizil chegara "Chegara 50%" | ✓ | — | 120 |
| Guruh | nomi | — | ✓ | 140 |
| Buyruq № / sana | mono | — | — | 150 |
| Taklif qilgan / Tasdiqlagan | ism | — | — | 160 |
| Holat | Taklif/Tasdiqlangan | — | ✓ | 120 |

- **390:** o'qish rejimi kartalar.

### 4) Interaksiyalar
[Toifa bo'yicha to'ldirish] — oldindan ko'rish jadvali ("214 qatorga cap qiymati taklif sifatida qo'yiladi; mavjud 12 qiymat ustidan yozilmaydi") · [Guruh yaratish] (nomi, asos — o'rin/ball, oraliq, hujjat №*, sana*) — o'rin asosida **teng o'rinlilar to'liq kiradi** (§0.8) · bulk "Tasdiqlash" (tanlanganlar; o'zi taklif qilganlar avtomatik chiqariladi + xabar) · Eksport Excel "Rag'batlantirish ro'yxati" (toifa, foiz, buyruq №) — buyruq loyihasi uchun.

### 5) Holatlar
Davr yopilmagan: banner "Natijalar oraliq; ustama faqat davr yopilgandan keyin tasdiqlanadi" (tasdiqlash o'chiq, taklif mumkin) · Qoniqarsiz — input o'chiq, "Intizomiy taklif" nishoni (avtomatik jazo emas) · forced — xuddi shunday · `empty-first`: "Natijalar yo'q — avval davrni yoping."

### 6) Mikro-matnlar
"Rag'batlantirish" · "Toifa bo'yicha to'ldirish" · "Guruh yaratish" · "Tasdiqlash" · xato "Ustama {cap}% dan oshmasligi kerak (toifa: Yaxshi)" · "O'zingiz taklif qilgan ustamani tasdiqlay olmaysiz" · dialog "12 ta ustama tasdiqlansinmi? Tasdiqlangandan keyin o'zgartirish faqat yangi buyruq bilan."

### 7) Qabul mezonlari
1. **Given** "Yaxshi" (cap 50), **When** 60 kiritilsa, **Then** maydon xatosi, API 400 (CHECK).
2. **Given** davr `review`, **Then** [Tasdiqlash] o'chiq.
3. **Given** admin taklif qilgan, **When** o'sha admin tasdiqlasa, **Then** 403 `FORBIDDEN reason=same_actor`.
4. **Given** guruh "o'rin 1–10" va 10–11-o'rinlar teng, **Then** 11 tyutor guruhga kiradi, xabar "teng o'rin sababli +1".
5. **Given** Qoniqarsiz, **Then** input o'chiq, eksportda "Intizomiy taklif".
- **E2E:** `kpi-incentives.spec.ts`.

### 8) Olindi / yaxshilandi
kpi-nsuni "rag'bat guruhlari (o'rin/ball), Excel". **Yaxshilandi:** foiz toifa chegarasi bilan DB darajasida cheklangan, vakolat ajratish, teng o'rin adolati, buyruq № majburiy.

---

# P12. "Eng yaxshi tyutor" tanlovi — `/kpi/contest`

### 1) URL, maqsad, rollar
- **URL:** `/kpi/contest?year=&tab=nominations|candidates|judging|results|protocol&nomination=&stage=faculty|university`. Flag `contest.enabled` (Sprint 4).
- **Savol:** "Tanlov qaysi bosqichda, kim nomzod, hakamlar baholab bo'ldimi, g'oliblar kim?"
- **Rollar (D-45):** `kpi.contest.manage` (admin, chair); Tashkiliy ishchi guruh/hakamlar — `contest_members` (`organizer|jury`, nominatsiya bo'yicha); tyutor — ariza (`kpi.contest.apply`); leadership — o'qish. O'z nomzodligini baholash taqiq.

### 2) Ma'lumot manbalari
`contests`, `contest_members`, `contest_candidates`, `contest_scores`, `files` (portfolio, ZIP — faqat shu yerda, D-65). API `/kpi/contests/**`. KPI natijasi — faqat ma'lumot uchun (ballga ta'sir qilmaydi **[N]** 3-ilova). HEMIS yo'q.

### 3) Layout
- Sarlavha: yil, bosqichlar chizig'i **Fakultet bosqichi (oktabr 2-o'n kunligi) → OTM bosqichi (noyabr 3-o'n kunligi)**, holat.
- Tablar (UX §4.9.11): **Nominatsiyalar** (3 karta + baholash varaqasi: mezon, max ball — soddalashtirilgan konstruktor) · **Nomzodlar** (Tyutor · Fakultet · Nominatsiya · Bosqich · Hujjatlar · KPI (ma'lumot) · Holat) · **Baholash** (hakam: nomzod kartasi + varaqa inputlari + izoh; boshqa hakamlar ballari yakunlanguncha yashirin) · **Natijalar** (nominatsiya bo'yicha kamayish tartibida, o'rin, mukofot) · **Bayonnoma**.
- **Natijalar grafigi:** har nominatsiya uchun nomzodlar bo'yicha gorizontal bar (o'rtacha hakam bali) + hakamlar orasidagi tarqoqlik (min–max chiziq) **[P]** — *nima uchun:* hakamlar kelishmovchiligi (adolat) ko'rinadi.
- **390:** hakam varaqasi kartalarda to'liq ishlaydi; ariza formasi mobil.

### 4) Interaksiyalar
Ariza (tyutor): nominatsiya, fayllar (har biri ≤ 10 MB, ZIP ruxsat), checkbox* "Ma'lumotlar haqqoniyligi uchun javobgarman". Fakultet 1–3-o'rin → [Keyingi bosqichga yo'llash] (bulk). Hakam: varaqa → saqlash → [Yakunlash] (o'zgarmas). Eksport: natijalar Excel, bayonnoma bosma.

### 5) Holatlar
"Bu yil tanlov hali e'lon qilinmagan" · ariza muddati tugagan · hakam a'zo emas → 404 · baholash yakunlanmagan — natijalar yashirin "Natijalar barcha hakamlar yakunlagach ko'rinadi (3/5)".

### 6) Mikro-matnlar
"Eng faol targ'ibotchi tyutor", "Eng faol kitobxon tyutor", "Eng faol tashabbuskor tyutor" · "Ariza topshirish" · "Keyingi bosqichga yo'llash" · "Baholashni yakunlash" (dialog "Yakunlangandan keyin ballarni o'zgartirib bo'lmaydi").

### 7) Qabul mezonlari
1. **Given** hakam A baholamagan, **Then** hakam B'ning ballari A'ga ko'rinmaydi.
2. **Given** hakam ayni paytda nomzod, **Then** o'z kartasi baholash ro'yxatida yo'q; API 403.
3. **Given** natijalar, **Then** ballar kamayish tartibida, teng ball — bir xil o'rin.
4. **Given** flag o'chiq, **Then** sidebar'da yo'q, URL → `feature-off`.
5. **Given** ZIP fayl, **Then** SR-UP-03 cheklovlari (ichki fayllar soni/hajmi) serverda tekshiriladi, buzilsa rad.
- **E2E:** `kpi-contest.spec.ts` (Sprint 4).

### 8) Olindi / yaxshilandi
3-ilova (BRIEF). **Yaxshilandi:** "Ishchi komissiya" atamasi o'rniga haqiqiy organlar (tashkiliy guruh, hakamlar) a'zoligi; hakam ballari yashirin; manfaatlar to'qnashuvi taqiqi; KPI faqat ma'lumot.

---

# P13. So'rovnomalar (admin) — `/kpi/surveys`

### 1) URL, maqsad, rollar
- **URL:** `/kpi/surveys?periodId=&status=`, `/kpi/surveys/[id]?tab=questions|links|results`.
- **Savol:** "Talabalar so'rovnomasi har guruhda tarqatildimi, yetarli javob bormi (≥ 5 va ≥ 30%)?"
- **Rollar:** admin (hammasi), dean (o'z guruhlari havolalari, `surveys.manage` S). **Tyutor havola/QR'ni ko'rmaydi va tarqatmaydi (D-64).**

### 2) Ma'lumot manbalari
`surveys`, `survey_questions`, `survey_links` (`token_hash`, `max_uses ≤ guruh hajmi`), `survey_results` (agregat). API `GET/POST /surveys`, `GET/PATCH /surveys/:id`, `GET/POST /surveys/:id/links`, `GET /surveys/:id/results`. `eligible` — davr ochilganda qotirilgan `student_count` (NORMATIVE §7). HEMIS: guruh tarkibi sinxron orqali.

### 3) Layout
- Ro'yxat jadvali: Nomi · Davr · Holat · Ochilish–yopilish · Guruhlar · Javoblar (respondentlar/talabalar, %) · Natija holati (Yetarli / Kam javob).
- **Havolalar tabi:** guruh qatorlari — tyutor, talabalar, havola (nusxalash), [QR chop etish] (A4), muddat, ishlatilgan/max; **progress ustuni** — ishtirok % va 30% chegara belgisi (*nima uchun:* qaysi guruhga qayta eslatish kerakligini ko'rsatadi).
- **Natijalar tabi:** tyutor bo'yicha respondentlar, o'rtacha (1–5), ball; `< min` — "Kam javob (3/5) — natija ko'rsatilmaydi". Alohida javoblar **hech qachon**; matnli javoblar — faqat komissiyaga va ≥ 5 javobda (D-64), tartib tasodifiy, vaqtsiz.
- **390:** havolalar — karta + QR.

**[P] Local muhit ogohlantirishi (M):** `APP_ORIGIN` loopback (`127.0.0.1`/`localhost`) bo'lsa havolalar tabi tepasida warning: "Havolalar faqat shu kompyuterda ochiladi (`http://127.0.0.1:3200`). Talabalar telefonidan ishlashi uchun server domeni kerak (Q-01). Hozircha sinov uchun shu kompyuter brauzeridan foydalaning." QR chop etish tugmasi shu holatda tasdiq so'raydi.

### 4) Interaksiyalar
Yangi so'rovnoma — standart shablon "501 VII / 656 1.3" (odob-axloq, madaniyat, do'stona munosabat, shaxsiy sifatlar — [N]), min javob 5, min ulush 30%. Havolalar guruhlar bo'yicha bulk yaratiladi; token faqat yaratilganda bir marta ko'rsatiladi (DB'da hash) — keyin "Yangi havola" (eskisi bekor). Eksport: agregat natijalar CSV.

### 5) Holatlar
`empty-first`: "Hali so'rovnoma yo'q. [Standart shablondan yaratish]" · flag `surveys.enabled` o'chiq · yopiq so'rovnoma — o'qish.

### 6) Mikro-matnlar
"So'rovnomalar" · "Havolalar" · "QR chop etish" · "Havolani nusxalash" · "Kam javob ({n}/{min}) — anonimlik uchun natija ko'rsatilmaydi" · "Havola bir marta ko'rsatiladi. Yo'qotsangiz yangisini yarating."

### 7) Qabul mezonlari
1. **Given** guruh 25 talaba, **When** havola `max_uses=30`, **Then** 400 "max_uses ≤ 25".
2. **Given** 4 javob, **Then** natija yashirin, API agregat qaytarmaydi.
3. **Given** tyutor, **Then** `/kpi/surveys` 403 va havola tokeni hech qayerda yo'q.
4. **Given** 42/140 javob (30%), **Then** ball hisoblanadi (golden `501-18`: 3.25).
5. **Given** loopback `APP_ORIGIN`, **Then** ogohlantirish ko'rinadi.
- **E2E:** `surveys-admin.spec.ts`.

---

# P14. Talaba anonim so'rovnomasi — `/s/[token]`

### 1) URL, maqsad, rollar
- **URL:** `/s/[token]` (login'siz; talaba OAuth faqat flag `surveys.student_oauth`, Q-11). **Savol (talaba):** "Tyutorimni 2 daqiqada, xavfsiz va anonim baholay olamanmi?"
- Mobil birinchi (390), hech qanday sidebar/qobiq yo'q.

### 2) Ma'lumot manbalari
`GET /api/v1/public/surveys/:token` (savollar, guruh nomi, savollar soni — tyutor ismi **ko'rsatilmaydi** **[P]**, UX §4.12 bilan mos), `POST …/answers`. `survey_ballots` ("kim", HMAC, faqat sana) ⟂ `survey_responses` ("nima", ballot_id yo'q, created_at yo'q, `bucket_date` hafta/davr). Audit'ga yozilmaydi. Rate-limit IP bo'yicha. HEMIS yo'q.

**Bir ovoz qoidasi:**
- OAuth rejimi: `voter_key_hash = HMAC(SURVEY_HMAC_KEY, survey_id + ":" + student_hemis_id)` (G-12) — UNIQUE.
- Havola rejimi (standart): `max_uses` + qurilma cookie (`te_svote_<surveyId>`, httpOnly, 30 kun) — **zaif**: bir talaba bir necha qurilmadan ovoz berishi mumkin. **[P] Q ga:** guruh uchun bir martalik kodlar (chop etiladigan varaqcha, kod ↔ shaxs bog'lanmaydi, `code_hash` bir marta) — anonimlik va bir ovozni birga ta'minlaydi.

### 3) Layout (390 asosiy; 1280/1440 — markazda 480 px karta)
Kirish ekrani: logo · "Tyutoringiz faoliyatini baholang" · 🔒 "So'rovnoma anonim: javob kim tomonidan berilgani saqlanmaydi" · "Guruh: TR-21 · 8 savol · ~2 daqiqa" · [Boshlash]. Savol ekrani: progress "3/8", savol, Likert 1–5 — **katta (≥ 56 px) gorizontal tugmalar** ikki chekka yorliq bilan ("Umuman yo'q" … "To'liq") — *nima uchun:* bir qo'l bilan teginish va tezlik; [‹ Oldingi] [Keyingi ›]; oxirida ko'rib chiqish ekrani → [Yuborish]. Rahmat ekrani.
- Klaviatura: `1–5` javob, `←/→` navigatsiya, `Enter` keyingi.
- Hech qanday analytics/uchinchi tomon skripti, tashqi shrift yo'q; JS ≤ 40 KB; javoblar yuborilguncha faqat xotirada (localStorage emas).

### 4) Interaksiyalar
Yuborishdan keyin orqaga qaytish — "allaqachon qatnashgansiz". Eksport/bulk yo'q.

### 5) Holatlar
Muddati o'tgan / limit tugagan: "Bu havola endi faol emas." · allaqachon ovoz bergan: "Siz bu so'rovnomada qatnashgansiz. Rahmat!" · yopiq: "So'rovnoma yopilgan." · noto'g'ri token: xuddi "faol emas" (mavjudlik oshkor qilinmaydi) · rate-limit: "Juda ko'p urinish. Bir necha daqiqadan keyin qayta urinib ko'ring." · offline: "Internet yo'q — javoblaringiz shu sahifada saqlangan, aloqa tiklanganda [Yuborish]." · OAuth kerak: [HEMIS talaba akkaunti bilan tasdiqlash] + "Faqat bir marta ovoz berishingizni tekshirish uchun. Kim ekaningiz javob bilan bog'lanmaydi."

### 6) Mikro-matnlar
Yuqoridagilar + "Yuborish" · "Javobingiz qabul qilindi. Rahmat!" · javobsiz savol: "Bu savolga javob bering yoki [O'tkazib yuborish]" (Likert majburiy emas **[P]** — majburlash sifatni pasaytiradi).

### 7) Qabul mezonlari
1. **Given** yaroqli token, **When** javob yuborilsa, **Then** `survey_responses` da `created_at`/ballot havolasi yo'q, `bucket_date` hafta boshi; audit_log'da yozuv yo'q.
2. **Given** `used_count = max_uses`, **Then** "Bu havola endi faol emas", javob qabul qilinmaydi (409/410).
3. **Given** OAuth rejimi va bir talaba ikki marta, **Then** ikkinchisi "qatnashgansiz", ikkinchi ballot yo'q.
4. **Given** sahifa, **Then** tarmoqda faqat `127.0.0.1:3200` ga so'rovlar (uchinchi tomon yo'q) — Playwright network assert.
5. **Given** 390 px, **Then** barcha javob tugmalari ≥ 44 px, axe 0 serious, LCP < 1.5 s.
6. **Given** noto'g'ri token, **Then** javob vaqti va matni muddati o'tgan token bilan bir xil (enumeratsiya yo'q).
- **E2E:** `survey-public.spec.ts`, `survey-anonymity.spec.ts` (DB assert: response ↔ ballot bog'lab bo'lmaydi).

### 8) Olindi / yaxshilandi
HEMIS `poll-list` anonimlik kafolatlamaydi (NORMATIVE §2.1 VII). **Yaxshilandi:** ballot ⟂ response, vaqtsiz bucket, k-anonimlik (≥ 5), tyutor havolani boshqarmaydi, uchinchi tomon kodi yo'q.

---

## A. E2E to'plami (Playwright, `tests/e2e/kpi/**`, egasi E1/Q)

| Fayl | Stsenariy | Asosiy assert |
|---|---|---|
| `kpi-golden-path.spec.ts` | admin davr ochadi → tyutor dalil topshiradi → komissiya qaytaradi → tyutor tuzatadi → tasdiq → chair davrni yopadi → reyting | har bosqich holati, SLA vaqti, yakuniy A va o'rin |
| `kpi-builder.spec.ts` | B-model: blok, 3 mezon, dinamik maydonlar, simulyatsiya, nashr | validatsiya xatolari, deterministik simulyatsiya, tyutor formasida maydonlar |
| `kpi-period-*.spec.ts` | kesishma, yuklama tekshiruvi, yopish checklisti, qayta ochish | 400/409, tugma holatlari |
| `kpi-review-*.spec.ts` | SLA (soxta soat), parallel olish, flaglar, dekan | 409, `due_at`, scope 404 |
| `kpi-results/rating.spec.ts` | tartib, teng o'rin, not_evaluated, invariant banneri | qator tartibi, "=3" |
| `kpi-incentives.spec.ts` | cap, vakolat ajratish, guruh teng o'rin | 400/403 |
| `survey-*.spec.ts` | public oqim, anonimlik, limit | DB va network assertlari |
| `kpi-a11y.spec.ts` | har sahifa 1440/390, yorug'/qorong'i | axe 0 serious, fokus tartibi |
| `kpi-scope.spec.ts` | har `/:id` boshqa tyutor/fakultet | 404 (SR-AZ-01..05) |

Ma'lumot: demo seed (`db:seed:demo`, manfiy `hemis_id`) + KPI fikstura seedi (golden kirishlari asosida) — HEMIS mock (:3299), **HEMIS'ga real so'rov yo'q**. Baza: http://127.0.0.1:3200, PGlite.

## B. Q uchun qarorlar ro'yxati (standart qiymatlar bilan)

| # | Savol | Standart (javobgacha) |
|---|---|---|
| B-1 | O'rin: teng ball → bir xil o'rin (§0.8) | ha |
| B-2 | Deterministik ommaviy simulyatsiya (§P2) UX "10 tasodifiy" o'rniga | ha |
| B-3 | 18:00 dan keyin topshirilgan dalil SLA'si keyingi ish kunidan | ha |
| B-4 | Navbatda 5 s "bekor qilish" oynasi | ha (rad etishdan tashqari) |
| B-5 | Rag'batda taklif qiluvchi ≠ tasdiqlovchi | ha |
| B-6 | So'rovnoma havola rejimida bir martalik kodlar | yo'q (max_uses + qurilma cookie), Sprint 3 da qayta ko'rish |
| B-7 | Sidebar "Dalillarim" → "Mening KPI" | ha |
| B-8 | Ball formati vergul (uz-UZ) | ha, UX §3.1 tuzatiladi |
| B-9 | Davr ochishda guruhlar > 12 tekshiruvi | ha (warning, tasdiq bilan) |
| B-10 | Tayyor bo'lmagan `/kpi/*` bandlari sidebar'da yashirin | ha |
