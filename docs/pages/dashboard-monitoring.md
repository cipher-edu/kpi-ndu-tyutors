# Sahifa spetsifikatsiyasi — Bosh sahifa, Universitet dashboardi, Tyutor monitoringi

> Muallif: PD/PM (UX lead) · Sana: 2026-12-11 · Holat: **v1.0 — qabul uchun taklif** (Q tasdiqlaydi, ziddiyat bo'lsa DECISIONS.md ustun).
> Doira: `/` (rolga qarab bosh sahifa), `/dashboard/[tab]` (5 tab), `/monitoring/[tab]` (9 tab + AI xulosa kartasi).
> Tayanch hujjatlar: BRIEF.md (Namuna 1/2), ARCHITECTURE.md §5 (RBAC), §6 (jadvallar), §9 (API), §10.2 (sinxron), §11.1 (anomaliya/risk),
> UX.md §1–§4.5, DESIGN.md §3–§7, NORMATIVE-SPEC.md §3–§6, DECISIONS D-33/D-35/D-44/D-46/D-47/D-51/D-54, QUESTIONS Q-07/Q-14/Q-17.
> Muhit: **faqat local** `http://127.0.0.1:3200` (prod domen — Q-01, hozircha chetda). Barcha havolalar nisbiy yo'l bilan yoziladi, domen kodda yo'q.
>
> Bu hujjat UX.md §4.2/§4.5 ni **almashtirmaydi**, balki uni o'lchanadigan talablar, formula, invariant va qabul mezonlari darajasigacha
> aniqlashtiradi. UX.md bilan farq bo'lgan joylar §9 da "UX.md'ga tuzatish taklifi" sifatida ko'rsatilgan.

---

## Mundarija
0. Sifat chizig'i — "Google darajasi" nima degani (o'lchanadigan)
1. Umumiy shartnomalar (barcha sahifalar uchun): filtr/URL, scope, yangilik, ma'lumot invariantlari, format, holatlar, eksport, layout, ishlash
2. Bosh sahifa `/` (rolga qarab)
3. Universitet dashboardi `/dashboard/[tab]` — umumiy ramka
   3.1 Umumiy · 3.2 Tyutor KPI · 3.3 Ijtimoiy faollik · 3.4 Reyting · 3.5 Risk
4. Tyutor monitoringi `/monitoring/[tab]` — umumiy ramka
   4.0 AI xulosa kartasi · 4.1–4.9 to'qqiz tab
5. Namunalardan nima olindi va nima yaxshilandi (yig'ma)
6. Hozirgi holat → kerak (kod bilan farq)
7. E2E test stsenariylari (Playwright) va test ma'lumoti
8. Yangi savollar (standart qiymat bilan)
9. UX.md / ARCHITECTURE.md'ga tuzatish takliflari

---

## 0. Sifat chizig'i — o'lchanadigan talablar

Foydalanuvchi bahosi: "jamoa ishi Google darajasida emas". Quyidagilar **kompromissiz** — har biri test yoki o'lchov bilan tekshiriladi.

| # | Talab | O'lchov / tekshiruv |
|---|---|---|
| Q-1 | **Har raqam o'zini tushuntiradi.** Har foiz yonida surat/maxraj (`84% · 111/132`), har karta va grafikda manba + "holat vaqti" (asOf). | Komponent testi: `StatCard`/`ChartCard` da `asOf` yo'q bo'lsa render xatosi (dev'da `console.error`, testda fail). |
| Q-2 | **Ma'lumot hech qachon o'zi bilan zid kelmaydi.** Bo'linmalar yig'indisi = jami; bir xil ko'rsatkich ikki joyda bir xil son. | §1.4 invariantlari — servis unit testlari + `anomaly:check`; buzilsa UI ogohlantiradi, **jim** ko'rsatmaydi. |
| Q-3 | **Demo ma'lumot hech qachon haqiqiy deb ko'rinmaydi.** | `DATA_SOURCE=fixture` faqat `NODE_ENV=development` + `ALLOW_FIXTURE_DATA=1` bilan; aks holda server start xatosi. Fixture holatida har sahifa sarlavhasida "Demo ma'lumot" nishoni (e2e tekshiradi). |
| Q-4 | **0 va "ma'lumot yo'q" farqlanadi.** Hisoblanmagan metrika `—` + sabab tooltipi; hech qachon `0`. | Unit: DTO'da `null` → UI `—`; e2e: risk job ishlamagan bazada "Yuqori xavfli: —  (hisoblanmagan)". |
| Q-5 | **Tartib deterministik.** Har jadvalda yakuniy tie-breaker (`id`); reyting `total DESC, score_a DESC, raw_a DESC, full_name ASC, id ASC`; tenglarda o'rin "1=". | Unit: aralashtirilgan kirishda bir xil chiqish (property test 100 marta). |
| Q-6 | **Har holat URL'da.** Tab, filtr, saralash, sahifa, ochiq drawer — havolani ulashsa, boshqa foydalanuvchi (scope ruxsat bersa) aynan shuni ko'radi. | e2e: URL'ni yangi kontekstda ochish → bir xil DOM snapshot (raqamlar). |
| Q-7 | **Scope hech qachon sizmaydi.** Fakultet foydalanuvchisi boshqa fakultet agregatini, universitet jamini, AI matnini ham ko'rmaydi. | Integratsiya test: dekan tokeni bilan har endpoint → boshqa fakultet ID → 404; javobda universitet jami yo'q. |
| Q-8 | **Tezlik byudjeti (local, PGlite, 15 000 talaba / 300 tyutor seed).** Server render p95 ≤ 600 ms (dashboard), ≤ 400 ms (monitoring tab); LCP ≤ 2.5 s; tab almashtirish (soft nav) ≤ 300 ms skeletgacha; JS (client) har sahifa ≤ 90 KB gz. | `npm run build` hisobot + Playwright `performance.timing` + server log `ms` maydoni. |
| Q-9 | **A11y WCAG 2.2 AA**: har grafikda jadval ko'rinishi, klaviatura bilan barcha drill-down, `aria-sort`, `role=meter`. | axe-core (Playwright) — 0 serious/critical; qo'lda: faqat klaviatura bilan AC-larni o'tish. |
| Q-10 | **HEMIS'ga sahifadan so'rov yo'q** (BRIEF qoida 2). | Integratsiya test: sahifa render paytida `hemisFetch` spy — 0 chaqiruv; `hemis_request_log` da `caller=web` yozuv yo'q. |
| Q-11 | **O'zbekcha, aniq, ayblamaydigan mikro-matn**; texnik kod (`sum_mismatch`) faqat ikkinchi qatorda kichik shriftda. | Matnlar `ui/strings.ts` kalitlarida; PR'da matn jadvali (§ har sahifa 6-bo'lim) bilan solishtiriladi. |

---

## 1. Umumiy shartnomalar

### 1.1 Global filtr modeli va URL query kalitlari (yagona lug'at)

UI query kalitlari qisqa va barqaror; API'ga `filter[...]` ko'rinishida uzatiladi (ARCH §9.1). Bitta mapping funksiyasi: `src/components/dashboard/query.ts` (F2) — sahifalar o'zi parse qilmaydi.

| UI kalit | API | Tur / qiymat | Qaysi sahifalarda | Standart | Izoh |
|---|---|---|---|---|---|
| `year` | `filter[educationYear]` | `2026` (o'quv yili boshlanish yili) | dashboard (hamma tab), monitoring | joriy o'quv yili (1-sentabrdan) | Monitoring'da faqat `date` bilan mos kelsa |
| `faculty` | `filter[facultyId]` | uuid, vergul bilan ko'p | hamma | yo'q (scope bo'yicha hammasi) | Dekan/bitta fakultet scope — **qulflangan chip**, query'da bo'lsa ham e'tiborsiz (server scope'ni qo'llaydi) |
| `course` | `filter[level]` | `1..6` vergul bilan | dashboard, risk, rating, social | yo'q | 5–6 kurs — faqat tibbiyot/magistr bo'lsa ko'rsatiladi (klassifikatordan) |
| `group` | `filter[groupId]` | uuid | risk, rating, social | yo'q | Combobox, async qidiruv; fakultet tanlangan bo'lsa shu bilan cheklanadi |
| `tutor` | `filter[tutorId]` | uuid | risk, rating, social, monitoring | yo'q | Combobox (scope ichidagi tyutorlar) |
| `form` | `filter[educationForm]` | klassifikator kodi | dashboard, risk, rating | yo'q | Kunduzgi/sirtqi/kechki |
| `pay` | `filter[paymentForm]` | `grant\|contract` | dashboard, risk | yo'q | |
| `periodId` | `periodId` | uuid | Tyutor KPI | joriy `open`/`review` davr, bo'lmasa oxirgi `closed` | Topbar davr tanlagichi bilan sinxron (UX §1.1) |
| `date` | `date` | `YYYY-MM-DD` | monitoring | oxirgi snapshot sanasi | Faqat mavjud snapshot sanalari tanlanadi (DatePicker'da boshqalari o'chiq) |
| `q` | `q` | matn ≤ 100 | jadvallar | — | 300 ms debounce; F.I.O, HEMIS ID, guruh |
| `sort` | `sort` | `-score,fullName` | jadvallar | sahifaga xos | Whitelist; noma'lum → standart + sariq chip yo'q (jim tuzatish emas: `console.warn` + standart) |
| `page`,`size` | `page`,`size` | `size ∈ {50,100,200}` | jadvallar | 1, 50 | D-46 |
| `chips` | `filter[signal]` | `high,medium,stable,att75,gpa24,debt,contract` | risk | `high,medium` | Risk tab chiplari (ko'p tanlov: daraja chiplari o'zaro OR, signal chiplari o'zaro AND, ikki guruh o'rtasida AND) |
| `tutorPanel` | — | uuid | tutor-kpi | — | Drawer holati (UX §1.4 `?tutor=`) — nom to'qnashmasligi uchun `tutor` filtrdan farqli |
| `student` | — | uuid | risk, rating, social | — | Talaba drawer holati |

**Qoidalar.**
- Tab almashganda **umumiy** filtrlar (`year, faculty, course, form, pay`) saqlanadi; tabga xos (`chips, sort, page, q, tutorPanel, student`) tushib qoladi.
- Filtr o'zgarganda `page` → 1. Filtr qiymati noto'g'ri (masalan uuid emas) → 400 emas, filtr e'tiborsiz + sariq chip "Noto'g'ri filtr olib tashlandi".
- Scope'dan tashqari `faculty`/`tutor`/`group` ID → **ro'yxatdan chiqarib tashlanadi** va chip "Bu fakultet sizning ko'rish doirangizda emas" (mavjudligini oshkor qilmaslik uchun nom ko'rsatilmaydi). Drawer ID (`student`, `tutorPanel`) scope'dan tashqari → drawer ichida 404 holati.
- `[Tozalash]` faqat foydalanuvchi qo'shgan filtrlarni olib tashlaydi; qulflangan scope chipi qoladi.
- Mobil: filtrlar "Filtrlar (N)" tugmasi → pastdan sheet; qo'llash tugmasi bilan (har o'zgarishda emas — tarmoqni tejash).

### 1.2 Scope va RBAC (ARCH §5.2 dan, sahifa darajasida)

| Rol | `/dashboard/*` | `/monitoring/*` | Agregat darajasi | Sezgir maydonlar | Eksport |
|---|---|---|---|---|---|
| superadmin, admin | global | global | universitet + fakultet | `students.read_sensitive` (audit) | ha |
| leadership | global (R) | global (R) | universitet + fakultet | **yo'q** (kontakt maskalangan) | ha |
| commission_chair | global (R) | global (R) | universitet + fakultet | yo'q | ha |
| commission | scope (S) | scope | faqat o'z fakultet(lar)i | yo'q | scope |
| prevention_inspector | scope | scope | o'z fakultet(lar)i | S (audit) | scope |
| dean | scope (qulflangan) | scope | o'z fakulteti | S (audit) | scope |
| tutor | — → `/me` | — (sidebar'da yo'q; URL → 404) | faqat o'zi (`/me`) | O | O |

- **Agregat scope qoidasi:** fakultet scope'idagi foydalanuvchi uchun kartalar, grafiklar, jami qatori va AI xulosa **faqat scope ichidagi** yozuvlardan hisoblanadi. "Universitet o'rtachasi" bilan solishtirish ko'rsatilmaydi (Q-7). Hozirgi kodda monitoring `totals` fakultet scope'ida bo'sh qaytariladi — bu noto'g'ri, scope jami hisoblanishi kerak (§6, G-07).
- **Kichik son maxfiyligi:** ijtimoiy himoya ko'rsatkichlari (yetim, nogiron, ota-ona qaramog'isiz) `students.read_sensitive` ruxsati yo'q foydalanuvchiga 1–2 qiymatda `<3` ko'rinishida ko'rsatiladi (shaxsni aniqlash xavfi), drill-down ro'yxati esa umuman ochilmaydi.
- **Tyutor `/dashboard` yoki `/monitoring` ga kirsa:** `/me` ga redirect (dashboard) / 404 (monitoring — mavjudligi sir emas, lekin bir xillik uchun `/me` ga redirect + toast "Bu bo'lim rahbariyat uchun"). Standart: ikkalasi ham `/me` ga redirect.

### 1.3 Ma'lumot yangiligi (freshness) kontrakti

Sahifalar faqat lokal bazadan o'qiydi. Foydalanuvchi har doim "bu raqam qachongi" ni ko'radi.

| Manba (resurs) | Jadval/snapshot | Kutilgan yangilanish (D-31, D-49) | `warn` (sariq) | `stale` (qizil + banner) |
|---|---|---|---|---|
| students (incremental) | `students.synced_at` | har 2 soat 07–21 | > 6 soat | > 48 soat (`stale_sync`) |
| gpa | `monitoring_snapshots academic.*` | kunlik 04:30 | > 30 soat | > 72 soat |
| attendance | `attendance.*` | kunlik 22:00 | > 30 soat | > 72 soat |
| contracts | `contract.*` | kunlik 04:10 | > 30 soat | > 7 kun |
| visits (ERP) | `visits` | real vaqt | — | — |
| tutor JWT (logins, tasks, social) | `logins.*`, `tasks.*`, `social_applications` | kunlik 02:30–05:00, faqat tokeni borlar | > 30 soat | > 72 soat |
| risk | `student_risk_scores.computed_at` | sync'dan keyin | > 30 soat | > 72 soat |
| KPI natija | `kpi_results.updated_at` | 04:00 + hodisa | — | > 48 soat (davr `open`) |

- Har API javobi `meta.asOf` (eng **eski** ishlatilgan manba vaqti — eng yangisi emas; aks holda eskirgan qism yashirinadi) va `meta.sources: [{resource, asOf, status}]` qaytaradi.
- UI: sarlavha meta qatorida "Ma'lumot: 11.12.2026 09:10" (+ `warn` → sariq nuqta, `stale` → qizil nishon "52 soat oldin yangilangan"); har `ChartCard` pastida "Manba: HEMIS contract-list · 11.12 04:10".
- Hech qachon sinxron bo'lmagan manba → shu blok o'rnida bo'sh holat "Bu ko'rsatkich uchun HEMIS ma'lumoti hali yuklanmagan" (§1.6), qolgan bloklar ishlayveradi (butun sahifa bo'sh bo'lmaydi).
- Tutor JWT manbali ustunlarda **qamrov** ko'rsatiladi: "Ma'lumot 34/214 tyutorda bor (qolganlarida HEMIS tyutor tokeni yo'q)" (Q-17 standart).

### 1.4 Ma'lumot to'g'riligi invariantlari (BRIEF anomaliyalariga qarshi)

Servis darajasida tekshiriladi (`src/server/monitoring/*`, B3/B1), buzilsa javobga `meta.warnings[]` qo'shiladi va `anomalies` jadvaliga yoziladi. UI ogohlantirishni **blok ichida, raqam yonida** ko'rsatadi.

| ID | Invariant | BRIEF anomaliyasi | Buzilsa |
|---|---|---|---|
| DQ-01 | `Σ contract buckets (unpaid, (0;25), [25;50), [50;75), [75;100), 100) = contract.total`. Bucketlar **yarim ochiq, kesishmaydi**; `unpaid` = to'lov 0. | "kontrakt bo'linmalari yig'indisi > jami" | grafik ostida warning "Bo'limlar yig'indisi (2 314) kontraktdagilar sonidan (2 100) 214 ga ko'p — ma'lumot tekshirilmoqda" + `sum_mismatch` high |
| DQ-02 | `male + female = total`, `Σ yashash holati = total` (noma'lum → alohida "Ko'rsatilmagan" bo'lagi, tashlab yuborilmaydi) | — | warning + `sum_mismatch` |
| DQ-03 | Tyutor yuklamasi = `count(distinct tutor_students.student_id where valid_to is null and students.hemis_active)`. `> norm_max` → `tutor_overload` (high); `> 180` yoki guruhlar `> 15` → qo'shimcha "biriktirish xatosi ehtimoli" belgisi | "bitta tyutorga 260 talaba / 57 guruh" | katakda ⚠ + tooltip "Yuklama 260 / me'yor 150 · 57 guruh — HEMIS biriktirishini tekshiring"; o'rtacha yuklama kartasida "⚠ 6 tyutor me'yordan ortiq" |
| DQ-04 | Davomat kunlik va oylik **bir xil formula**: `attended_hours / scheduled_hours` (dars soati bo'yicha, NORMATIVE §3 2.1). Kunlik = oxirgi o'quv kuni; oylik = joriy kalendar oy boshidan oxirgi o'quv kunigacha. Maxraj < 30 soat → foiz ko'rsatilmaydi ("kam ma'lumot") | "kunlik 88.5% vs oylik 40.4%" | `|kunlik − oylik| > 25 p.p.` va ikkala maxraj ≥ 30 → `attendance_gap` (medium), katakda ⚠ "Kunlik 88.5% · oylik 40.4% — manbalar mos emas, tekshirilmoqda"; KPI 2.1 bu tyutor uchun `pending` emas, lekin panelda ogohlantirish |
| DQ-05 | Foizlar `0 ≤ p ≤ 100`, surat ≤ maxraj | — | qiymat ko'rsatilmaydi (`—`), `sync_errors` ga yoziladi |
| DQ-06 | KPI natijasi bor tyutorlar ulushi ≥ 20% (davr `open` 2 haftadan keyin) | "KPI tabida demo ma'lumot (3 tyutor)" | `demo_data` (low) → Tyutor KPI tab banneri "Natijalar 3/214 tyutorda bor — ro'yxat to'liq emas"; o'rtacha KPI kartasi "—" (n < 10 da o'rtacha hisoblanmaydi) |
| DQ-07 | Fixture/sintetik manba faqat dev'da (§0 Q-3) | "demo ma'lumot" | prod/local-prod start xatosi; dev'da har sahifada "Demo ma'lumot" |
| DQ-08 | Reyting tartibi deterministik (§0 Q-5); standart saralash qulflangan, boshqa saralash tanlansa sariq chip "Reyting tartibi emas · [Reyting tartibiga qaytarish]" | kpi-nsuni "reyting JAMI bo'yicha saralanmagan" | — (dizayn bo'yicha oldi olingan) |
| DQ-09 | Bir ko'rsatkich bir manbadan: "Uyga tashrif" kartasi, Home Visit tabi, `/visits` va KPI 1.1 — **bitta** funksiya (`visitCoverage(tutorIds, since)`), maxraj = biriktirilgan faol talabalar, surat = davrda ≥1 tashrif (onlayn hisoblanmaydi) | tyutor.hemis.uz'da sahifalar orasida raqam farqi | Unit test: 4 joyda bir xil natija |

### 1.5 Format qoidalari

| Tur | UI | CSV/Excel | Misol |
|---|---|---|---|
| Butun son | `uz-UZ`, minglik — ingichka bo'shliq | raw son | `12 480` / `12480` |
| Foiz | 0–1 xona, `%`; **surat/maxraj yonida** kichik shriftda | 2 xona, `%` siz ustun nomida | `84% · 111/132` |
| KPI ball | 2 xona, **vergul** (`uz-UZ`: `79,72`) — `formatScore` | 2 xona, **nuqta** | `79,72` / `79.72` |
| GPA | 2 xona, vergul | nuqta | `3,41` |
| Sana | `dd.mm.yyyy` | `YYYY-MM-DD` | `11.12.2026` |
| Vaqt | `dd.mm.yyyy HH:mm` Asia/Tashkent; < 24 soat — nisbiy ("2 soat oldin") + title'da to'liq | ISO `+05:00` | |
| Bo'sh | `—` + tooltip sababi | bo'sh katak | |
| Delta | `▲ 3,2 p.p.` / `▼`; yaxshi tomonga — success, yomon — danger (`higherIsBetter` dan) | son | |

> UX.md §3.1 "ball 79.72 (nuqta)" — kod va DESIGN §4 (`79,72`) bilan zid. Qaror taklifi: UI — vergul (`uz-UZ`), eksport — nuqta (mashina o'qiydi). §9 T-01.

### 1.6 Holatlar matritsasi (har sahifa/tab/blok — DoD 6)

| Holat | Qachon | Ko'rinish | Matn |
|---|---|---|---|
| Yuklanmoqda | server render kutilmoqda (> 300 ms) | Sahifa **haqiqiy layoutiga mos** skelet (kartalar soni, grafik balandligi bir xil — CLS ≤ 0.05) | sr-only "Yuklanmoqda" |
| Birinchi marta bo'sh | hech qachon sinxron bo'lmagan | Blok/sahifa EmptyState, ikon `refresh` | "HEMIS ma'lumoti hali yuklanmagan" · "Birinchi sinxronlashdan keyin ko'rsatkichlar shu yerda paydo bo'ladi." · admin: [Sinxronlash sozlamalari] · boshqalar: "Administrator sinxronlashni ishga tushirishi kerak." |
| Hisoblanmagan | manba bor, hosila job ishlamagan (risk, snapshot) | blok ichida neutral | "Ko'rsatkich hali hisoblanmagan" · "Keyingi hisob: bugun 04:40 dan keyin." |
| Filtr natijasiz | filtr bilan 0 | jadval/grafik o'rnida | "Tanlangan filtrlar bo'yicha ma'lumot topilmadi" · [Filtrlarni tozalash] |
| Xato | 5xx / tarmoq | blok ichida danger Alert; boshqa bloklar ishlaydi | "Ma'lumotni yuklab bo'lmadi." · [Qayta urinish] · "So'rov ID: a1b2c3d4" (nusxalash tugmasi) |
| Ruxsat yo'q | 403 | to'liq sahifa | "Bu bo'limga kirish huquqingiz yo'q" · "Kerak bo'lsa Yoshlar bilan ishlash bo'limiga murojaat qiling." |
| Topilmadi (scope) | 404 | to'liq sahifa / drawer ichida | "Topilmadi yoki sizda ko'rish huquqi yo'q." |
| Davr yopiq | Tyutor KPI: davr `closed` | info banner, qiymatlar "Yakuniy" | "Davr yopilgan · Natijalar yakuniy (11.12.2026, bayonnoma № …)." |
| Davr yo'q | KPI davri hali ochilmagan | EmptyState | "Hali KPI davri ochilmagan" · admin: [Davr yaratish] |
| Eskirgan | §1.3 `stale` | sarlavhada danger nishon + topbar banner | "Ma'lumot 52 soat oldin yangilangan. Raqamlar joriy holatni aks ettirmasligi mumkin." |
| Qisman | tutor JWT qamrovi < 100% | ustun sarlavhasida ⓘ | "Ma'lumot 34/214 tyutorda bor" |
| Funksiya o'chiq | flag | blok ko'rinmaydi / info | "Bu funksiya hozircha o'chirilgan." |
| Demo | fixture | sarlavhada nishon + har grafikda | "Demo ma'lumot — haqiqiy emas" |
| Texnik xizmat | 503 | `/maintenance` | (UX §3.2) |

### 1.7 Eksport standarti (D-54: v1 = CSV + bosma HTML; XLSX/PDF server — Sprint 3)

- **CSV** — har jadval va har grafik (`⋯ → CSV`), joriy filtr + saralash, **barcha sahifalar** (faqat joriy sahifa emas), ≤ 20 000 qator sinxron; ko'proq → 202 job. UTF-8 BOM, CRLF, formula-injection himoyasi (`src/components/ui/csv.ts` — mavjud, to'g'ri).
- Birinchi qatordan oldin **meta qator yo'q** (mashina o'qishi buzilmasin); meta — fayl nomida: `dashboard-risk_2026-12-11_fak-tarix.csv`.
- "Excel" tugmasi v1'da CSV beradi va matni "Excel (CSV)" — foydalanuvchini aldamaslik uchun.
- **PDF** v1 = bosma ko'rinish (`@media print`): sarlavha, filtrlar ro'yxati, asOf, sahifa raqami, "Tyutor ERP · NDPI · chop etildi 11.12.2026 14:20 · F.I.O". Grafiklar jadval ko'rinishi bilan birga.
- Sezgir ustunlar (telefon, ota-ona tel., manzil, ijtimoiy toifa ro'yxati) — faqat `read_sensitive` + alohida checkbox "Kontakt ma'lumotlarini qo'shish (jurnalga yoziladi)" + audit `export.sensitive`.
- Rate-limit 20/soat (ARCH §12); oshsa toast "Eksport limiti: 1 soatda 20 ta. 14:35 dan keyin urinib ko'ring."
- Har eksport audit: `export.csv {page, filters, rows}`.

### 1.8 Layout tizimi (DESIGN §1.7, §8)

| Breakpoint | Kontent kengligi | Grid | Karta qatori | Grafik qatori | Jadval |
|---|---|---|---|---|---|
| Desktop 1440 | 1440 − 256 (sidebar) − 2×24 = **1136 px** | 12 ustun, gap 16 | 6 karta → 3×2 (har biri 368 px); ≥ 1536 da 6×1 | 2 ustun (560 px) yoki 4 donut → 4×1 (272 px) | to'liq, 40 px qator |
| Laptop 1280 | **976 px** | 12 ustun | 3×2 (315 px) | 2 ustun (480 px); donutlar 2×2 | ustunlarning `hideable` qismi yashiriladi (§ har tab) |
| Mobil 390 | **358 px** (p-4) | 1 ustun | 2×N kichik karta (171 px; qiymat `text-2xl`) | 1 ustun, donut → gorizontal 100% stacked bar + legend | karta ro'yxati (asosiy) yoki gorizontal skroll + sticky F.I.O |

- Sahifa tartibi (DESIGN §8): `PageHeader (sarlavha, meta, tablar)` → `FilterBar` → (AI kartasi / signallar) → `StatGrid` → grafiklar → jadval.
- Karta qiymati **hech qachon** kesilmaydi (`truncate` taqiq) — joy yetmasa shrift `text-2xl` ga tushadi (container query).
- Sticky: topbar 56 + tablar qatori (scroll'da yopishadi, 44 px) — 9 tab monitoringda ayniqsa.

### 1.9 Ishlash va kuzatuv

- Har dashboard tab = **bitta** server so'rovi (RSC loader) → bitta servis funksiyasi; servis ichida parallel SQL (`Promise.all`), N+1 yo'q.
- Kesh: agregatlar `unstable_cache` **ishlatilmaydi** (scope + filtr kombinatsiyasi ko'p, eskirish xavfi); o'rniga `monitoring_snapshots` (oldindan hisoblangan) + indekslar. Live agregat faqat `students` (≤ 50k qator) ustida.
- Log: `{module:"dashboard", tab, ms, rows, scope:"global|faculty", requestId}` — PII yo'q. p95 > byudjet → `warn`.
- Telemetriya (lokal, `audit_log` emas — `ui_events` keyinroq): tab ochilishi, drill-down bosilishi, eksport — Sprint 3 (ixtiyoriy, flag).

---

## 2. Bosh sahifa `/` (rolga qarab)

### 2.1 URL, maqsad, rollar
- **URL:** `/` — kontent yo'q, faqat yo'naltiruvchi (server `redirect`, 307). Fayl: `src/app/(app)/page.tsx` (F2 egaligi).
- **Savol:** "Kirgandan keyin men birinchi qayerda ishlashim kerak?" — har rol o'zining eng ko'p ishlatadigan ekraniga 1 bosishsiz tushadi.

| Holat (union rollar) | Yo'nalish | Sabab |
|---|---|---|
| Sessiya yo'q | `/login?next=/` | |
| `users.status = pending` | `/pending` | D-08 |
| `blocked` | `/login?error=blocked` | |
| Faqat `tutor` | `/me` | UX §1.1 |
| `commission` / `prevention_inspector` (+ boshqa) **va** navbatda menga tegishli `submitted+in_review` > 0 | `/kpi/review` | Baholovchining asosiy ishi — SLA 3 ish kuni; dashboard ikkinchi darajali (yangi taklif, P-01) |
| Boshqa `dashboard.read` egalari | `/dashboard/overview` (+ oxirgi ishlatilgan filtrlar `te_dash_filters` cookie'dan, faqat scope ichida) | |
| Hech bir rol yo'q (active, lekin grants bo'sh) | `/no-access` (403 sahifasi: "Sizga hali rol berilmagan. Administrator rol bergach tizimdan foydalana olasiz.") | Hozir `/dashboard → /me` ga tushib "guruh biriktirilmagan" deb **noto'g'ri** xabar beradi (G-14) |
| `?next=` ichki xavfsiz yo'l | `next` | open redirect himoyasi: faqat `/` bilan boshlanuvchi, `//` emas |

- Tyutor + baholovchi (masalan tyutor ham komissiya a'zosi): `/me`'da yuqorida "Sizda baholash navbati: 4 ta dalil · [Navbatga o'tish]" kartasi (rol almashtirgich yo'q — union).

### 2.2 Ma'lumot manbalari
`requirePageUser` → `session.grants` (DB `user_roles`), baholovchi uchun `count(kpi_submissions where status in (submitted,in_review) and evaluator scope)` — bitta indekslangan so'rov (≤ 20 ms). HEMIS yo'q.

### 2.3 Layout
Yo'q (redirect). Redirect oldidan render bo'lmaydi → miltillash yo'q.

### 2.4 Interaksiya
Logo bosilganda `/` → yuqoridagi qoida (har doim "o'z bosh sahifam").

### 2.5 Holatlar
Xato (DB yo'q) → global `error.tsx`: "Tizim vaqtincha ishlamayapti. Bir necha daqiqadan so'ng qayta urinib ko'ring. [Qayta urinish]".

### 2.6 Mikro-matnlar
`/no-access`: sarlavha "Rol berilmagan", matn yuqorida, tugma "Chiqish". Navbat kartasi: "Baholash navbati: {n} ta dalil kutmoqda · eng yaqin muddat {sana}".

### 2.7 Qabul mezonlari
- AC-HOME-01 Given faqat `tutor` roli, When `/` ochiladi, Then 307 → `/me`, sahifa sarlavhasi "Assalomu alaykum, …".
- AC-HOME-02 Given `leadership`, When `/`, Then → `/dashboard/overview`; agar oldingi sessiyada `faculty=X` tanlangan bo'lsa query'da `faculty=X`.
- AC-HOME-03 Given `commission` va 3 ta menga tegishli `submitted` dalil, When `/`, Then → `/kpi/review`; navbat 0 bo'lsa → `/dashboard/overview`.
- AC-HOME-04 Given active foydalanuvchi, grants bo'sh, When `/`, Then → `/no-access` (403), "/me" ga **tushmaydi**.
- AC-HOME-05 Given `?next=//evil.com`, When login'dan keyin, Then → rol bo'yicha standart sahifa (open redirect yo'q).
- AC-HOME-06 Given `dean` + `tutor`, When `/`, Then → `/dashboard/overview` (fakultet qulflangan); sidebar'da "Mening kabinetim" ham bor.

### 2.8 Namunadan farq
tyutor.hemis.uz har rolga bir xil "Universitet dashboard" ochadi; bizda rolga qarab eng foydali ekran, baholovchi SLA'ni o'tkazib yubormaydi.

---

## 3. Universitet dashboardi `/dashboard/[tab]` — umumiy ramka

### 3.0.1 URL, maqsad, rollar
- **URL:** `/dashboard/{overview|tutor-kpi|social|rating|risk}`; `/dashboard` → `/dashboard/overview`; noma'lum tab → `/dashboard/overview` (filtrlar saqlanadi).
- **Tab tartibi (taklif, UX'dan farqli):** Umumiy · **Tyutor KPI** · Ijtimoiy faollik · Reyting · Risk. Sabab: ERP'ning asosiy vazifasi — tyutor faoliyati; rahbariyat (J-L3) KPI'ni 2-bosishda ko'rishi kerak. tyutor.hemis.uz tartibi (Risk AI 2-o'rinda) talaba-markaziy. Q tasdiqlamasa UX tartibi qoladi — bu faqat `TAB_ORDER` massivi.
- **Rollar:** §1.2. Ruxsat `dashboard.read`; Tyutor KPI tab qo'shimcha `kpi.read`; Reyting drawer kontaktlari `students.read_sensitive`.

### 3.0.2 Umumiy ramka layouti
```
Dashboard                                               Ma'lumot: 11.12.2026 09:10 ● · [⇩ Eksport ▾] [🖶]
Universitet bo'yicha talabalar va tyutorlar holati
[Umumiy] [Tyutor KPI] [Ijtimoiy faollik] [Reyting] [Risk]                      ← sticky, 44 px
O'quv yili [2026–2027▾]  Fakultet [Hammasi▾|🔒Tarix]  Kurs [▾]  Ta'lim shakli [▾]  To'lov [▾]   [Tozalash]
┌ Signallar (faqat ochiq high/medium anomaliyalar, max 3, yopiladigan) ───────────────────────────────┐
│ ⚠ 6 tyutorda yuklama me'yordan yuqori (eng katta 260/150)  [Ko'rish]   ⚠ Kontrakt bo'linmalari mos emas [?] │
└────────────────────────────────────────────────────────────────────────────────────────────────────┘
(tab mazmuni)
```
- "Signallar" qatori — `GET /api/v1/anomalies?status=open&severity=high,medium&scope=…` (mavjud bo'lmasa yashirin). Har signal → tegishli ro'yxat. Bu tyutor.hemis.uz'dagi "jim xato" o'rniga **ochiq tan olish**.

---

### 3.1 Tab "Umumiy" `/dashboard/overview`

#### 1) URL, maqsad, rollar
- **Savol:** "Universitet (yoki fakultetim) talabalari bugun qanday holatda va qayerda muammo bor?" — 10 soniyada 3 ta eng muhim muammo ko'rinishi.
- Rollar/scope: §1.2. Dekan — fakultet qulflangan.

#### 2) Ma'lumot manbalari
| Blok | Jadval / servis | API | HEMIS manbasi (faqat sinxron) | Yangilanish |
|---|---|---|---|---|
| Talabalar, jins, yashash, ijtimoiy toifa, to'lov shakli, kurs, fakultet, hudud | `students` (+`classifiers` nomlar) | `GET /api/v1/dashboard/overview` (B3 `getDashboardOverview` — mavjud, kengaytiriladi) | `/v1/data/student-list` | 2 soat incremental |
| GPA, akademik qarz | `students.gpa`, `monitoring_snapshots academic.*` (`scope_type=university/faculty`) | ↑ | `student-gpa-list`, `student-debtor-count` | kunlik |
| Davomat | snapshots `attendance.*` | ↑ | `attendance-stat` | kunlik 22:00 |
| Kontrakt | snapshots `contract.*` | ↑ | `contract-list` | kunlik 04:10 |
| Uyga tashrif | `visits` + `tutor_students` (DQ-09) | ↑ | ERP (asosiy), `visit-list` (tutor JWT) | real vaqt |
| Tyutor yuklamasi | `tutors`, `tutor_students` | ↑ | employee-list + biriktirish | kunlik 03:00 |
| Grant↔kontrakt dinamikasi | `monitoring_snapshots students.grant/contract` (oylik nuqtalar) | ↑ | student-list (tarix — bizning snapshot) | kunlik; tarix 90 kun kunlik → oylik |
| Ijtimoiy faollik qamrovi, 11 yo'nalish | `social_applications`, snapshot `social.activity_*` | ↑ | `/v1/tutor/social-activity/*` (tutor JWT) | kunlik, qisman |
| Eng faol talabalar | `social_applications` (tasdiqlangan ball yig'indisi) | ↑ | ↑ | kunlik |

API javobi (kengaytirilgan shartnoma, B3 bilan kelishiladi):
`{ data: { cards:{…}, charts:{ living, social, gpaBands, gender, contract, attendance, regions, payment, faculties, courses, grantFlow, socialDirections, topActive }, }, meta:{ asOf, sources[], warnings[], scope:"global|faculty", filters } }`.
Har `chart` elementi: `{ key, label, value, numerator?, denominator?, href }` — `href` serverda yasaladi (drill-down manzili bir joyda).

#### 3) Layout (bloklar tartibi — muhimlik bo'yicha)
**A. KPI kartalar (6)** — 1440: 3×2, 1280: 3×2, 390: 2×3.

| # | Karta | Qiymat | Ikkinchi qator | Zone | Drill-down |
|---|---|---|---|---|---|
| 1 | Jami talabalar | `12 480` | ♀ 7 210 · ♂ 5 270 (jins ranglari §6.1) | — | `/tutors` emas → `/monitoring/students` |
| 2 | Uyga tashrif qamrovi | `79%` | `9 870/12 480 · 2 610 bajarilmagan ▸` | coverage | `/visits?view=by-tutor&coverage=red` |
| 3 | Past davomat | `612` | `< 75% · oylik` + delta 7 kun | — (son) | `/monitoring/attendance?sort=-attendance.low` |
| 4 | O'rtacha GPA | `3,41` | `GPA < 2.4: 318` | gpa | `/dashboard/rating?band=low` |
| 5 | Tyutor yuklamasi (o'rtacha / median) | `91 / me'yor 120–150` | `⚠ 6 me'yordan ortiq · 11 kam` | load | `/tutors?load=over` |
| 6 | Xavf guruhida | `146 yuqori · 402 o'rta` | `Kritik: 23` | — | `/dashboard/risk?chips=high` |

Karta 6 tyutor.hemis.uz "Chetlatilgan" kartasi o'rnida: chetlatilganlar **Talaba holati** grafigiga ko'chadi (harakatga undamaydigan ko'rsatkich kartada joy egallamaydi). Yuklama kartasida o'rtacha **va** median: 260 lik xato o'rtachani buzadi, median buzmaydi.

**B. Tarkib (4 grafik)** — 1440: 4×1, 1280: 2×2, 390: 1 ustun.
| Grafik | Turi | Nega shu tur | Segmentlar |
|---|---|---|---|
| Yashash joyi | Donut (≤ 6 bo'lak + "Boshqa", "Ko'rsatilmagan") | Butunning qismi, 4–6 kategoriya — donut o'qiladi; markazda jami | Uyda, TTJ, Ijara (shartnomali), Ijara (shartnomasiz), Qarindosh, Boshqa |
| Ijtimoiy toifa | Gorizontal bar (donut emas) | Kategoriyalar ko'p va kichik ulushli (yetim 0.4%) — donutda ko'rinmaydi | Toifa bo'yicha, kamayish tartibida |
| GPA oraliqlari | Vertikal histogramma (zone rangida) | Ordinal oraliqlar — tartib muhim, donut tartibni yo'qotadi | < 2.4 · 2.4–2.99 · 3.0–3.49 · 3.5–4.49 · ≥ 4.5 |
| Jins | 100% stacked bar (bitta chiziq) | 2 kategoriya uchun donut — ortiqcha joy | Qizlar / O'g'il |

**C. Moliyaviy va o'qish (2)** — 2 ustun / 1 ustun.
| Grafik | Turi | Izoh |
|---|---|---|
| Kontrakt to'lov darajasi | Vertikal bar, 6 bucket (DQ-01), zone ranglari (0 → qizil … 100 → yashil) | Sarlavha ostida "Kontraktdagilar: 2 100 · o'rtacha to'lov 63%"; DQ-01 buzilsa warning |
| Davomat: yashil/sariq/qizil hudud | Gorizontal stacked bar fakultetlar bo'yicha (har qator 100%) | Bitta umumiy bar emas — fakultetlarni solishtirish rahbariyat savoli |

**D. Dinamika (2)**
| Grafik | Turi | Izoh |
|---|---|---|
| Grant ↔ kontrakt dinamikasi | Line (2 seriya, oylik, 12 nuqta) | Snapshot tarixi < 2 oy → "Dinamika uchun kamida 2 oylik tarix kerak (hozir 9 kun)" |
| Kurslar kesimida o'tishlar | Jadval: Kurs · Grantdan kontraktga · Kontraktdan grantga · Saldo (diverging rang) | Snapshot farqidan (student hemis_id bo'yicha payment_form o'zgarishi) |

**E. Geografiya va tuzilma (2–3)**
| Grafik | Turi | Izoh |
|---|---|---|
| Fakultetlar bo'yicha talabalar | Gorizontal bar, kamayish | Bosish → `?faculty=` (sahifa filtri) |
| Hududlar (viloyat) · Tumanlar top 15 | Gorizontal bar + [Barchasi] (drawer, to'liq jadval) | Xarita — Sprint 3 (I-22) |
| Ijtimoiy faollik 11 yo'nalish | Bullet bar (max / to'plangan) | Qamrov < 50% tyutorlarda → "Qisman" nishoni |

**F. Eng faol talabalar (top 10)** — ro'yxat: # · Talaba · Guruh · Indeks; → `/dashboard/social`.

Jadval ustunlari (kurslar o'tishi):
| Ustun | Format | Sort | Filtr | Kenglik |
|---|---|---|---|---|
| Kurs | `1-kurs` | — | — | 96 |
| Grantdan kontraktga | son | — | — | 1fr, end |
| Kontraktdan grantga | son | — | — | 1fr, end |
| Saldo | `+12` / `−7` diverging | — | — | 96, end |

#### 4) Interaksiyalar
- Karta → ro'yxat (yuqoridagi jadval); grafik segmenti/bar → ro'yxat filtr bilan; ro'yxat qatori → kartochka (`/students/[id]` yoki `/tutors/[id]`). **Har drill-down manzilida bir xil son** ko'rinadi (masalan "2 610 bajarilmagan" → `/visits` da jami "Tashrif etilmagan: 2 610") — e2e tekshiradi.
- Grafik `⋯`: "Jadval ko'rinishi", "CSV yuklab olish", "Manba haqida". Legend bandini bosish — seriyani yashirish (aria-pressed).
- Eksport: sahifa `[⇩ Eksport ▾]` → "Barcha grafiklar (CSV, zip emas — har grafik alohida fayl ro'yxati)" v1'da yo'q; v1: har grafik CSV + "Chop etish / PDF" (bosma ko'rinish).
- Klaviatura: tablar ←/→; `G D` dashboard; grafik belgilar `Tab` guruhi + ←/→, `Enter` — drill-down.
- Bulk amal yo'q (o'qish sahifasi).

#### 5) Holatlar
§1.6 to'liq. Xususan: (a) students hech sinxron bo'lmagan → butun tab bitta EmptyState; (b) faqat contracts sinxron bo'lmagan → faqat Kontrakt kartasi bo'sh; (c) risk job ishlamagan → karta 6 "—  Hisoblanmagan"; (d) snapshot tarixi yetarli emas → dinamika grafigida izoh; (e) dekan boshqa fakultet ID → chip "ko'rish doirangizda emas", ma'lumot o'z fakultetida qoladi.

#### 6) Mikro-matnlar
| Kalit | Matn |
|---|---|
| title | Dashboard |
| subtitle | Universitet bo'yicha talabalar va tyutorlar holati |
| subtitleFaculty | {Fakultet} bo'yicha talabalar va tyutorlar holati |
| card.visits | Uyga tashrif qamrovi |
| card.visits.sub | {visited}/{total} · {notVisited} bajarilmagan |
| card.load | Tyutor yuklamasi |
| card.load.sub | o'rtacha {avg} · median {median} · me'yor {min}–{max} |
| card.risk | Xavf guruhida |
| chart.source | Manba: {source} · {asOf} |
| warn.sum | Bo'limlar yig'indisi ({sum}) jami sondan ({total}) {diff} ga {ko'p/kam}. Ma'lumot HEMIS bilan solishtirilmoqda. |
| empty.history | Dinamika uchun kamida 2 oylik tarix kerak (hozir {n} kun). |
| notComputed | Hisoblanmagan · keyingi hisob {time} dan keyin |

#### 7) Qabul mezonlari
- AC-OV-01 Given 12 480 faol talaba (seed), When admin `/dashboard/overview` ochadi, Then "Jami talabalar 12 480", ♀+♂ = 12 480 (DQ-02).
- AC-OV-02 Given kontrakt bucketlari yig'indisi 2 314, kontraktdagilar 2 100, When tab ochiladi, Then Kontrakt grafigi ostida "214 ga ko'p" warning va `anomalies` da `sum_mismatch` open yozuvi bor.
- AC-OV-03 Given dekan (Tarix), When `?faculty=<Fizika id>` bilan ochadi, Then Tarix ma'lumoti ko'rsatiladi, chip "ko'rish doirangizda emas", javobda Fizika sonlari yo'q.
- AC-OV-04 Given "Uyga tashrif" kartasi "2 610 bajarilmagan", When karta bosiladi, Then `/visits?view=by-tutor&coverage=red` ochiladi va "Tashrif etilmagan talabalar" kartasi 2 610 ko'rsatadi (DQ-09).
- AC-OV-05 Given `student_risk_scores` bo'sh, When tab ochiladi, Then "Xavf guruhida" kartasi "—" + "Hisoblanmagan", **0 emas**.
- AC-OV-06 Given students.synced_at 52 soat oldin, Then sarlavhada danger nishon "52 soat oldin yangilangan" va topbar banner.
- AC-OV-07 Given `?course=2&form=11`, When boshqa tabga o'tiladi va qaytiladi, Then filtrlar saqlangan; `F5` dan keyin ham.
- AC-OV-08 Given fixture manba va `NODE_ENV=production`, When server start, Then start xatosi (Q-3).

#### 8) Namunadan olindi / yaxshilandi
Olindi: 6 karta qatori, donut/bar to'plami, grant↔kontrakt, tumanlar, 11 yo'nalish, eng faol talabalar, tyutor yuklamasi vs norma 150.
Yaxshilandi: (1) kontrakt bucketlari kesishmaydi + yig'indi invarianti (BRIEF anomaliyasi); (2) yuklama median + 260/57 tipidagi xato ⚠; (3) har raqam surat/maxraj va asOf bilan; (4) ijtimoiy toifa donut emas — kichik ulushlar ko'rinadi; (5) har segment drill-down va bir xil son; (6) "Chetlatilgan" kartasi harakatli "Xavf guruhida" bilan almashdi; (7) qisman manba (tutor JWT) qamrovi ochiq ko'rsatiladi.

---

### 3.2 Tab "Tyutor KPI" `/dashboard/tutor-kpi`

#### 1) URL, maqsad, rollar
- **URL:** `/dashboard/tutor-kpi?periodId=&faculty=&cat=&forced=1&tutorPanel=<id>`.
- **Savol:** "Tanlangan davrda tyutorlar KPI bo'yicha qayerda turibdi, kim chegaraviy talabni buzdi va nega?"
- Rollar: `kpi.read` (A/R/S, tyutor — yo'q). Drawer — F3 `KpiAnalysisPanel` (D-35). "Flag taklif qilish" faqat `kpi.flags.propose`.

#### 2) Ma'lumot manbalari
| Blok | Jadval | API | Yangilanish |
|---|---|---|---|
| Kartalar, jadval | `kpi_results` (+`kpi_participants.student_count, load_coef`), `kpi_models/versions/blocks/scales` | `GET /api/v1/dashboard/tutor-kpi?periodId&filter[facultyId]&filter[category]&filter[forced]&sort` (B3) | `kpi:nightly-recalc` 04:00 + hodisa |
| Shkala | `kpi_scales` (versiyadan) | ↑ `meta.scale` | — |
| Drawer | `kpi_results.result` | `GET /api/v1/kpi/results/:tutorId?periodId` | ↑ |
| Taqsimot | `kpi_results.score_a` histogramma | ↑ `meta.histogram` (10 ballik oraliqlar) | ↑ |
HEMIS'dan bevosita hech narsa; avtomatik mezonlar snapshot'lardan (`kpi_input_snapshots`).

#### 3) Layout
```
Davr [2026 1-chorak ▾] (Ochiq · Oraliq natijalar)  Model: VM 656 v3   Fakultet [▾]  Toifa [▾]  [☐ Faqat chegaraviy buzilish]
┌ O'rtacha KPI ┐┌ Eng yuqori ┐┌ Biriktirilgan talabalar ┐┌ Chegaraviy buzilish ┐┌ Baholanmagan ┐
│ 72,40 (n=198)││ 94,10 · Karimova D.││ median 128 · me'yor 120–150 · ⚠6 ││ 4 (danger) ││ 16/214 │
└──────────────┘└────────────┘└─────────────────────────┘└─────────────────────┘└──────────────┘
┌ Baholash shkalasi va taqsimot ──────────────────────────────────────────────────────────────────┐
│ [qoniqarsiz <50 | qoniqarli 50–69 | samarali 70–84 | yuqori 85–100]  ▲o'rtacha 72,40             │
│ histogramma (10 ta oraliq, har ustun ustida son)                                                │
└─────────────────────────────────────────────────────────────────────────────────────────────────┘
Reyting jadvali (qulflangan tartib: Jami ↓)                                  [⇩ Excel (CSV)] [🖶 Bayonnoma]
```
- Kartalar 5 ta: 1440 → 5×1 (≥1536) / 3+2; 1280 → 3+2; 390 → 2 ustun.
- "O'rtacha KPI" `n < 10` → "—" + "Kam natija (n=3)" (DQ-06).
- Shkala: `KpiScaleBar` (model versiyasidan bandlar), histogramma `BarChart vertical` — **nega**: taqsimotni ko'rsatadi (o'rtacha 72 bo'lsa ham 30 tyutor qoniqarsiz bo'lishi mumkin).

Jadval ustunlari:
| Ustun | Format | Sort | Filtr | Kenglik (1440) | 1280 | 390 |
|---|---|---|---|---|---|---|
| # | o'rin, tenglar "3=" , 1–3 medal | qulflangan | — | 56 | ✓ | karta |
| Tyutor | avatar + F.I.O + fakultet (2 qator) | ✓ (sariq chip) | qidiruv | 260 sticky | ✓ | karta |
| Talabalar | `132` yoki `110 ×0,95` (warning) | ✓ | — | 104 end | ✓ | yashirin |
| Blok 1..N (dinamik) | `21,40/25` + mini-bar | ✓ | — | 96 har biri end | faqat ball, bar yashirin | yashirin |
| A | `79,72` (+`+10,70` overflow kichik) | ✓ | — | 88 end | ✓ | karta (KpiRing sm) |
| B / Jami | B-model bo'lsa | ✓ | — | 88 | ✓ | yashirin |
| Toifa | `KpiCategoryBadge` (+🔒 forced) | ✓ | `cat` | 152 | ✓ | karta |
| Holat | Oraliq / Yakuniy | — | — | 96 | yashirin | yashirin |
| ⚠ | anomaliya (attendance_gap, tutor_overload) tooltip | — | — | 32 | ✓ | ✓ |

#### 4) Interaksiyalar
- Karta "Chegaraviy buzilish" → jadval `?forced=1`; "Baholanmagan" → `?cat=not_evaluated`; "Eng yuqori" → drawer.
- Shkala bandini bosish → `?cat=` filtr. Histogramma ustuni → o'sha ball oralig'i filtri (`?scoreFrom=60&scoreTo=70`).
- Qator / `Enter` → `?tutorPanel=<id>` drawer 720 px (UX §5.4); `J/K` keyingi/oldingi tyutor drawer ichida (navbat kabi tez ko'rib chiqish).
- Eksport: CSV — tyutor × blok × mezon (+ "Hisob:" izohi, uzun format: har mezon alohida qator) va qisqa format (tyutor × blok). Bayonnoma (bosma) — faqat `closed` davr, aks holda tugma o'chiq + tooltip "Bayonnoma faqat yopilgan davr uchun".
- Bulk: yo'q (flag taklifi faqat drawer'dan, individual qaror).

#### 5) Holatlar
Davr yo'q → "Hali KPI davri ochilmagan" (admin: [Davr yaratish] → `/kpi/periods`); davr `draft` → "Davr hali ochilmagan — natijalar davr ochilgandan keyin hisoblanadi"; natija yo'q → "Bu davr uchun KPI hali hisoblanmagan · keyingi hisob 04:00"; DQ-06 banner; davr `closed` → info "Yakuniy natijalar"; scope tashqari `tutorPanel` → drawer 404; model almashgan (oldingi davr 501, joriy 656) → bloklar ustunlari davr modelidan, sarlavhada "Model: 501-ilova" nishoni.

#### 6) Mikro-matnlar
"Reyting tartibi: Jami ↓ (o'zgartirib bo'lmaydi)" · chip "Reyting tartibi emas · [Reyting tartibiga qaytarish]" · "Kam natija (n={n}) — o'rtacha ko'rsatilmaydi" · banner DQ-06: "Natijalar {n}/{total} tyutorda bor — ro'yxat to'liq emas. Sabab: dalillar hali baholanmagan yoki avtomatik ko'rsatkichlar sinxronlanmagan." · forced tooltip: "Chegaraviy talab buzildi: {detail}. Ball o'zgarmaydi, toifa — qoniqarsiz." · koef tooltip: "Yuklama {n} < me'yor {min} → ×0,95".

#### 7) Qabul mezonlari
- AC-KPI-01 Given 3 tyutor teng `total=80.00`, turli `score_a`, When jadval, Then tartib `score_a DESC` bo'yicha, o'rinlar 1,2,3; to'liq teng bo'lsa "1=" ikkalasiga.
- AC-KPI-02 Given foydalanuvchi "Tyutor" ustuni bo'yicha saraladi, Then sariq chip chiqadi va [Reyting tartibiga qaytarish] `sort` ni tozalaydi.
- AC-KPI-03 Given tyutorda qamrov 8%, When qator, Then toifa "Qoniqarsiz (chegaraviy talab)" 🔒, ball (masalan 79,72) ko'rsatiladi, "Chegaraviy buzilish" kartasi soni unga mos.
- AC-KPI-04 Given 214 qatnashuvchidan 3 tasida natija, Then DQ-06 banner, "O'rtacha KPI" = "—".
- AC-KPI-05 Given davr `open`, When [Bayonnoma], Then tugma o'chiq va tooltip.
- AC-KPI-06 Given `?tutorPanel=<id>` havola, When yangi oynada ochiladi, Then drawer ochiq, fokus drawer sarlavhasida, `Esc` → URL'dan `tutorPanel` olib tashlanadi, fokus qatorga qaytadi.
- AC-KPI-07 Given dekan, When boshqa fakultet tyutori `tutorPanel`, Then drawer ichida 404 matni.

#### 8) Namunadan olindi / yaxshilandi
Olindi: kartalar, shkala chizig'i, reyting jadvali bloklar bilan, o'ng drawer "Tyutor KPI tahlili" (avatar, nishonlar, aylana, blok kartalari, "Hisob:", chegaraviy talablar).
Yaxshilandi: (1) tyutor.hemis.uz KPI tabidagi **demo ma'lumot (3 tyutor)** — bizda DQ-06 banner va n<10 da o'rtacha yo'q; (2) qulflangan deterministik tartib (kpi-nsuni xatosi); (3) histogramma — taqsimot ko'rinadi; (4) modifikatorlar zanjiri (before→after) va overflow ko'rinadi; (5) 501/656 model-agnostik; (6) Oraliq/Yakuniy holati har qatorda; (7) drawer URL'da — havolani ulashish.

---
### 3.3 Tab "Ijtimoiy faollik" `/dashboard/social`

#### 1) URL, maqsad, rollar
- **URL:** `/dashboard/social?faculty=&course=&group=&tutor=&dir=&sort=-index&page=&student=<id>`.
- **Savol:** "Talabalarning ijtimoiy faolligi qay darajada, qaysi yo'nalish zaif, kim eng faol/eng passiv?"
- Rollar: `dashboard.read` + `students.read` (ro'yxat); profil kartasi kontaktlarsiz (kontakt — faqat `/students/[id]` da `read_sensitive`).

#### 2) Ma'lumot manbalari
| Blok | Jadval | API | HEMIS | Yangilanish |
|---|---|---|---|---|
| Arizalar, yo'nalishlar | `social_applications` (status, direction_code, score) | `GET /api/v1/dashboard/social` (B3, D-44) | `/v1/tutor/social-activity/applications`, `/directions` (**tutor JWT**) | kunlik 02:30–05:00, faqat tokeni bor tyutorlar |
| Indeks | snapshot `social.activity_index` (talaba darajasida — `student_metrics` yoki hisob funksiyasi) | ↑ | ↑ | ↑ |
| Talaba profili | `students` + `social_applications` | `GET /api/v1/students/:id` | — | — |

**Indeks formulasi [T] (tyutor.hemis.uz'da yopiq — NORMATIVE §3 2.3):** `index = 100 × Σ_d min(score_d, max_d) / Σ_d max_d`, `d` — 11 yo'nalish, `score_d` — **tasdiqlangan** arizalar balli yig'indisi, `max_d` — yo'nalish maksimumi (`/directions`). Sozlanadi (`app_settings.social.index`). Tooltip "Indeks qanday hisoblanadi" formulani ochiq ko'rsatadi.

**Qamrov:** `faol talabalar (≥1 tasdiqlangan ariza o'quv yilida) / biriktirilgan faol talabalar`, faqat **tokeni bor tyutorlarning** talabalari maxrajda (aks holda qamrov sun'iy past chiqadi) — kartada "Ma'lumot 34/214 tyutor talabalarida".

#### 3) Layout
- Kartalar (4): Qamrov `%` (surat/maxraj) · O'rtacha indeks (0–100) · Arizalar (yuborilgan / tasdiqlangan) · Eng zaif yo'nalish (nomi + `%` max'dan).
- Grafik: "11 yo'nalish: to'plangan / maksimum" — **bullet bar** (gorizontal, har yo'nalish qatori; max — kulrang trek, to'plangan — `chart-1`), nega: har yo'nalishning o'z maksimumi bor, umumiy shkalali bar chalg'itadi.
- Grafik 2: "Indeks taqsimoti" — histogramma (0–10, 10–20 … 90–100), passiv talabalar ko'pligini ko'rsatadi.
- Asosiy jadval (chap 2/3) + o'ng **talaba profili kartasi** (1/3, sticky) — 1440/1280: yonma-yon (profil 360 px); 390: profil pastdan sheet.

| Ustun | Format | Sort | Filtr | Kenglik |
|---|---|---|---|---|
| # | o'rin (indeks bo'yicha, tenglar "=") | qulflangan standart `-index` | — | 56 |
| Talaba | F.I.O + HEMIS ID (2-qator, muted) | ✓ | `q` | 240 sticky |
| Guruh | nom | ✓ | `group` | 120 |
| Tyutor | F.I.O qisqa | ✓ | `tutor` | 180 (1280: yashirin) |
| Indeks | `0–100` + mini-bar | ✓ | `indexFrom/To` | 120 end |
| Yo'nalishlar | `4/11` | ✓ | `dir` | 96 end |
| Tasdiqlangan arizalar | son | ✓ | — | 96 end (1280: yashirin) |
| Oxirgi faollik | sana / nisbiy | ✓ | — | 120 |

Profil kartasi: avatar (HEMIS rasm), F.I.O, guruh, kurs, tyutor; indeks doirasi 0–100 (`KpiRing` emas — `Progress` doira variantini F1'dan so'rash, toifa ranglarisiz, `chart-1`); yo'nalishlar bo'yicha mini bullet; oxirgi 5 ariza (yo'nalish, sana, holat, ball); [Talaba pasporti] → `/students/[id]`.

#### 4) Interaksiyalar
Yo'nalish bari → `?dir=<code>` (jadval faqat shu yo'nalishda faol talabalar); "Passiv (indeks 0)" histogramma ustuni → `?indexTo=0` — bu ro'yxat tyutorga eslatish uchun eng foydali; qator → `?student=` profil; `J/K` qatorlar bo'yicha (profil o'zgaradi); eksport CSV (kontaktsiz).

#### 5) Holatlar
Hech bir tyutorda token yo'q → tab o'rnida "Ijtimoiy faollik ma'lumoti HEMIS tyutor kabinetidan olinadi. Hozircha birorta tyutor HEMIS'ga login/parol bilan ulanmagan." (+ admin uchun "Tyutorlarga eslatma" havolasi `/tutors?token=no`). Qisman — §1.6. Filtr natijasiz, xato, eskirgan — standart.

#### 6) Mikro-matnlar
"Ijtimoiy faollik qamrovi" · "O'rtacha indeks" · "Eng zaif yo'nalish: {nom} ({pct}% maksimumdan)" · "Passiv talabalar (indeks 0): {n}" · "Indeks — 11 yo'nalish bo'yicha tasdiqlangan ballar ulushi" · profil bo'sh: "Talabani tanlang — profili shu yerda ko'rinadi".

#### 7) Qabul mezonlari
- AC-SOC-01 Given 214 tyutordan 34 tasida token, Then Qamrov kartasida "34/214 tyutor talabalarida" va maxraj faqat shu tyutorlar talabalari.
- AC-SOC-02 Given talaba yo'nalish max'dan ortiq ball to'plagan, Then indeks hissasi `max_d` bilan cheklangan (unit).
- AC-SOC-03 Given "Passiv" ustuni bosiladi, Then `?indexTo=0` va jadval faqat indeksi 0 bo'lganlar, soni ustundagi son bilan teng.
- AC-SOC-04 Given qator tanlanadi, Then profil kartasi yangilanadi, URL `student=` o'zgaradi, `F5` dan keyin ham shu talaba.
- AC-SOC-05 Given hech bir token yo'q, Then maxsus bo'sh holat matni, 0% qamrov **ko'rsatilmaydi**.
- AC-SOC-06 Given mobil 390, Then qator bosilganda profil pastdan sheet, yopilganda fokus qatorga qaytadi.

#### 8) Namunadan olindi / yaxshilandi
Olindi: kartalar + reyting ro'yxati + profil kartasi, "Talaba pasporti", 0–100 indeks doirasi, 11 yo'nalish max/to'plangan.
Yaxshilandi: indeks formulasi ochiq; tokeni yo'q tyutorlar maxrajni buzmaydi; passiv talabalar ro'yxati (harakatga yo'naltirilgan); deterministik tartib.

---

### 3.4 Tab "Reyting" (talabalar) `/dashboard/rating`

#### 1) URL, maqsad, rollar
- **URL:** `/dashboard/rating?year=&level=&course=&form=&cert=&sport=&band=&sort=-gpa&student=<id>`.
- **Savol:** "Talabalar o'zlashtirish bo'yicha qanday taqsimlangan, a'lochilar va past o'zlashtiruvchilar kim?"
- Rollar: `dashboard.read` + `students.read`; drawer kontaktlari — **faqat** `students.read_sensitive` (admin, dean, prevention — scope), audit `student.contact.view`. Leadership/chair/commission — maskalangan.

#### 2) Ma'lumot manbalari
| Blok | Jadval | API | HEMIS | Yangilanish |
|---|---|---|---|---|
| GPA, toifa | `students.gpa` (oxirgi semestr) | `GET /api/v1/dashboard/rating` (B3) | `student-gpa-list` | kunlik 04:30 |
| Til sertifikati | `student_profile_ext.language_cert` | ↑ | `student-certificate-list` | 03:40 |
| Sport | `student_profile_ext.sport_club` (+razryad — yangi maydon taklifi, §8 S-04) | ↑ | — (Excel/tyutor kiritadi) | qo'lda |
| Kontakt | `students.*_enc` | `GET /api/v1/students/:id/contact` | student-list | 2 soat |

**Toifa bandlari (standart, `app_settings.rating.gpa_bands`, sozlanadi):** A'lo `≥ 4,50` · Yaxshi `[3,50; 4,50)` · Qoniqarli `[2,40; 3,50)` · Past `< 2,40` · GPA yo'q → "Baholanmagan" (alohida, o'rtachaga kirmaydi). Chegaralar DESIGN §3 GPA zone'lari bilan mos (3,5 va 2,4). HEMIS GPA shkalasi 5 ballik deb qabul qilindi — §8 S-03.

#### 3) Layout
- Kartalar (5): O'rtacha GPA (n) · A'lo · Yaxshi · Qoniqarli · Past — har biri son + `%` (maxraj: GPA'si bor talabalar). 1440: 5×1 (≥1536) / 3+2.
- Grafik: "GPA taqsimoti" histogramma (0,1 qadam, 2,0–5,0) bandlar fon zonalari bilan — nega: chegaraga yaqin talabalar (2,35–2,45) ko'rinadi, ularga yordam eng samarali.
- Grafik 2: "Fakultetlar bo'yicha o'rtacha GPA" — gorizontal bar + universitet o'rtachasi referens chizig'i (faqat global scope).

| Ustun | Format | Sort | Filtr | Kenglik |
|---|---|---|---|---|
| # | o'rin (`-gpa`, tie → F.I.O, id), "=" | standart qulflangan | — | 56 |
| Talaba | F.I.O + HEMIS ID | ✓ | `q` | 240 sticky |
| Guruh | | ✓ | `group` | 120 |
| Fakultet | | ✓ | `faculty` | 180 (1280: yashirin) |
| Kurs | `2` | ✓ | `course` | 64 |
| GPA | `3,87` zone nuqta | ✓ | `band` | 88 end |
| Toifa | pill | ✓ | `band` | 120 |
| Til sertifikati | `IELTS 6.5` / — | ✓ | `cert` (bor/yo'q/turi) | 140 |
| Sport | razryad / — | ✓ | `sport` | 120 (1280: yashirin) |

#### 4) Interaksiyalar
Karta → `?band=`; histogramma ustuni → `?gpaFrom=&gpaTo=`; qator → `?student=` drawer 560: shaxsiy qisqa, o'qish (GPA semestrlar bo'yicha sparkline, qarzlar), yashash (turar joy toifasi, yashash joyi turi), **kontakt bloki**: maskalangan `+998 •• ••• •• 45` + [Kontaktni ko'rsatish] (faqat ruxsat bo'lsa; bosilganda audit, matn "Ko'rish jurnalga yoziladi"); [To'liq pasport]. Eksport CSV (kontaktsiz; ruxsat bo'lsa checkbox + audit).

#### 5) Holatlar
GPA sinxron bo'lmagan → "GPA ma'lumoti hali yuklanmagan (HEMIS student-gpa-list)"; semestr boshida GPA yo'q talabalar ko'p (> 30%) → info "Joriy semestr GPA'si hali shakllanmagan — oldingi semestr ko'rsatilmoqda" (manba semestr sarlavhada). Kontakt 403 → tugma o'rnida "•••• (ruxsat yo'q)".

#### 6) Mikro-matnlar
"Talabalar reytingi" · "O'rtacha GPA" · "A'lo (≥ 4,50)" · "Past (< 2,40)" · "Baholanmagan: GPA yo'q" · "Kontaktni ko'rsatish" · "Ko'rish jurnalga yoziladi" · "Kontakt ma'lumotini ko'rish huquqingiz yo'q".

#### 7) Qabul mezonlari
- AC-RAT-01 Given GPA 4,50 talaba, Then toifa "A'lo" (≥ semantikasi, D-20 bilan bir xil).
- AC-RAT-02 Given GPA yo'q 40 talaba, Then o'rtacha GPA ularni hisobga olmaydi, kartalar yig'indisi + baholanmagan = jami.
- AC-RAT-03 Given leadership roli, When drawer ochiladi, Then telefon maskalangan, [Kontaktni ko'rsatish] yo'q, API `/contact` → 403.
- AC-RAT-04 Given dean roli, When [Kontaktni ko'rsatish], Then raqam ochiladi va `audit_log` da `student.contact.view` (actor, student_id, ip) yozuvi bor.
- AC-RAT-05 Given ikki talaba GPA teng, Then F.I.O bo'yicha tartib, o'rin "5=" ikkalasida.
- AC-RAT-06 Given CSV eksport (oddiy), Then faylda telefon/manzil ustunlari yo'q.

#### 8) Namunadan olindi / yaxshilandi
Olindi: o'rtacha ball, a'lo/yaxshi/qoniqarli/past; filtrlar (o'quv yili, daraja, kurs, shakl, til sertifikati, sport razryadi); talaba kartasi (telefon, ota-ona raqami, turar joy, manzil).
Yaxshilandi: "Reyting **AI**" yorlig'i olib tashlandi (bu GPA saralash, AI emas — aldamaslik); kontakt PII faqat ruxsat + audit bilan (tyutor.hemis.uz'da hammaga ochiq edi); bandlar sozlanadigan va ochiq; tartiblanmagan reyting xatosi (kpi-nsuni) yo'q; chegaraga yaqinlar histogrammada.

---

### 3.5 Tab "Risk" `/dashboard/risk`

#### 1) URL, maqsad, rollar
- **URL:** `/dashboard/risk?chips=high,medium&course=&living=&faculty=&tutor=&form=&pay=&sort=-score&page=&student=<id>`.
- **Savol:** "Qaysi talabalar o'qishni tashlash / huquqbuzarlik xavfida va nima sababdan — bugun kimga e'tibor berish kerak?"
- Rollar: `dashboard.read` + `students.read`. `prevention_inspector` uchun asosiy ish ekrani (scope). "Tyutorga eslatma" — Sprint 3, `kpi.flags.propose` egalari emas, `monitoring.read` + flag `notify.*`.

#### 2) Ma'lumot manbalari
| Blok | Jadval | API | HEMIS | Yangilanish |
|---|---|---|---|---|
| Ball, daraja, sabablar | `student_risk_scores` (score, level, critical, reasons jsonb, computed_at) | `GET /api/v1/dashboard/risk` (B3) | — (hosila: attendance, gpa, debts, contracts, status, social) | `risk:score` sync'dan keyin |
| Huquqbuzarlik soni | `students.student_status_code` (intizomiy) + `kpi_flags serious_offense` (confirmed) | ↑ | student-list | 2 soat |
| Ijtimoiy faol emas | `social_applications` | ↑ | tutor JWT | kunlik |

**Formula (ARCH §11.1 — ochiq ko'rsatiladi):** davomat < 75 → +25; GPA < 2,4 → +20; akademik qarz → +15; kontrakt qarzi > 50% → +15; intizomiy chora → +15; ijtimoiy toifa (yetim / yetim+ijara) → +10. `≥ 60` yuqori, `35–59` o'rta, `< 35` barqaror; **Kritik** = yuqori + ≥ 2 signal. Signal ma'lumoti `null` bo'lsa ball qo'shilmaydi **va** `reasons` da "Davomat: ma'lumot yo'q" (kulrang) — ball past chiqishi ma'lumot yo'qligidan ekanini ko'rish uchun; `data_completeness` (0–6 signal mavjud) ustuni.

#### 3) Layout
- Kartalar (4): Yuqori xavf (n, `%`) · O'rta xavf · Huquqbuzarlik (intizomiy chora + tasdiqlangan og'ir) · Ijtimoiy faol emas (qisman belgisi bilan). + kichik "Kritik: 23" danger pill "Yuqori" kartasida.
- Sarlavha yonida "ⓘ Risk qanday hisoblanadi" popover (formula jadvali + "Bu qoidaga asoslangan ko'rsatkich, sun'iy intellekt emas").
- Chiplar (`FilterChips`): daraja — Yuqori · O'rta · Barqaror (OR); signal — Davomat < 75 · GPA < 2,4 · Akademik qarz · Kontrakt qarzi (AND). Selectlar: kurs, yashash toifasi, fakultet, tyutor, ta'lim shakli, grant/kontrakt.
- Grafik (ixtiyoriy, jadval ustida yig'iladigan): "Signallar bo'yicha talabalar" — gorizontal bar (6 signal), bosish → signal chip.

| Ustun | Format | Sort | Filtr | Kenglik 1440 | 1280 | 390 (karta) |
|---|---|---|---|---|---|---|
| ☐ | bulk tanlash (Sprint 3) | — | — | 40 | ✓ | — |
| Talaba | F.I.O + guruh (2 qator) | ✓ | `q` | 240 sticky | ✓ | ✓ |
| Fakultet | | ✓ | `faculty` | 160 | yashirin | — |
| Kurs | | ✓ | `course` | 56 | ✓ | — |
| Tyutor | | ✓ | `tutor` | 160 | ✓ | — |
| Risk bali | `78` + mini-bar 0–100 | ✓ standart `-score` | `chips` | 120 end | ✓ | ✓ (doira) |
| Daraja | pill Yuqori/O'rta/Barqaror + "Kritik" | ✓ | `chips` | 140 | ✓ | ✓ |
| Sabablar | chiplar "Davomat 61%", "GPA 2,1", "Kontrakt 30%" (max 3 + "+2") | — | — | 1fr min 240 | ✓ | 2 chip |
| To'liqlik | `5/6` (kam bo'lsa warning) | ✓ | — | 72 | yashirin | — |
| Yangilangan | nisbiy | ✓ | — | 112 | yashirin | — |
Qator `rowTone`: Kritik → danger chap chiziq.

#### 4) Interaksiyalar
- Karta → chip; qator → `?student=` drawer 560: risk doirasi, sabablar ro'yxati (har biri qiymat + chegara + manba + vaqt: "Davomat 61% (< 75%) · HEMIS attendance · 10.12"), oxirgi tashrif, tyutor (havola), [To'liq pasport], [+ Tashrif rejalash] (Sprint 3, faqat tyutor uchun emas — tyutorga vazifa).
- Bulk (Sprint 3, flag): tanlanganlar → "Tyutorlarga eslatma yuborish" (tasdiq dialogi), "CSV".
- Eksport: CSV (sabablar `;` bilan bitta ustunda + har signal alohida 0/1 ustun — tahlil uchun).
- Klaviatura: `/` qidiruv, `J/K`, `Enter`, `1/2/3` daraja chiplarini almashtirish.

#### 5) Holatlar
`risk:score` hech ishlamagan → "Risk ko'rsatkichi hali hisoblanmagan · Davomat, GPA va kontrakt ma'lumotlari sinxronlangandan keyin hisoblanadi." (kartalarda "—"). Barqarordan boshqa yo'q → "Xavf guruhida talaba yo'q" (bezaksiz, emoji yo'q). `computed_at` eskirgan — standart.

#### 6) Mikro-matnlar
"Xavf ostidagi talabalar" · "Yuqori xavf" · "O'rta xavf" · "Kritik — yuqori xavf va kamida 2 ta signal" · "Risk qanday hisoblanadi" · "Bu qoidaga asoslangan ko'rsatkich, sun'iy intellekt emas. Qoidalarni administrator sozlaydi." · "Ma'lumot to'liq emas: {k}/6 signal mavjud" · bulk tasdiq: "{n} ta talaba bo'yicha {m} ta tyutorga eslatma yuboriladi. Davom etasizmi?" [Yuborish] [Bekor qilish].

#### 7) Qabul mezonlari
- AC-RISK-01 Given davomat 61, GPA 2,1, boshqa signal yo'q, Then ball 45 "O'rta", sabablar 2 ta, Kritik emas.
- AC-RISK-02 Given ball 70 va 3 signal, Then "Yuqori" + "Kritik", qator danger chiziq.
- AC-RISK-03 Given davomat ma'lumoti yo'q, Then sabablarda "Davomat: ma'lumot yo'q", To'liqlik 5/6 warning.
- AC-RISK-04 Given chiplar `high` + `att75`, Then natija = yuqori **va** davomat<75 (AND), soni kartadagi bilan mos keladi (filtrsiz holatda).
- AC-RISK-05 Given sahifada "AI" so'zi qidiriladi, Then topilmaydi (yorliq taqiqi).
- AC-RISK-06 Given prevention_inspector (Fizika scope), Then faqat Fizika talabalari; tyutor filtri ro'yxatida faqat Fizika tyutorlari.
- AC-RISK-07 Given 1 000 qatorli natija, When CSV, Then 1 000 qator + sarlavha, signal ustunlari 0/1.

#### 8) Namunadan olindi / yaxshilandi
Olindi: 4 karta, AI ball bo'yicha ro'yxat, chiplar, selectlar, "Kritik" nishoni.
Yaxshilandi: "Risk **AI**" → qoidaga asoslangan va formulasi ochiq (tushuntirib bo'lmaydigan "AI ball" rahbariyat qarori uchun yaroqsiz); har sabab qiymati va manbasi bilan; ma'lumot yo'qligi ball pastligi bilan aralashmaydi; chip mantiqi aniq (OR/AND).

---
## 4. Tyutor monitoringi `/monitoring/[tab]` — umumiy ramka

### 4.R.1 URL, maqsad, rollar
- **URL:** `/monitoring/{students|logins|tasks|academic|attendance|status|social|contract|visits}?faculty=&tutor=&q=&date=&sort=&page=&size=`; `/monitoring` → `/monitoring/students`; noma'lum tab → `/monitoring/students`.
- **Savol (sahifa darajasida):** "Qaysi tyutor qaysi yo'nalishda orqada qolmoqda?" — har tab bitta o'lchov, **tyutor kesimida**, tartiblab topish uchun.
- Rollar: `monitoring.read` (§1.2). Tyutor — `/me` ga redirect.
- **Tab tartibi** tyutor.hemis.uz bilan bir xil (rahbariyat o'rgangan): Talabalar · Tizimga kirish · System Task · O'zlashtirish · Davomat · Talaba holati · Ijtimoiy himoya · Kontrakt to'lovi · Home Visit. Har tab yorlig'ida kichik **signal nuqtasi** (qizil) — shu tabda ochiq high/medium anomaliya bo'lsa (`aria-label="Davomat, 3 ta ogohlantirish"`).

### 4.R.2 Ma'lumot manbalari (umumiy)
- `GET /api/v1/monitoring/:tab` (mavjud, B3 `getMonitoringTab`) — `monitoring_snapshots` (`scope_type=tutor` + `faculty` + `university`), ustunlar `metric_defs.tab`. HEMIS chaqirilmaydi.
- Talab qilinadigan kengaytirishlar (B3/B1, §6): `date` parametri; `meta.prevDate` (7 kun oldingi) va har katakda `delta`; **ustun tartibi** `metric_defs.sort_order` bo'yicha (hozir alfavit); scope jami (`meta.totals` — scope bo'yicha surat/maxraj yig'indisidan, foizlar qayta hisoblanadi, o'rtacha foizlar o'rtachasi **emas**); har qatorda `snapshotDate` (eski bo'lsa katak kulrang); `meta.coverage {withData, total}` (tutor JWT manbalari); `meta.warnings[]` (DQ).
- `metrics:build` (B1) — hozir mavjud emas (G-05): monitoring sahifasi ishlashi uchun **bloklovchi**.

### 4.R.3 Ramka layouti
```
Tyutor monitoringi                                       Holat sanasi [11.12.2026 ▾]  ● Ma'lumot: 11.12 04:40
┌─ AI xulosa (yoki "Asosiy signallar") ───────────────────────────────────────────── [↻ Yangilash] ┐
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
[Talabalar][Tizimga kirish][System Task][O'zlashtirish][Davomat•][Talaba holati][Ijtimoiy himoya][Kontrakt•][Home Visit]  ← sticky, scroll+strelka
┌ karta ┐┌ karta ┐┌ karta ┐┌ karta ┐  (tabga xos, 3–6 ta; delta 7 kun)
[/ Tyutor qidirish…] [Fakultet ▾] [Tyutor ▾]                     214 tyutor · [Ustunlar ▾] [⇩ Excel (CSV)]
┌──────────────────────┬──────────────┬────────────┬── tab ko'rsatkichlari ──┬───┐
│ F.I.O (sticky)       │ Bo'lim       │ Sana       │ …                        │ ⚠ │
├──────────────────────┴──────────────┴────────────┴──────────────────────────┴───┤
│ Jami (scope): …                                                    (sticky pastki qator) │
└──────────────────────────────────────────────────────────────────────────────────┘
                                                              ‹ 1 2 3 › 50 ▾
```
- **Umumiy ustunlar** (har tabda, birinchi 3 ta): F.I.O (avatar 24 + ism, sticky, 240 px, sort ✓) · Bo'lim (fakultet, 180, sort ✓, filtr `faculty`; 1280 da 140 truncate + title) · Sana (snapshot sanasi, 104; agar `date` dan eski bo'lsa warning "3 kun eski"; 390 da yashirin).
- **Oxirgi ustun ⚠** (32 px): qatorga tegishli anomaliyalar (tooltip ro'yxat).
- **Jami qatori** (`footer`, sticky): scope bo'yicha; foizlar surat/maxrajdan qayta hisoblangan.
- Raqamli ustunlar: `align=end`, `te-num`, 96–120 px, sort ✓; foiz ustunlarida `ZoneValue` (zone mavjud metrikalar uchun).
- Kartalar: 1440 → 1 qator (≤ 6), 1280 → 3 ustun, 390 → 2 ustun. Karta delta: "▲ 3 · 7 kunda" (`higherIsBetter` ga qarab rang).
- 390: jadval gorizontal scroll, F.I.O sticky, umumiy ustunlardan faqat F.I.O; har tabda 2 ta asosiy ustun standart ko'rinadi, qolgani `defaultHidden` (Ustunlar menyusidan yoqiladi).

### 4.R.4 Umumiy interaksiyalar
- Drill-down 3 bosqich: **karta → filtrlangan jadval** (masalan "Past davomat 612" → `sort=-attendance.low`), **katak (son) → talabalar ro'yxati drawer** (`?cell=<tutorId>:<metric>` — 560 px; ustunlar: Talaba · Guruh · qiymat · sabab; CSV), **ro'yxat qatori → `/students/[id]`**; F.I.O → `/tutors/[id]?tab=monitoring` (30 kunlik trend).
- Katakdagi son → drawer faqat `count` metrikalarda; foiz katagi → drawer'da surat va maxraj ro'yxati (kim kirdi/kirmadi).
- Sezgir tab (Ijtimoiy himoya) drawer'i — faqat `read_sensitive` (§4.7).
- Eksport: joriy tab, barcha sahifalar, joriy filtr/saralash; ustunlar — ko'rinadiganlar + yashirin (checkbox "faqat ko'rinadigan ustunlar"). Fayl `monitoring-davomat_2026-12-11.csv`.
- Klaviatura: tablar ←/→ (Enter bilan faollashadi), `/` qidiruv, `J/K/Enter`, `G M` — monitoring.
- Bulk: yo'q (monitoring — o'qish; harakat tyutor profilida yoki Risk tabida).

### 4.R.5 Umumiy holatlar
| Holat | Matn |
|---|---|
| Snapshot hech qachon qurilmagan (G-05) | "Monitoring ko'rsatkichlari hali hisoblanmagan" · "Ko'rsatkichlar har kuni HEMIS sinxronlashidan keyin quriladi (04:40)." · admin: [Sinxronlash holati] |
| Tabning manbasi sinxron bo'lmagan | "Bu ko'rsatkich uchun HEMIS ma'lumoti hali yo'q (manba: {resource})." |
| Tanlangan `date` uchun snapshot yo'q | DatePicker bu sanani bermaydi; URL'da bo'lsa → eng yaqin oldingi sana + chip "11.12 uchun ma'lumot yo'q, 10.12 ko'rsatilmoqda" |
| Qisman (tutor JWT) | Ustun sarlavhasida ⓘ "Ma'lumot {k}/{n} tyutorda"; katakda `—` + tooltip "Tyutor HEMIS'ga login/parol bilan kirmagan" |
| Qidiruv natijasiz | "«{q}» bo'yicha tyutor topilmadi · [Qidiruvni tozalash]" |
| Xato / 403 / eskirgan | §1.6 |

---

### 4.0 AI xulosa kartasi (monitoring tepasida)

#### 1) URL, maqsad, rollar
- Joy: `/monitoring/*` tepasida (har tabda bir xil karta, tabga bog'liq emas). Flag `ai.summary` (standart **o'chiq**, Q-14).
- **Savol:** "Bugun rahbariyat bilishi kerak bo'lgan 3–6 ta eng muhim o'zgarish qaysi?" — matnli brif.
- Ko'radi: `monitoring.read` egalari, **o'z scope'i uchun yaratilgan** xulosa (fakultet foydalanuvchisi — fakultet xulosasi, universitet xulosasini hech qachon emas). [Yangilash] — `monitoring.read` + soatiga 1 marta scope bo'yicha.

#### 2) Ma'lumot manbalari
- `GET /api/v1/monitoring/ai-summary?scope=university|faculty:<id>` → `{ text, bullets[{text, metric, value, prev, href}], generatedAt, inputHash, model, status }` (`ai_summaries`).
- `POST /api/v1/monitoring/ai-summary/refresh` → 202 `{jobId}` (`ai:summary` job; dedupe `ai:summary:<scope>`; rate 1/soat/scope).
- **Kirish ma'lumoti (provayderga ketadigan):** faqat agregatlar — tab metrikalari scope jami, 7/30 kunlik deltalar, top-5 og'ish (tyutor **taxalluslari** `T-017`, fakultet nomlari ochiq), ochiq anomaliyalar soni. F.I.O, talaba ma'lumoti, ID'lar **ketmaydi**. Taxallus → ism xaritasi faqat serverda, render vaqtida scope tekshiruvi bilan almashtiriladi.
- **Grounding (gallyutsinatsiyaga qarshi):** model JSON qaytaradi (`bullets[].metric/value`); server har bandni kirish ma'lumoti bilan solishtiradi — qiymat ±0,5 dan farq qilsa yoki metrika kirishda yo'q bo'lsa band **tashlanadi**; < 2 band qolsa xulosa ko'rsatilmaydi va "Asosiy signallar" fallback ishlaydi.

#### 3) Layout
Karta to'liq kenglik, `--te-ai-*` fon, chap 3 px chiziq. Sarlavha "AI xulosa" + "Beta" nishoni; 3–6 band (har band 1–2 qator, oxirida "→" havola tegishli tab/filtrga); pastki chiziq: "Yaratildi 11.12.2026 07:00 · faqat agregat ma'lumot · KPI'ga ta'sir qilmaydi · AI xato qilishi mumkin — raqamlarni jadvaldan tekshiring". O'ngda [↻ Yangilash] (`Button size=sm`), [⌄ Yig'ish] (holat cookie'da). Balandlik ≤ 220 px, ortig'i "Ko'proq". 390: 3 band + "Ko'proq".
**Fallback "Asosiy signallar"** (flag o'chiq yoki xato): bir xil joyda neutral karta, qoidaga asoslangan top-3 (`anomalies` severity → yangilik), har biri havola bilan. Hech narsa yo'q → karta umuman ko'rsatilmaydi (bo'sh karta yo'q).

#### 4) Interaksiyalar
[Yangilash] → tugma "Navbatda…" (spinner, disabled) → polling `GET /jobs/:id` (3 s, max 60 s) → yangi matn fade (reduced-motion → darhol) → toast "AI xulosa yangilandi". Limit → tugma disabled + tooltip "Keyingi yangilash 14:05 dan keyin". Band havolasi → tab + filtr. Matnni nusxalash tugmasi (rahbariyat yig'ilishi uchun).

#### 5) Holatlar
Flag o'chiq → fallback; generatsiya xatosi → fallback + kichik "AI xulosa yaratib bo'lmadi (so'rov ID …)"; provayder kaliti yo'q (admin) → "AI kaliti sozlanmagan · [Integratsiyalar]"; `inputHash` o'zgarmagan → [Yangilash] "Ma'lumot o'zgarmagan — xulosa dolzarb" (provayderga so'rov ketmaydi); xulosa 24 soatdan eski → warning "Xulosa eskirgan".

#### 6) Mikro-matnlar
"AI xulosa" · "Beta" · "Yangilash" · "Navbatda…" · "AI xulosa yangilandi" · "Ma'lumot o'zgarmagan — xulosa dolzarb" · "Keyingi yangilash {time} dan keyin" · "Faqat agregat ma'lumot ishlatiladi. Shaxsiy ma'lumot tashqi xizmatga yuborilmaydi." · "Asosiy signallar".

#### 7) Qabul mezonlari
- AC-AI-01 Given `ai.summary` o'chiq, Then provayderga so'rov 0, karta "Asosiy signallar" (≤ 3), "AI" so'zi kartada yo'q.
- AC-AI-02 Given dekan (Tarix), When xulosa ochiladi, Then `scope=faculty:<Tarix>` xulosasi; universitet xulosasi API'dan 404.
- AC-AI-03 Given provayder javobida kirishda yo'q raqam (masalan "davomat 12%" lekin real 17%), Then band tashlanadi (unit test mock bilan).
- AC-AI-04 Given 1 soat ichida ikkinchi [Yangilash], Then 429 `RATE_LIMIT`, tugma disabled + vaqt.
- AC-AI-05 Given provayderga yuborilgan payload (test spy), Then F.I.O / HEMIS ID / telefon regex'lari topilmaydi.
- AC-AI-06 Given `inputHash` o'zgarmagan, When [Yangilash], Then job yaratilmaydi, toast "dolzarb".

#### 8) Namunadan olindi / yaxshilandi
Olindi: monitoring tepasidagi AI xulosa kartasi va "Yangilash".
Yaxshilandi: PII yubormaslik va taxalluslar; grounding (har raqam tekshiriladi); scope'ga xos xulosa; flag o'chiq bo'lsa ham foydali fallback; rate-limit va dedupe (xarajat nazorati); "KPI'ga ta'sir qilmaydi" ochiq.

---

### Har tab bo'yicha spetsifikatsiya (4.1–4.9)

Har tab uchun: (1) savol, (2) manba/formula, (3) kartalar va ustunlar (umumiy F.I.O · Bo'lim · Sana dan keyin), (4) drill-down, (5) maxsus holatlar, (6) matnlar, (7) qabul mezonlari, (8) namunadan farq. Ustun tartibi **shu jadvaldagidek** (metric_defs `sort_order`).

### 4.1 Talabalar `/monitoring/students`
1) **Savol:** "Har tyutorga nechta talaba biriktirilgan va ular qayerda yashaydi?" (yuklama + yashash xavfi).
2) **Manba:** `tutor_students` (faol) × `students` (`hemis_active`, `gender_code`, `living_status_code` + `student_profile_ext.housing`). Snapshot `students.*`. HEMIS: student-list (2 soat), biriktirish (03:00). Formula: `total = male + female` (DQ-02); `at_home + dorm + rent + other + unknown = total` — **"Boshqa/ko'rsatilmagan" ustuni majburiy** (aks holda yig'indi mos kelmaydi va bu yana BRIEF anomaliyasiga aylanadi).
3) **Kartalar:** Jami · O'g'il · Qiz · Uyda · TTJ · Ijarada (+ "Me'yordan ortiq yuklama: 6 tyutor" danger chip).
   **Ustunlar:** Jami (⚠ > norm_max, zone `load`) 96 · O'g'il 88 · Qiz 88 · Uyda 88 · Yotoqxonada 104 · Ijarada 88 · Boshqa/ko'rsatilmagan 120 (1280: yashirin) · Guruhlar 88 (⚠ > 15). Standart sort `-students.total` (yuklama muammosi tepada).
4) **Drill-down:** katak → drawer talabalar (filtr: shu tyutor + yashash turi); "Jami" ⚠ → tooltip "Yuklama 260 / me'yor 150 · 57 guruh — biriktirish xatosi ehtimoli. [Guruhlarni ko'rish]" → `/tutors/[id]?tab=groups`.
5) **Holat:** tyutorga biriktirilgan talaba 0 → qator ko'rsatiladi (kulrang), "Biriktirilmagan" pill — yashirilmaydi (tyutor.hemis.uz'da yo'qolib qolardi).
6) **Matnlar:** "Biriktirilgan talabalar" · "Yuklama me'yori: {min}–{max}" · "Biriktirish xatosi ehtimoli: {n} guruh".
7) **AC:**
   - AC-MON-ST-01 Given tyutor 260 talaba/57 guruh, Then Jami katagida ⚠, `anomalies.tutor_overload` open, standart tartibda 1-qator.
   - AC-MON-ST-02 Given barcha qatorlar, Then `O'g'il + Qiz = Jami` va `Uyda+TTJ+Ijara+Boshqa = Jami` (e2e hisoblab tekshiradi).
   - AC-MON-ST-03 Given "Ijarada" katagi 14, When bosiladi, Then drawer'da aynan 14 talaba.
   - AC-MON-ST-04 Given talabasi 0 tyutor, Then qator bor, "Biriktirilmagan" pill.
   - AC-MON-ST-05 Given fakultet scope, Then jami qatori faqat scope tyutorlari yig'indisi.
8) **Farq:** tyutor.hemis.uz — jami/o'g'il/qiz/uyda/TTJ/ijarada; bizda + "Boshqa" (yig'indi yopiladi), guruhlar soni, yuklama ⚠, 0-talabali tyutorlar ko'rinadi.

### 4.2 Tizimga kirish `/monitoring/logins`
1) **Savol:** "Qaysi tyutor tizimdan foydalanmayapti?" (faollik signali, KPI 5.2 bilan bog'liq).
2) **Manba:** ERP — `sessions.created_at` (tyutorning `users.id` orqali; `auth_method` har qanday); HEMIS — `/ver1/tutor/statistics/dashboard` (tutor JWT, faqat token borlar). **Ikki manba alohida ustun** — aralashtirilmaydi. "Oylik" = joriy kalendar oy, "Semestr" = joriy semestr boshidan (`app_settings.calendar`).
3) **Kartalar:** Bugun kirganlar · 7 kunda kirmaganlar (danger) · Hech qachon kirmagan · HEMIS tokeni borlar (`34/214`).
   **Ustunlar:** ERP: oxirgi kirish (nisbiy, > 7 kun warning, > 30 kun danger) 140 · ERP: oylik 96 · ERP: semestr 96 · HEMIS: oxirgi kirish 140 (ⓘ qisman) · HEMIS: oylik 96 (1280: yashirin). Standart sort `-logins.last_days_ago` (eng uzoq kirmaganlar tepada), "hech qachon" eng tepada.
4) **Drill-down:** F.I.O → `/tutors/[id]`; "Hech qachon kirmagan" karta → filtr `?never=1`.
5) **Holat:** tyutorda `users` yozuvi yo'q (hech OAuth qilmagan) → "Hech qachon kirmagan" (bu ma'lumot, xato emas).
6) **Matnlar:** "Oxirgi kirish (ERP)" · "Oxirgi kirish (HEMIS)" · "Hech qachon kirmagan" · "{n} kun oldin".
7) **AC:**
   - AC-MON-LG-01 Given tyutor 9 kun oldin kirgan, Then katak warning "9 kun oldin", karta "7 kunda kirmaganlar" ga kiradi.
   - AC-MON-LG-02 Given tokeni yo'q tyutor, Then HEMIS ustunlari `—` + tooltip, ERP ustunlari to'la.
   - AC-MON-LG-03 Given `users` yo'q tyutor, Then "Hech qachon kirmagan" va standart tartibda tepada.
   - AC-MON-LG-04 Given ustun sarlavhasi, Then manba ko'rsatilgan (ERP/HEMIS) — ikki manba bitta ustunda emas.
   - AC-MON-LG-05 Given oy almashdi (1-sana 00:05), Then "Oylik" 0 dan boshlanadi (Asia/Tashkent).
8) **Farq:** tyutor.hemis.uz faqat HEMIS kirishini ko'rsatadi; bizda ERP faolligi ham (bizning tizimdan foydalanish), manbalar ajratilgan, "hech qachon" ko'rinadi.

### 4.3 System Task `/monitoring/tasks`
1) **Savol:** "Tyutorlar HEMIS'dagi tizim vazifalarini bajaryaptimi?"
2) **Manba:** `/ver1/tutor/task/*` (**faqat tutor JWT**, D-49 02:30–05:00), snapshot `tasks.total/done/undone`; ERP'da yaratilmaydi. Formula: `done% = done / total` (total = 0 → `—`, 0% emas).
3) **Kartalar:** Jami vazifalar · Bajarilgan · Bajarilmagan · Ma'lumot qamrovi `34/214 tyutor`.
   **Ustunlar:** Jami 96 · Bajarilgan 104 · Bajarilmagan 120 (danger agar > 0 va muddati o'tgan) · Bajarilish % (bar + zone: ≥ 90 yashil, 60–89 sariq, < 60 qizil — `app_settings.monitoring.zones.tasks`, yangi) 140. Standart sort `-tasks.undone`.
4) **Drill-down:** "Bajarilmagan" katagi → drawer vazifalar ro'yxati (Vazifa · Muddat · Holat) — `GET /tutors/:id/tasks` (Sprint 3).
5) **Holat:** hech bir token yo'q → tab o'rnida "System Task ma'lumoti faqat HEMIS tyutor kabinetidan olinadi. Hozircha birorta tyutor login/parol bilan ulanmagan." Qatorlarda token yo'q → `—`, tartibda oxirida.
6) **Matnlar:** "Bajarilish ulushi" · "Ma'lumot {k}/{n} tyutorda" · "Vazifalar HEMIS'da bajariladi — ERP faqat kuzatadi".
7) **AC:**
   - AC-MON-TS-01 Given total=0, Then Bajarilish % = `—`.
   - AC-MON-TS-02 Given 34/214 token, Then sarlavha ⓘ va karta "34/214".
   - AC-MON-TS-03 Given sort `-tasks.undone`, Then `—` qatorlar har doim oxirida (asc/desc ikkalasida).
   - AC-MON-TS-04 Given token yo'q hammada, Then maxsus bo'sh holat, jadval emas.
   - AC-MON-TS-05 Given done+undone ≠ total, Then katakda ⚠ va `sum_mismatch`.
8) **Farq:** qamrov ochiq; "—" ≠ 0; null'lar oxirida (tyutor.hemis.uz'da token yo'q tyutorlar 0 ko'rinib, "eng yomon" bo'lib qolardi).

### 4.4 O'zlashtirish `/monitoring/academic`
1) **Savol:** "Qaysi tyutorning talabalarida akademik qarz va past GPA ko'p?"
2) **Manba:** `student-gpa-list` (04:30), `student-debtor-count` (03:20) → snapshot `academic.*`. Formula: `passed = biriktirilgan faol − qarzdorlar`; `passed_pct = passed / biriktirilgan` (= NORMATIVE 656 2.2 `academic.no_debt_pct` — **bir xil funksiya**, DQ-09 printsipi); `gpa_avg` — GPA'si bor talabalar bo'yicha.
3) **Kartalar:** O'rtacha GPA · O'zlashtirish ulushi `%` · Akademik qarzdorlar · GPA < 2,4.
   **Ustunlar:** O'zlashtirganlar 120 · O'zlashtirish % (zone) 120 · Akademik qarzdorlar 140 · O'rtacha GPA (zone gpa) 104 · GPA < 2,4 96 (1280: yashirin). Standart sort `-academic.debt`.
4) **Drill-down:** qarzdorlar katagi → drawer (Talaba · Guruh · Qarz fanlar soni · GPA); GPA katagi → `/dashboard/rating?tutor=<id>`.
5) **Holat:** semestr boshida GPA yo'q → GPA `—` + "joriy semestr GPA hali shakllanmagan".
6) **Matnlar:** "O'zlashtirish ulushi — akademik qarzi yo'q talabalar ulushi" · "Akademik qarzdorlar".
7) **AC:**
   - AC-MON-AC-01 Given 132 talaba, 12 qarzdor, Then O'zlashtirganlar 120, ulush 90,9% · 120/132.
   - AC-MON-AC-02 Given KPI 2.2 "Hisob:" va bu tab bir tyutor uchun, Then foiz bir xil (DQ-09).
   - AC-MON-AC-03 Given qarzdorlar katagi 12, When bosiladi, Then drawer 12 qator.
   - AC-MON-AC-04 Given GPA yo'q talabalar, Then o'rtacha GPA ularni hisobga olmaydi.
   - AC-MON-AC-05 Given jami qatori, Then o'zlashtirish % = Σpassed/Σtotal (o'rtachalar o'rtachasi emas).
8) **Farq:** o'zlashtirish ta'rifi ochiq va KPI bilan bir xil; jami foiz to'g'ri agregatsiya.

### 4.5 Davomat `/monitoring/attendance`
1) **Savol:** "Qaysi tyutor talabalarida davomat past va pasaymoqda?"
2) **Manba:** `attendance-stat`, `student-absence-count-list` (22:00) → snapshot `attendance.daily_pct/monthly_pct/low`. **Formula — DQ-04** (ikkalasi dars soati bo'yicha; kunlik = oxirgi o'quv kuni; oylik = oy boshidan). `low` = oylik davomati < 75% talabalar soni. Maxraj < 30 soat → `—` "kam ma'lumot".
3) **Kartalar:** Kunlik davomat `%` (oxirgi o'quv kuni sanasi bilan) · Oylik davomat `%` · Past davomatli talabalar (< 75%) · Trend (7 kunlik sparkline, kunlik %).
   **Ustunlar:** Kunlik % (zone attendance) 112 · Oylik % (zone) 112 · Past davomatli 120 · 7 kunlik o'zgarish (▲/▼ p.p.) 120 (1280: yashirin) · ⚠ gap. Standart sort `-attendance.low`.
4) **Drill-down:** past davomatli katagi → drawer (Talaba · Guruh · Oylik % · Sababsiz qoldirilgan soat) → `/students/[id]`; ⚠ → tooltip DQ-04 matni.
5) **Holat:** dam olish/bayram kuni → "Kunlik" = oxirgi **o'quv** kuni (sarlavhada "Kunlik: 10.12 (payshanba)"), 0% emas; ta'til davri → info "Ta'til davri — davomat yuritilmaydi".
6) **Matnlar:** "Kunlik davomat ({sana})" · "Oylik davomat ({oy})" · "Kunlik {d}% · oylik {m}% — farq {x} p.p. Manba ma'lumotlari tekshirilmoqda." · "Kam ma'lumot (< 30 dars soati)".
7) **AC:**
   - AC-MON-AT-01 Given kunlik 88,5% va oylik 40,4% (maxrajlar ≥ 30), Then ⚠ va `attendance_gap` medium; ikkala qiymat ko'rsatiladi, yashirilmaydi.
   - AC-MON-AT-02 Given dam olish kuni sanasi, Then "Kunlik" oxirgi o'quv kuni va sarlavhada sana.
   - AC-MON-AT-03 Given maxraj 12 soat, Then `—` + "Kam ma'lumot".
   - AC-MON-AT-04 Given jami qatori, Then foiz = Σattended/Σscheduled.
   - AC-MON-AT-05 Given "Past davomatli" 7, When bosiladi, Then drawer 7 talaba, har biri < 75%.
   - AC-MON-AT-06 Given formula unit testi, Then kunlik va oylik bitta funksiyadan (`attendancePct(range)`).
8) **Farq:** BRIEF "88.5% vs 40.4%" — bizda bitta formula, gap anomaliyasi, maxraj chegarasi, o'quv kuni semantikasi.

### 4.6 Talaba holati `/monitoring/status`
1) **Savol:** "Qaysi tyutor talabalarida intizomiy chora, chetlatish, ta'til ko'p?"
2) **Manba:** `students.student_status_code` (+tarix — snapshot farqi), intizomiy chora — HEMIS student-list (agar kod mavjud) yoki ERP (`kpi_flags`/profilaktika — tasdiqlangan). O'quv yili boshidan (`year`) hisoblanadi; chetlatilganlar `hemis_active=false` bo'lsa ham **shu o'quv yilida tyutorga biriktirilgan bo'lgan** talabalar sifatida sanaladi (`tutor_students` tarixi — valid_to).
3) **Kartalar:** Intizomiy chora · Chetlatilgan · Qoldirilgan (takroriy kurs) · Akademik ta'til · Akademik mobillik.
   **Ustunlar:** Intizomiy chora 120 · Chetlatilgan 112 · Qoldirilgan 112 · Akademik ta'til 120 · Akademik mobillik 120 (1280: yashirin). Standart sort `-status.expelled`.
   **Diqqat:** UX.md jadvalida "Chetlatilgan/qoldirilgan" bitta ustun — **ajratiladi** (metric_defs allaqachon alohida: `status.expelled`, `status.dropped`).
4) **Drill-down:** katak → drawer (Talaba · Guruh · Holat · Sana · Buyruq № (bo'lsa)).
5) **Holat:** HEMIS'da intizomiy chora kodi yo'q bo'lsa ustun sarlavhasida ⓘ "Manba: ERP profilaktika qaydlari".
6) **Matnlar:** "Chetlatilgan (o'quv yilida)" · "Akademik ta'tilda" · "Akademik mobillik (boshqa OTMda)".
7) **AC:**
   - AC-MON-SS-01 Given talaba sentyabrda biriktirilgan, noyabrda chetlatilgan, Then shu tyutorning "Chetlatilgan" ustunida 1.
   - AC-MON-SS-02 Given chetlatilgan va qoldirilgan alohida ustunlar, Then ularning yig'indisi bitta ustunga birlashtirilmagan.
   - AC-MON-SS-03 Given katak 3, When bosiladi, Then drawer 3 qator sana bilan.
   - AC-MON-SS-04 Given `year=2025`, Then o'tgan o'quv yili ma'lumoti (snapshot mavjud bo'lsa) yoki "Bu o'quv yili uchun tarix yo'q".
   - AC-MON-SS-05 Given scope, Then boshqa fakultetga ko'chgan talaba eski tyutorida tarix sifatida, yangi fakultet foydalanuvchisiga eski tyutor ko'rinmaydi.
8) **Farq:** chetlatilganlar tarixdan yo'qolmaydi (tyutor.hemis.uz'da faol bo'lmagan talaba tyutordan "tushib qolib", ko'rsatkich yaxshi ko'rinardi).

### 4.7 Ijtimoiy himoya `/monitoring/social`
1) **Savol:** "Qaysi tyutorda ijtimoiy himoyaga muhtoj talabalar ko'p (alohida e'tibor kerak)?"
2) **Manba:** `students.social_category_code` (HEMIS), `student_profile_ext.orphan_status, disability_group` (Excel/tyutor). Ikki manba farq qilsa — HEMIS ustun, ERP belgisi "qo'shimcha" (`⚑ ERP`).
3) **Kartalar:** Yetim (chin/yarim) · Nogironligi bor · Ota-ona qaramog'isiz · Harbiy xizmatchi farzandi · Ijtimoiy himoya reyestrida.
   **Ustunlar:** Yetim 88 · Nogironligi bor 120 · Ota-ona qaramog'isiz 152 · Harbiy xizmatchi farzandi 168 (1280: yashirin) · Reyestrda 112. Standart sort `fullName` (bu "yomon/yaxshi" ko'rsatkich emas — reyting qilinmaydi, zone rangi yo'q).
4) **Drill-down:** **faqat `students.read_sensitive`** → drawer (Talaba · Guruh · Toifa · Manba) + audit `student.social.view`; boshqalarga katak oddiy matn, kursor emas, tooltip "Ro'yxatni ko'rish huquqi yo'q". Kichik son maxfiyligi §1.2 (`<3`).
5) **Holat:** Excel belgilari to'ldirilmagan tyutorlar → ⓘ "ERP belgilari {k}/{n} tyutorda to'ldirilgan".
6) **Matnlar:** "Ijtimoiy himoyaga muhtoj talabalar" · "Ro'yxatni ko'rish jurnalga yoziladi" · "<3 (maxfiylik)".
7) **AC:**
   - AC-MON-SO-01 Given leadership, Then katak bosilmaydi, qiymat 1–2 bo'lsa "<3".
   - AC-MON-SO-02 Given dean, When katak bosiladi, Then drawer ochiladi va audit yozuvi bor.
   - AC-MON-SO-03 Given tab, Then zone ranglari va "eng yomon" saralash yo'q (standart F.I.O).
   - AC-MON-SO-04 Given CSV (leadership), Then qiymatlar "<3" bilan, talaba ro'yxati yo'q.
   - AC-MON-SO-05 Given HEMIS "yetim emas", ERP "yarim yetim", Then HEMIS qiymati + "⚑ ERP: yarim yetim" belgisi.
8) **Farq:** sezgir ma'lumot ruxsat + audit + kichik son maskasi bilan; "reyting" qilinmaydi (stigma yo'q).

### 4.8 Kontrakt to'lovi `/monitoring/contract`
1) **Savol:** "Qaysi tyutor talabalarida kontrakt qarzi katta?"
2) **Manba:** `contract-list` (04:10) → snapshot `contract.*`. **DQ-01:** bucketlar `unpaid (=0)`, `(0;25)`, `[25;50)`, `[50;75)`, `[75;100)`, `100` — kesishmaydi, yig'indi = `contract.total`. To'lov % = to'langan / shartnoma summasi (o'quv yili). `paid_pct` (jami) = Σto'langan / Σsumma (summa bo'yicha, talaba o'rtachasi emas).
3) **Kartalar:** Kontraktdagilar · To'lamagan (0%) · 50% dan kam · To'liq to'laganlar · O'rtacha to'lov darajasi `%`.
   **Ustunlar:** Kontraktdagilar 120 · To'lamagan 104 · 0–25% 88 · 25–50% 88 · 50–75% 88 · 75–100% 88 · 100% 88 · To'lov darajasi % (zone contract) 120 · ⚠. Ustun sarlavhalari **yarim ochiq oraliqni** ko'rsatadi ("25–49%"). 1280: bucketlar 5 ta 72 px; 390: faqat Kontraktdagilar + To'lov darajasi. Standart sort `-contract.unpaid`.
4) **Drill-down:** bucket katagi → drawer (Talaba · Guruh · Summa · To'langan · %) — summa faqat `read_sensitive` (moliyaviy shaxsiy ma'lumot), boshqalarga faqat `%`.
5) **Holat:** DQ-01 buzilsa qatorda ⚠ "Bo'limlar yig'indisi 21 > kontraktdagilar 18" + jami qatorida ham; grant talabasi tyutorda yo'q → qator "Kontrakt talabasi yo'q" (`—`).
6) **Matnlar:** "To'lov darajasi — to'langan summa / shartnoma summasi" · "To'lamagan (0%)" · "Bo'limlar yig'indisi kontraktdagilar sonidan farq qiladi — ma'lumot tekshirilmoqda".
7) **AC:**
   - AC-MON-CT-01 Given har qator, Then Σbucket = Kontraktdagilar (e2e hisoblaydi); seed'dagi ataylab buzilgan qatorda ⚠.
   - AC-MON-CT-02 Given talaba 25,0% to'lagan, Then "25–49%" bucketida (yarim ochiq).
   - AC-MON-CT-03 Given 0% talaba, Then "To'lamagan" da, "0–25%" da emas.
   - AC-MON-CT-04 Given leadership drawer, Then summa ustunlari yo'q, faqat %.
   - AC-MON-CT-05 Given jami To'lov darajasi, Then summa bo'yicha og'irlangan.
8) **Farq:** BRIEF "kontrakt bo'linmalari yig'indisi > jami" — bizda kesishmaydigan bucketlar + invariant + ochiq ogohlantirish.

### 4.9 Home Visit `/monitoring/visits`
1) **Savol:** "Qaysi tyutor talabalariga uyga tashrif qilmayapti?" (656 1.1 va chegaraviy talab > 10% bilan bevosita bog'liq).
2) **Manba:** ERP `visits` (asosiy, real vaqt) + `source=hemis` (tutor JWT sinxron), dublikat birlashtirish `hemis_visit_id`. **DQ-09** yagona funksiya: qamrov = davrda ≥ 1 tashrif qilingan noyob faol talabalar / biriktirilgan faol talabalar; `kind=online` hisoblanmaydi. "Oylik" = joriy oy; qamrov davri — o'quv yili boshidan (UI'da `Davr: [O'quv yili ▾ | Joriy oy | KPI davri]` segment).
3) **Kartalar:** Oylik tashriflar · Qamrov `%` (`9 870/12 480`) · Tashrif etilmagan talabalar · Qizil zonadagi tyutorlar (< 50%) · Chegaraviy xavf (≤ 10%) danger.
   **Ustunlar:** Oylik tashrif 112 · Talabaga o'rtacha 120 (`1,4`) · Qamrov % (zone coverage + `111/132`) 152 · Tashrif etilmagan 140 · Oxirgi tashrif sanasi 120 (1280: yashirin) · ⚠ (`visit_burst`, joylashuvsiz > 30%). Standart sort `visits.coverage_pct` ASC (eng past qamrov tepada).
4) **Drill-down:** "Tashrif etilmagan" → `/visits?view=by-tutor&tutorPanel=<id>` emas — drawer shu sahifada (`GET /visits/by-tutor/:tutorId/not-visited`, mavjud) + [Tashriflar sahifasida ochish]; qamrov katagi → tyutor tashriflari ro'yxati.
5) **Holat:** ≤ 10% → danger pill "Chegaraviy talab xavfi (KPI)" (656 aktiv bo'lsa); tashriflar 0 va biriktirilgan 0 → `—`.
6) **Matnlar:** "Tashrif qamrovi — kamida bir marta tashrif qilingan talabalar ulushi (onlayn hisoblanmaydi)" · "Chegaraviy talab: qamrov 10% dan yuqori bo'lishi kerak" · "Joylashuvsiz tashriflar: {pct}%".
7) **AC:**
   - AC-MON-HV-01 Given tyutor 111/132, Then qamrov "84% · 111/132" va `/me`, `/visits`, KPI 1.1 da ham 84% (DQ-09, e2e 4 joyni tekshiradi).
   - AC-MON-HV-02 Given onlayn tashrif, Then qamrovga qo'shilmaydi, oylik tashriflar sonida alohida ko'rsatiladi ("shundan onlayn 3").
   - AC-MON-HV-03 Given qamrov 8%, Then danger pill va karta "Chegaraviy xavf" ga kiradi.
   - AC-MON-HV-04 Given bir daqiqada 12 tashrif, Then ⚠ `visit_burst`.
   - AC-MON-HV-05 Given "Tashrif etilmagan 21", When bosiladi, Then drawer 21 talaba.
   - AC-MON-HV-06 Given standart tartib, Then eng past qamrov birinchi.
8) **Farq:** qamrov ta'rifi KPI bilan bir xil; chegaraviy talab xavfi oldindan ko'rinadi (tyutor davr oxirida "qoniqarsiz" bo'lib qolmaydi); burst/joylashuvsiz tashrif signallari.

---
## 5. Namunalardan nima olindi va nima yaxshilandi (yig'ma)

| BRIEF anomaliyasi / namuna xatosi | Qayerda uchraydi | Bizda oldini olish (mexanizm) | Tekshiruv |
|---|---|---|---|
| Bitta tyutorga 260 talaba / 57 guruh (me'yor 150) | Dashboard yuklama, Monitoring Talabalar, Tyutor KPI (koef) | DQ-03: yuklama ta'rifi (faol, noyob); `tutor_overload` + "> 180 yoki > 15 guruh — biriktirish xatosi ehtimoli"; kartada median; ⚠ tooltip va guruhlar sahifasiga havola; KPI `load_coef` davr ochilganda `kpi_participants` da qotiriladi | AC-MON-ST-01, AC-OV (yuklama) |
| Kontrakt bo'linmalari yig'indisi > jami | Dashboard kontrakt grafigi, Monitoring Kontrakt | DQ-01: 6 ta kesishmaydigan yarim ochiq bucket; yig'indi invarianti servisda; buzilsa ochiq warning + `sum_mismatch` | AC-OV-02, AC-MON-CT-01..03 |
| Davomat kunlik 88,5% vs oylik 40,4% | Monitoring Davomat, KPI 2.1 | DQ-04: bitta formula (dars soati), o'quv kuni semantikasi, maxraj ≥ 30 soat, `attendance_gap` > 25 p.p. | AC-MON-AT-01..06 |
| KPI tabida demo ma'lumot (3 tyutor) | Dashboard Tyutor KPI | DQ-06 banner `n/total`, n < 10 da o'rtacha yo'q; DQ-07 fixture faqat dev + har joyda "Demo ma'lumot" | AC-KPI-04, AC-OV-08 |
| Reyting JAMI bo'yicha saralanmagan (kpi-nsuni) | Tyutor KPI, Reyting, Ijtimoiy, Risk | DQ-08: qulflangan deterministik tartib + tie-breaker + "1=" o'rin; boshqa saralashda sariq chip | AC-KPI-01/02, AC-RAT-05 |
| Davr sanalari teskari/ustma-ust (kpi-nsuni) | KPI davr tanlagichi | DB CHECK + EXCLUDE (ARCH §6 #38); bu sahifalarda davr tanlagichi faqat valid davrlarni ko'rsatadi | F3 testlari |
| "AI" yorlig'i qoidaga asoslangan ko'rsatkichda (Risk AI, Reyting AI) | Risk, Reyting | "AI" faqat matnli xulosada; Risk formulasi ochiq popover | AC-RISK-05 |
| Kontakt PII hammaga ochiq (Reyting kartasi) | Reyting drawer | `read_sensitive` + maska + audit | AC-RAT-03/04 |
| Bir xil ko'rsatkich sahifalarda turlicha | Tashrif qamrovi | DQ-09 yagona funksiya | AC-OV-04, AC-MON-HV-01 |
| Token yo'q tyutor "0" bo'lib ko'rinadi | Tasks, Logins, Social | `—` + qamrov `k/n`; null har doim oxirida | AC-MON-TS-01..04 |

Olingan (saqlangan) yaxshi naqshlar: kartalar qatori → grafiklar → jadval; o'ng drawer tahlil paneli; "Hisob:" izohi; chegaraviy talablar ro'yxati; 9 tab tyutor kesimida; AI xulosa kartasi; chip filtrlar; tab tartibi (monitoring) rahbariyat odatiga mos.

---

## 6. Hozirgi holat → kerak (kod bilan farq, 2026-12-11 holatiga)

Egasi ARCH §3.1/D-34 bo'yicha. "Blok" — sahifa ishlashiga to'sqinlik qiladi.

| # | Hozirgi holat (fayl) | Kerak | Egasi | Daraja |
|---|---|---|---|---|
| G-01 | Dashboard UI sintetik fixture'dan o'qiydi: `src/components/dashboard/load.server.ts` `DATA_SOURCE = "fixture"`, `data.server.ts` `dataset()`; backend `getDashboardOverview` (`src/server/monitoring/dashboard.ts`) va `GET /api/v1/dashboard/overview` **mavjud, lekin UI ulanmagan** | Loader → servis chaqiruvi; fixture faqat `NODE_ENV=development && ALLOW_FIXTURE_DATA=1` (Q-3, DQ-07); fixture holatida har sahifada "Demo ma'lumot" (hozir bor — saqlansin) | F2 + B3 | Blok |
| G-02 | `/monitoring/*` UI sahifasi **yo'q** (`src/app/(app)/monitoring` mavjud emas), lekin sidebar (`src/components/shell/nav.ts:50`) va Overview kartalari (`Overview.tsx`: `/monitoring/students`, `/monitoring/status`, `/monitoring/attendance`) unga havola beradi → 404 | §4 bo'yicha sahifa; vaqtincha (sahifa tayyor bo'lguncha) havolalar yashirilsin — o'lik havola taqiq | F2 | Blok |
| G-03 | Dashboard 4 tab (risk, social, rating, tutor-kpi) — "Sprint 2/3" placeholder (`DashboardView.tsx` `TAB_SPRINT`) | §3.2–3.5; API `/dashboard/{risk,social,rating,tutor-kpi}` (B3, D-44) | F2 + B3 | Yuqori |
| G-04 | `getDashboardOverview` filtr qabul qilmaydi (route `searchParams` o'qimaydi), davomat/kontrakt/hudud/kurs/dinamika/ijtimoiy faollik bloklari yo'q, `meta.sources/warnings` yo'q | §3.1 2) shartnomasi; `filter[facultyId,level,educationForm,paymentForm,educationYear]` | B3 | Yuqori |
| G-05 | `metrics:build`, `risk:score`, `anomaly:check`, `ai:summary` job'lari yo'q — `src/server/jobs/handlers.ts` `registerAll()` bo'sh | Bular bo'lmasa monitoring jadvallari bo'sh, risk 0, anomaliyalar yo'q. B1 `metrics:build` (snapshot) + B3 risk/anomaly — Sprint 1 bloklovchisi | B1, B3 | Blok |
| G-06 | Monitoring ustunlari `metric_defs.key` bo'yicha **alfavit** tartibda (`service.ts monitoringColumns` `orderBy(asc(metricDefs.key))`) → Talabalar tabida "Uyda" birinchi, "Jami" oxirgi | `metric_defs.sort_order` (+seed) yoki §4.x jadvalidagi tartib | B1 + B3 | Yuqori |
| G-07 | Fakultet scope'ida monitoring `totals = {}` (yashiriladi) | Scope jami — surat/maxraj yig'indisidan (§4.R.2) | B3 | O'rta |
| G-08 | Monitoring `asOf` — barcha tyutorlar bo'yicha global `max(snapshot_date)`; o'sha sanada snapshot'i yo'q tyutor bo'sh ko'rinadi, qator sanasi yo'q | Har qator `snapshotDate`; `?date=`; `prevDate` + delta | B3 | O'rta |
| G-09 | Backend tashrif qamrovi `onlayn` tashriflarni ham sanaydi (`dashboard.ts` `exists (select 1 from visits v …)` — `kind` sharti yo'q) — NORMATIVE §3 1.1 ga zid | `kind <> 'online'`; yagona `visitCoverage()` (DQ-09) — dashboard, monitoring, `/visits`, KPI | B3 | Yuqori (KPI ga ta'sir) |
| G-10 | Backend risk agregati `innerJoin student_risk_scores` — jadval bo'sh bo'lsa `0` qaytaradi | `null` + `meta.sources risk: never` → UI "Hisoblanmagan" (Q-4) | B3 | O'rta |
| G-11 | "Chetlatilgan" kartasi = `studs.length − active.length` (`data.server.ts`) — HEMIS'da faol bo'lmagan **har qanday** talaba (ko'chgan, bitirgan) | Holat kodi bo'yicha (`status.expelled`), o'quv yili ichida; karta "Xavf guruhida" bilan almashtiriladi (§3.1) | F2 + B3 | O'rta |
| G-12 | Yuklama: fixture o'rtachasi 0 talabali tyutorlarni chiqaradi, backend esa barcha aktiv tyutorlarni oladi — ikki manba turlicha; me'yor `norm: 150` qattiq yozilgan | Ta'rif DQ-03; me'yor `tutors.norm_min/max`; median qo'shiladi | F2 + B3 | O'rta |
| G-13 | Kontrakt bucketlari fixture'da aniq tenglik (`contractPaid === 0/25/50/75/100`) — oraliq qiymatlar tushib qoladi, `sumMismatch` sun'iy | DQ-01 yarim ochiq bucketlar; `metric_defs` `contract.paid_lt25` = (0;25), `unpaid` = 0 — seed izohiga yozilsin | F2 + B1 | O'rta |
| G-14 | `homePathFor` (`nav.ts:151`): rolsiz active foydalanuvchi → `/dashboard/overview` → `/me` → "Sizga hali guruh biriktirilmagan" (noto'g'ri xabar) | `/no-access` (§2) | F1/F2 | Past |
| G-15 | `/me` KPI kartasida "Yakuniy" nishoni `tone="warning"` (`me/page.tsx`) | `final` → success, `provisional` → warning (UX §3.7, D-46) | F2 | Past |
| G-16 | Scope'dan tashqari `?faculty=` (ko'p fakultetli, qulflanmagan scope) → bo'sh natija va "HEMIS ma'lumoti hali yuklanmagan" (noto'g'ri holat) | Filtr e'tiborsiz + chip (§1.1) | F2 | O'rta |
| G-17 | Filtrlar faqat `faculty`, `course`; tab almashganda faqat shular saqlanadi | §1.1 to'liq lug'at; `src/components/dashboard/query.ts` yagona parser | F2 | O'rta |
| G-18 | Vaqtinchalik grafiklar (`src/components/dashboard/charts.tsx` "VAQTINCHALIK") — F1 `ChartCard`, `Donut`, `BarChart`, `Legend` (`src/components/ui/*`) allaqachon bor; "Jadval ko'rinishi" va grafik CSV yo'q | F1 komponentlariga ko'chirish; §3.1 grafik turi tanlovi | F2 | O'rta |
| G-19 | Zone chegaralari UI'da qattiq (`ui/zone.ts ZONE_DEFAULTS`), `GET /settings/risk-rules` ishlatilmaydi; shakli backend `DEFAULT_ZONES` dan farq qiladi (`tutorLoad.warn [100,180]` vs `load {min,max}`) | UI zone'larni API'dan oladi (D-51), bitta shakl | F2 + B3 | O'rta |
| G-20 | Dashboard `loading.tsx` — umumiy `ListPageSkeleton` (4 karta + jadval), real layout 6 karta + grafiklar → CLS | Tabga xos skelet (§1.6) | F2 | Past |
| G-21 | Tyutor KPI drawer `src/components/kpi/api.server.ts` — mock (`KPI_MOCK_CASES`), `/api/v1/kpi/results` yo'q | B3 natijalar API; mock faqat dev | F3 + B3 | Yuqori (Sprint 2) |
| G-22 | AI xulosa: endpoint, job, `AiSummaryCard` ishlatilishi yo'q | §4.0; flag o'chiq standart → "Asosiy signallar" fallback birinchi navbatda (anomalies kerak — G-05) | B3 + F2 | O'rta |
| G-23 | Raqam formati: kod `uz-UZ` (vergul `79,72`), UX §3.1 "79.72 (nuqta)" | §1.5: UI vergul, eksport nuqta; UX tuzatish T-01 | D2 | Past |
| G-24 | Tab tartibi UX: Umumiy · Risk · Ijtimoiy · Reyting · Tyutor KPI | Taklif §3.0.1 (Tyutor KPI 2-o'rinda) — Q qarori | Q | Past |

---

## 7. E2E test stsenariylari (Playwright) va test ma'lumoti

**Egasi:** E1 (ishga tushganda), hozircha Q; fayllar `tests/e2e/**`. **Server:** mavjud dev server `http://127.0.0.1:3200` (yangi ochilmaydi; `reuseExistingServer`). HEMIS — mock (`tests/mocks`), real so'rov yo'q.

**Deterministik seed `e2e`** (`tests/fixtures/e2e/*.json`, B1 seed skripti bilan, idempotent): 3 fakultet (Tarix, Fizika, Filologiya), 12 tyutor, 1 500 talaba va ataylab kiritilgan anomaliyalar:
- T-OVER: 260 talaba / 57 guruh (DQ-03); T-ZERO: 0 talaba; T-GAP: kunlik 88,5% / oylik 40,4% (maxraj ≥ 30); T-SUM: kontrakt bucketlari yig'indisi 21 > 18; T-LOW-COV: qamrov 8%; T-ONLINE: faqat onlayn tashriflar; T-NOTOKEN ×8 (tutor JWT yo'q); 3 tyutorda KPI natija (DQ-06); 2 tyutor teng total; GPA 4,50 / 2,40 chegaraviy talabalar; risk: 1 Kritik (3 signal), 1 "ma'lumot yo'q" davomat.
- Foydalanuvchilar (local login, faqat test): `admin`, `leader`, `dean.tarix`, `inspector.fizika`, `commission.tarix`, `tutor.t-over`, `noroles`.

| Fayl | Stsenariy | AC |
|---|---|---|
| `home.spec.ts` | 7 foydalanuvchi bilan `/` → kutilgan manzil; `?next=//evil` | AC-HOME-01..06 |
| `dashboard-overview.spec.ts` | kartalar sonlari seed'dan hisoblangan kutilgan qiymatlarga teng; ♀+♂=jami; kontrakt warning; karta → `/visits` son tengligi; filtr F5'dan keyin saqlanadi; dekan boshqa fakultet chipi | AC-OV-01..07 |
| `dashboard-tutor-kpi.spec.ts` | teng total tartibi; sort chip va qaytarish; forced toifa; DQ-06 banner; drawer URL/fokus/Esc; dekan 404 drawer | AC-KPI-01..07 |
| `dashboard-social.spec.ts` | qamrov maxraji token bo'yicha; passiv ustun → filtr soni; profil URL | AC-SOC-01..06 |
| `dashboard-rating.spec.ts` | 4,50 → A'lo; kontakt leadership'da yo'q, dean'da audit; CSV'da kontakt ustunlari yo'q | AC-RAT-01..06 |
| `dashboard-risk.spec.ts` | Kritik qator; chip AND/OR; "AI" so'zi yo'q; inspektor scope | AC-RISK-01..07 |
| `monitoring-frame.spec.ts` | 9 tab mavjud va havola orqali ochiladi; noma'lum tab redirect; ustun tartibi spetsifikatsiyadagidek; jami qatori = qatorlar yig'indisi (scope); mobil 390 sticky F.I.O | §4.R |
| `monitoring-tabs.spec.ts` | har tab uchun AC-MON-* (parametrlangan) | AC-MON-ST/LG/TS/AC/AT/SS/SO/CT/HV |
| `monitoring-ai.spec.ts` | flag o'chiq → signallar; flag yoqilgan + mock provayder → grounding; rate-limit | AC-AI-01..06 |
| `consistency.spec.ts` | **DQ-09**: T-LOW-COV qamrovi `/dashboard/overview`, `/monitoring/visits`, `/visits`, `/me` (tyutor), KPI drawer 1.1 da bir xil | DQ-09 |
| `a11y.spec.ts` | axe-core har sahifa/tab (yorug' + qorong'i): 0 serious/critical; faqat klaviatura bilan drill-down (karta → ro'yxat → kartochka) | Q-9 |
| `perf.spec.ts` | 15 000 talaba seed (alohida `perf` seed) — server render p95, LCP | Q-8 |
| `no-hemis.spec.ts` | barcha sahifalar render paytida HEMIS mock'ga 0 so'rov | Q-10 |

Integratsiya (vitest + PGlite, B3): DQ-01..DQ-09 invariantlari, scope (`dean` → boshqa fakultet 404, totals faqat scope), `null` vs `0`, tartib property testi (Q-5), AI payload PII regex.

---

## 8. Yangi savollar (javobgacha standart qiymat ishlatiladi)

> Bu fayl QUESTIONS.md'ni tahrirlamaydi; Q ko'chirishi uchun ro'yxat.

| ID | Savol | Standart | Kimga |
|---|---|---|---|
| S-01 | Baholovchi (komissiya/inspektor) bosh sahifasi navbatmi (navbat > 0 bo'lsa)? | ha, `/kpi/review` | Q, F1 |
| S-02 | Dashboard tab tartibi: Tyutor KPI 2-o'ringa ko'chirilsinmi? | UX tartibi saqlanadi, Q qaror qilguncha | Q, D2 |
| S-03 | HEMIS GPA shkalasi 5 ballikmi va talabalar reytingi toifalari (A'lo ≥ 4,50, Yaxshi ≥ 3,50, Qoniqarli ≥ 2,40)? | shu qiymatlar, `app_settings.rating.gpa_bands` | B3, N1 |
| S-04 | Sport razryadi qayerdan (HEMIS'da maydon yo'q)? `student_profile_ext.sport_rank` qo'shilsinmi? | qo'shiladi, tyutor/Excel kiritadi | B1 |
| S-05 | Ijtimoiy faollik indeksi formulasi (§3.3) qabulmi? | §3.3 formula, sozlanadigan | B3, N1 |
| S-06 | Kichik son maxfiyligi (`<3`) ijtimoiy himoya uchun qabulmi? | ha, `read_sensitive` bo'lmaganlar uchun | S1 |
| S-07 | Monitoring "Talaba holati" — intizomiy chora manbasi HEMIS'da bormi? | yo'q deb faraz → ERP profilaktika qaydlari | B2 |
| S-08 | System Task zone chegaralari (≥ 90 / 60–89 / < 60) | shu, `app_settings.monitoring.zones.tasks` | B3 |
| S-09 | Davomat kunlik/oylik — HEMIS `attendance-stat` dars soati bo'yicha qaytaradimi yoki kun bo'yicha? (DQ-04 uchun hal qiluvchi) | dars soati; integratsiya testida tekshiriladi | B2, B1 |

---

## 9. UX.md / ARCHITECTURE.md'ga tuzatish takliflari (egasi tahrirlaydi)

| ID | Hujjat | Taklif |
|---|---|---|
| T-01 | UX §3.1 | "ball `79.72` (nuqta)" → "UI `79,72` (`uz-UZ`), eksport `79.72`" |
| T-02 | UX §4.5 jadval, 6-qator | "Chetlatilgan/qoldirilgan" → ikki alohida ustun (metric_defs allaqachon alohida) |
| T-03 | UX §4.5 jadval, 1-qator | "Boshqa/ko'rsatilmagan" ustuni (yig'indi yopilishi uchun) |
| T-04 | UX §4.2.1 | "Chetlatilgan" kartasi → "Xavf guruhida"; yuklama kartasida median |
| T-05 | UX §4.2.4 | "Reyting" bandlari va formulasi (§3.4) |
| T-06 | ARCH §6 #24 `metric_defs` | `sort_order int` ustuni |
| T-07 | ARCH §9.1 | ro'yxat javobi `meta.sources[]`, `meta.warnings[]`, `meta.coverage` |
| T-08 | ARCH §11.1 | yangi signal: tyutor guruhlari > 15 yoki talabalar > 180 — "biriktirish xatosi ehtimoli" (high); `attendance_gap` uchun maxraj ≥ 30 soat sharti |
| T-09 | ARCH §11 `ai:summary` | grounding (raqam tekshiruvi) va scope'ga xos xulosa talabi |
| T-10 | UX §1.2 / §2 | baholovchi bosh sahifasi (S-01), `/no-access` sahifasi |
