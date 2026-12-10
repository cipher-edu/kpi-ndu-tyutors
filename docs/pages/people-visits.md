# Sahifa spetsifikatsiyasi — Odamlar va tashriflar (P1–P8)

> Muallif: Product Design + PM (UX lead), 2026-12-11. Holat: **taklif → Q qabul qiladi**.
> Doira: Tyutorlar ro'yxati, tyutor kartochkasi (barcha tablar), talaba kartochkasi, tashriflar (ro'yxat, yaratish — geolokatsiya, foto, akt),
> arizalar, tyutor shaxsiy kabineti (`/me/*`), bildirishnomalar.
> Asos: `docs/reference/BRIEF.md`, `docs/ARCHITECTURE.md` (§5 RBAC, §6 jadvallar, §9 API, §10 sinxron, §11.1 anomaliyalar), `docs/API.md`,
> `docs/UX.md` (§1, §3, §4.3–4.8, §4.1.4), `docs/DESIGN.md`, `docs/kpi/NORMATIVE-SPEC.md`, `docs/board/DECISIONS.md` (D-01…D-68), `docs/board/QUESTIONS.md`.
> Ziddiyat bo'lsa: DECISIONS > ARCHITECTURE > UX/DESIGN > shu hujjat. Shu hujjatdagi **yangi** talablar `[YANGI]` belgisi bilan — Q qarorisiz kodga majburiy emas,
> lekin standart sifatida shu qiymatlar bilan ishlanadi (QUESTIONS uslubida).
> **Muhit:** hamma narsa local — `http://127.0.0.1:3200` (prod domen Q-01 bo'yicha chetda). Brauzerda `localhost` emas, `127.0.0.1`.

---

## 0. Umumiy qoidalar (barcha P-sahifalar uchun majburiy)

### 0.1 "Google bar" — o'lchanadigan sifat byudjetlari
| Ko'rsatkich | Chegara | Qanday o'lchanadi |
|---|---|---|
| LCP (laptop, local, demo seed 12 500 talaba / 214 tyutor) | ≤ 1.8 s (DoD ≤ 2.5 s) | Playwright `performance` + Lighthouse CI local |
| INP (filtr, saralash, tab almashish) | ≤ 200 ms | Web Vitals hisobot (`console` emas, `/api/v1/telemetry` YO'Q — faqat dev overlay) |
| CLS | ≤ 0.05 | skelet o'lchamlari yakuniy kartalar bilan bir xil |
| Server javobi (ro'yxat, 50 qator) | p95 ≤ 250 ms, p99 ≤ 600 ms | `X-Response-Time` log, vitest integratsiya (PGlite) |
| Client JS (ro'yxat sahifasi, gzip) | ≤ 90 KB route-specific | `next build` chiqishi |
| Jadval qatori soni DOM'da | ≤ 200 (sahifalash), >200 — virtualizatsiya | |
| Skelet | 300 ms dan oldin ko'rsatilmaydi; 10 s dan keyin "Sekin yuklanmoqda…" matni | |
| A11y | axe-core 0 xato (serious/critical), to'liq klaviatura yo'li | Playwright + `@axe-core/playwright` (paket bor bo'lsa; yo'q bo'lsa — qo'lda checklist, npm install TAQIQ) |

### 0.2 Haqiqiylik tamoyillari (BRIEF anomaliyalariga javob — kompromissiz)
1. **`null` ≠ `0`.** Ma'lumot yo'q — `—` + tooltip sababi bilan ("Tyutor tokeni yo'q", "Sinxron hali bo'lmagan"). Hech qachon 0 sifatida ko'rsatilmaydi, yig'indiga kirmaydi, saralashda oxirida.
2. **Har foiz — sur'at/maxraj bilan.** `84% (111/132)`; tooltip'da ta'rif va davr oynasi. Maxraji noma'lum foiz ko'rsatilmaydi (88.5% vs 40.4% muammosi).
3. **Har raqam — manba va vaqt bilan.** Sahifa sarlavhasida `Ma'lumot: HEMIS · bugun 09:10` (+ zarur bo'lsa ikkinchi manba "Tashriflar: jonli").
4. **Bo'linmalar yig'indisi = jami** (yoki "Ma'lumot yo'q" bo'lagi bilan to'ldiriladi). Bo'linmalar bitta talaba to'plamidan `CASE` bilan hisoblanadi; buzilsa `sum_mismatch` ogohlantirishi grafik ostida.
5. **Demo ma'lumot `(app)` yo'llarida YO'Q.** Sintetik fixture faqat `/dev/*` va testlarda. Production'da ham, local'da ham `/(app)/**` sahifasi fixture ko'rsatsa — bu bug (§9 F-01).
6. **Reyting/tartib deterministik.** Har saralashda yakuniy tie-break `fullName ASC, id ASC`; KPI tartibi qulflangan (`total DESC, A DESC, rawA DESC, full_name`).
7. **Me'yor va chegaralar** (`norm_min 120`, `norm_max 150`, zone'lar) — faqat `GET /settings/risk-rules` dan; UI'da `150` literal yo'q.

### 0.3 URL holati — kanonik query kalitlari (barcha sahifalarda bir xil nom)
| Kalit | Qiymat | Izoh |
|---|---|---|
| `faculty` | uuid (vergul bilan bir nechta) | dekan — qulflangan, URL'dagi boshqa qiymat e'tiborsiz (server) |
| `course` | `1..6` | |
| `group` | uuid | |
| `tutor` | uuid | ro'yxatda filtr; `/visits` da drawer |
| `period` | `month`, `30d`, `90d`, `semester`, `year` (standart), `kpi:<periodId>`, `custom` | `custom` → `from`, `to` (`YYYY-MM-DD`, Asia/Tashkent) |
| `q` | matn ≤ 100 | 300 ms debounce, `replace` (tarixni to'ldirmaydi) |
| `sort` | `-field,field2` | whitelist; noto'g'ri → standart (400 emas, UI'da) |
| `page`, `size` | `size ∈ {50,100,200}` | filtr o'zgarsa `page` o'chadi |
| `view`, `tab` | sahifa bo'yicha | standart qiymat URL'ga yozilmaydi |
| drawer | `tutor`, `visit`, `student`, `app` | `Esc`/orqaga — yopadi |

UI kalitlari loader ichida API kalitlariga o'giriladi (`faculty` → `filter[facultyId]`, `period` → `from/to`). Filtr o'zgarishi `router.replace`, tab/drawer — `push`.

### 0.4 Umumiy holatlar (UX §3.2 ga qo'shimcha)
| Holat | Qoida |
|---|---|
| Eskirgan ma'lumot | `students` sinxroni: kunduz (07–21) > 6 soat → warning nishon; > 48 soat → `stale_sync` banner (danger). Davomat/GPA (tungi): > 30 soat → warning. Tutor JWT manbali ustunlar: tyutor bo'yicha `synced_at`, > 72 soat → katakda soat belgisi |
| Davr yopiq | KPI davri `closed`: tashrifni o'sha davr sanasiga yozish mumkin, lekin "Bu tashrif yopilgan davrga kiradi — KPI natijasini o'zgartirmaydi" ogohlantirishi; KPI tablari "Yakuniy" |
| Ruxsat yo'q | sahifa — 403 to'liq ekran; obyekt scope tashqarisi — 404 (mavjudligini oshkor qilmaydi) |
| Funksiya o'chiq | tugma ko'rinmaydi; to'g'ridan-to'g'ri URL — info panel |
| Offline | toast "Internet aloqasi yo'q"; tashrif formasi qoralamasi saqlanadi (§P5) |

### 0.5 Eksport (D-54 bo'yicha v1)
- **CSV** (UTF-8 BOM, `;` ajratgich — Excel uz-UZ lokalida to'g'ri ochilishi uchun `[YANGI]`), ≤ 2 000 qator — darhol `?format=csv`; ko'p bo'lsa — "Filtrni toraytiring yoki hisobot buyurtma qiling" (async Sprint 3).
- **Excel** = shu CSV (v1). Haqiqiy XLSX — Sprint 3, direktor ruxsati bilan.
- **PDF** = bosmaga moslangan HTML (`@media print`), brauzer "PDF sifatida saqlash".
- Fayl nomi: `<sahifa>_<filtr-qisqa>_<YYYY-MM-DD>.csv` (masalan `tashriflar_tyutor-kesimida_2026-12-11.csv`). Birinchi qator — sarlavha; oxirgi izoh qatori YO'Q (mashina o'qiydi); ustunlar o'zbekcha.
- Sezgir ustunlar faqat `students.read_sensitive` + alohida checkbox "Kontaktlarni qo'shish" + audit `export.sensitive`. Rate-limit 20/soat (ARCH §12).
- Har eksport audit'ga: `export.<page>` (filtr, qator soni; PII'siz).

### 0.6 Klaviatura (UX §3.6 + shu doira)
`/` qidiruv · `J/K` qator · `Enter` ochish · `Esc` yopish · `[` sidebar · `?` yordam · `N` — Yangi tashrif (faqat tyutor) `[YANGI]` · `X` — qatorni tanlash (bulk bo'lgan jadvallarda) `[YANGI]` · `⌘K` → "Yangi tashrif", "Talaba: <ism>", "Tyutor: <ism>".
Matn maydonida fokus bo'lsa bitta harfli tugmalar ishlamaydi.

### 0.7 Grafiklar tanlovi qoidasi
Donut faqat ≤ 4 bo'lak va "qism/butun" savoli uchun; 5+ kategoriya — gorizontal bar (uzunlik solishtirish aniqroq). Trend — line (≥ 6 nuqta) yoki bar (< 6). Taqsimot/outlier — histogramma (me'yor zonasi soya bilan). Har grafikda "Jadval ko'rinishi" (a11y muqobil) va CSV.

---

## P1. Tyutorlar ro'yxati — `/tutors`

### 1) URL, maqsad, rollar
- **URL:** `/tutors?faculty&risk&load&kpi&token&q&sort&page&size`.
- **Savol:** "Qaysi tyutorlar yordamga/aralashuvga muhtoj — yuklama, qamrov, risk va KPI bo'yicha — va kim ma'lumotsiz (tokensiz) ishlayapti?"
- **Rollar (`tutors.read`):** superadmin, admin, leadership, commission_chair — global; commission, prevention_inspector, dean — fakultet (S). Tyutor → `/me` redirect.
- **Amallar:** `tutors.manage` (superadmin, admin) — me'yor, KPI qatnashuvi, qo'lda biriktirish (`⋯` va bulk).

### 2) Ma'lumot manbalari
| Blok | Manba | HEMIS manbasi (faqat sinxron) | Yangilanish |
|---|---|---|---|
| Ro'yxat | `GET /api/v1/tutors` (tutors+employees+departments) | `employee-list` 02:20 | kunlik |
| Talaba soni, guruh | `tutor_students`/`tutor_groups` faol | `student-list?tutor_pin` / Tutor API `profile/groups` 03:00 | kunlik |
| Risk Q·S·Y | `student_risk_scores` agregati | GPA/davomat/kontrakt sinxronlari | sync'dan keyin |
| Qamrov | `visits` (ERP jonli) + `tutor_students` | — | jonli |
| KPI | `kpi_results` (joriy davr) | — | tungi 04:00 + hodisa |
| Oxirgi kirish | `users.last_login_at` (ERP) + HEMIS tyutor stat (token bo'lsa) | `statistics/dashboard` | kunlik |
| Token | `hemis_tutor_tokens.expires_at` | — | jonli |
**API bo'shlig'i:** `TutorDto`da `risk`, `coverage`, `kpi`, `lastLoginAt`, `hasHemisToken` yo'q (QUESTIONS @B3 F2 so'rovi ochiq) → B3 qo'shadi; filtrlar `risk`, `token`, `kpi` server tomonda.

### 3) Layout
**Desktop 1440:** PageHeader (sarlavha + "214 ta tyutor" + `Ma'lumot: HEMIS 09:10` + [⇩ Eksport]) → 5 KPI karta (bir qator) → Yuklama histogrammasi (to'liq kenglik, 160 px balandlik, yig'iladigan) → Toolbar (qidiruv 320 px + 5 filtr + tez chiplar) → DataTable → Pagination.
**Laptop 1280:** kartalar 5 → 3+2; histogramma bir xil; jadvalda "Oxirgi kirish" va "Token" ustunlari ustun menyusiga yashiriladi.
**Mobil 390:** kartalar 2 ustun (5-karta to'liq kenglik); histogramma yashirin (karta "Yuklama" bosilsa ochiladi); filtrlar "Filtrlar (3)" sheet; jadval → karta ro'yxati (avatar, ism, fakultet, talaba ⚠, Risk uchligi, qamrov doirasi).

**KPI kartalar:**
| Karta | Qiymat | Ikkinchi qator | Bosilganda |
|---|---|---|---|
| Faol tyutorlar | `214` | `9 fakultet` | — |
| Biriktirilgan talabalar | `COUNT DISTINCT` faol `tutor_students` | `Tyutorsiz: 312 ⚠` `[YANGI]` (`orphan_students`) | `/monitoring/students?tutor=none` |
| Yuklama (median) `[YANGI: o'rtacha emas]` | `128` | `Me'yordan oshgan 6 · kam 11` | `?load=over` |
| Qamrov (universitet) | `79% (9 870/12 480)` | davr oynasi matni | `/visits?coverage=red` |
| Qizil guruhlar | `17` | ta'rif tooltip: "yuqori xavfli talabalar ≥ 15%" | `?risk=red` |

**Grafik — Yuklama histogrammasi** (x: talabalar soni 0–300, bin 10; y: tyutorlar soni; 120–150 zona yashil soya; >150 ustunlar warning rangi). Nima uchun: o'rtacha (91) 260 talabali outlier'ni yashiradi, histogramma uni bir qarashda ko'rsatadi. Ustun bosilsa → `?load=...&sort=-studentCount`.

**Jadval ustunlari:**
| # | Ustun | Format | Sort | Filtr | Kenglik |
|---|---|---|---|---|---|
| 1 | Tyutor (avatar, F.I.O, lavozim) | 2 qator, sticky | ✓ `fullName` (standart ASC) | `q` (F.I.O, HEMIS ID) | 280 |
| 2 | Fakultet | matn, truncate | ✓ | `faculty` | 180 |
| 3 | Guruhlar | butun; hover — ro'yxat; > 12 → ⚠ `[YANGI]` | ✓ | — | 88 |
| 4 | Talabalar | `132` / `260 ⚠` (> `norm_max`), qator warning foni | ✓ | `load` | 104 |
| 5 | Risk Q·S·Y | uchta rangli son (matn bilan, a11y) | ✓ `riskHigh` | `risk` | 140 |
| 6 | Qamrov | `84%` + mini-bar, zone; tooltip `111/132 · 01.09–11.12` | ✓ | tez chip "Qamrov qizil" | 120 |
| 7 | KPI | `79.72 Samarali` + "Oraliq" nishon; yo'q → `—` "Hisoblanmagan" | ✓ (null oxirida) | `kpi` (qatnashuvchi) | 168 |
| 8 | Oxirgi kirish | nisbiy ("3 kun oldin"), > 7 kun warning | ✓ | — | 128 |
| 9 | HEMIS tokeni | ✓ / `—` (tooltip muddat) | — | `token` | 88 |
| 10 | `⋯` | admin menyu | — | — | 48 |

Tez chiplar (bir bosishda filtr): "Me'yordan oshgan", "Qamrov qizil", "Tokensiz", "KPI'siz".

### 4) Interaksiyalar
- **Drill-down:** karta → filtrlangan ro'yxat → qator (`Enter`) → `/tutors/[id]` → talaba → `/students/[id]`.
- **Eksport:** CSV (joriy filtr/saralash, barcha sahifalar ≤ 2 000).
- **Bulk (faqat `tutors.manage`):** `X`/checkbox → BulkBar: "KPI qatnashuvchisi qilish", "KPI'dan chiqarish (sabab majburiy)", "Me'yorni o'zgartirish". Har biri tasdiq modali + audit. Joriy `open` davrga ta'sir qilmaydi ("Keyingi davrdan kuchga kiradi" — `kpi_participants` qotirilgan).
- **`⋯`:** Me'yorni o'zgartirish · KPI qatnashuvi · Qo'lda guruh biriktirish (`POST /tutors/:id/groups`).
- **Klaviatura:** `/`, `J/K`, `Enter`, `X`.

### 5) Holatlar
| Holat | Ko'rinish |
|---|---|
| Loading | 5 skelet karta (124 px) + histogramma skelet + 8 qator |
| Bo'sh (birinchi marta) | "Tyutorlar hali sinxronlanmagan" + admin uchun [Sinxronlash sozlamalari] |
| Filtr natijasiz | "Hech narsa topilmadi" + [Filtrlarni tozalash] (dekanning qulflangan fakulteti tozalanmaydi) |
| Xato | panel + requestId + [Qayta urinish] |
| Ruxsat yo'q | 403 sahifa |
| Davr yopiq | KPI ustunida "Yakuniy" |
| Eskirgan | sarlavhada warning "Ma'lumot 52 soat oldin yangilangan" |

### 6) Mikro-matnlar
| Joy | Matn |
|---|---|
| Sarlavha | Tyutorlar |
| Tavsif | Yuklama, tashrif qamrovi, talabalar xavfi va KPI — tyutor kesimida. |
| Qidiruv | F.I.O yoki HEMIS ID bo'yicha qidirish |
| ⚠ tooltip | Yuklama 260 / me'yor 150 — biriktirishni tekshiring |
| Guruh ⚠ | 57 guruh — odatdagidan ko'p. Biriktirish manbasini tekshiring |
| Bulk tasdiq | "{n} ta tyutor KPI'dan chiqariladi. Bu keyingi davrdan kuchga kiradi. Sabab:" · [Chiqarish] [Bekor qilish] |
| Token yo'q | Tyutor HEMIS'ga login/parol bilan kirmagan — vazifa va arizalar ma'lumoti yo'q |
| Eksport limit | 2 000 qatordan ko'p. Filtrni toraytiring. |

### 7) Qabul mezonlari
1. **Given** dekan (Tarix fak.), **When** `/tutors?faculty=<Fizika>` ochadi, **Then** faqat Tarix tyutorlari, fakultet chipi qulflangan, server javobida Fizika yo'q.
2. **Given** tyutorda 260 talaba (me'yor 150), **When** ro'yxat ochiladi, **Then** qator warning fonida, ⚠ tooltip matni §6 dagidek, histogrammada >150 bin warning rangida, `tutor_overload` anomaliyasi `open`.
3. **Given** tyutorda token yo'q, **When** KPI/Oxirgi kirish ko'rinadi, **Then** tokenga bog'liq katak `—` (0 emas) va saralashda oxirida.
4. **Given** 214 tyutor, **When** "Talabalar" ustuni bo'yicha saralanadi va teng qiymatlar bor, **Then** tartib har yuklashda bir xil (`fullName, id` tie-break).
5. **Given** admin 3 tyutorni tanlab "KPI'dan chiqarish" qiladi va sabab bo'sh, **Then** tugma faol emas; sabab bilan — 3 audit yozuvi, joriy `open` davr qatnashuvchilari o'zgarmaydi.
6. **Given** filtr `?load=over&sort=-studentCount`, **When** sahifa yangilanadi yoki havola ulashiladi, **Then** holat to'liq tiklanadi.
7. **Given** CSV eksport, **Then** fayl BOM bilan, ustun nomlari o'zbekcha, qator soni = `meta.total`, audit `export.tutors`.
**E2E:** `tutors-list.spec.ts` — (a) admin: karta "Me'yordan oshgan" → ro'yxat filtrlandi → qator → profil; (b) dekan scope; (c) tyutor `/tutors` → `/me`; (d) mobil 390 karta ro'yxati; (e) axe 0 xato.

### 8) Ilhom va yaxshilanish
- **Olindi (tyutor.hemis.uz Tyutorlar):** kartalar, jadval (tyutor, fakultet, guruhlar, talabalar, risk Q/S/Y), qidiruv, fakultet filtri, sahifalash 50.
- **Yaxshilandi:** 260/57 anomaliyasi — ⚠ + histogramma + `tutor_overload` + guruh soni ⚠ + biriktirish manbasi profilda; "o'rtacha yuklama 91" o'rniga **median + oshgan/kam soni**; tyutorsiz talabalar ko'rinadi; qamrov sur'at/maxraj va davr bilan; token yo'qligi `—`; deterministik saralash; KPI ustuni "Oraliq/Yakuniy".

### Hozirgi holat → kerak
- Ma'lumot `__fixtures__/synthetic.ts` dan (`DATA_SOURCE="fixture"`), `/api/v1/tutors` tayyor bo'lsa ham ulanmagan → loader'ni API/servisga almashtirish, fixture'ni `(app)` dan olib tashlash.
- Yuklama kartasi o'rtacha va `unit="/ 150"` literal → median + `risk-rules.load`.
- Histogramma, tez chiplar, "Tyutorsiz talabalar", guruh ⚠, eksport, bulk, `⋯` — yo'q → qo'shish.
- "Qizil guruh" chegarasi (15%) va `riskBand` (7%) UI kodida qattiq → B3 `risk-rules` dan.
- Mobil karta ro'yxati yo'q (jadval scroll) → karta ro'yxati.

---

## P2. Tyutor kartochkasi — `/tutors/[id]`

### 1) URL, maqsad, rollar
- **URL:** `/tutors/[id]?tab=overview|students|groups|visits|applications|kpi|monitoring|history` (+ tab filtrlari). `[YANGI]` tablar: `applications`, `history`.
- **Savol:** "Bu tyutor o'z talabalari bilan qanday ishlayapti, natijasi qayerda yomon va nima uchun?"
- **Rollar:** `tutors.read` (P1 dagidek, scope tashqarisi → 404). Tyutor o'z profilini ko'rmaydi — `/me` (D-44). `history` tabi — faqat admin/superadmin (`audit.read`). Kontaktlar — `students.read_sensitive`.

### 2) Ma'lumot manbalari
`GET /tutors/:id`, `/tutors/:id/students`, `/tutors/:id/groups`, `/visits?view=all&filter[tutorId]`, `/visits/by-tutor/:id/not-visited`, `/applications?view=all&filter[tutorId]` (Sprint 3), `/kpi/results?tutorId` + `/kpi/results/:tutorId?periodId` (Sprint 2), `/tutors/:id/monitoring?days=90`, `/audit-log?entity=tutor&entityId` (admin).
HEMIS: P1 dagidek; arizalar — `/v1/tutor/social-activity/applications` (tyutor JWT, Q-17).

### 3) Layout (umumiy)
**Sarlavha (barcha tablarda):** avatar 56, F.I.O (H1), lavozim · fakultet · staj; nishonlar: `Talabalar 132/150`, `×0.95` (656 koef bo'lsa), `KPI #3 / 214`, `Token ✓ (1 kun)`, `KPI qatnashuvchisi emas`; o'ngda [KPI tahlili] (drawer 720, `?kpi=1`) va admin `⋯`. Ostida `Ma'lumot: HEMIS 09:10`.
Tablar — `LinkTabs`; mobilda gorizontal scroll chiplar, faol tab ko'rinadigan joyga suriladi.

#### Tab 2.1 Umumiy (`overview`)
- **KPI kartalar (6):** Talabalar `132 / 150` (+guruhlar) · Qamrov `84% (111/132)` + "etilmagan 21 ▸" · Davomat (talaba bo'yicha **vaznlangan**, sur'at/maxraj soatlarda) · O'rtacha GPA · Risk `3 · 11 · 118` · Arizalar baholash `%` (token bo'lsa).
- **Grafiklar:**
  - *Qamrov dinamikasi* — line, haftalik, oxirgi 12 hafta, gorizontal chiziqlar 80% (maks ball, 656 1.1) va 10% (chegaraviy talab). Nima uchun: KPI'ga eng ko'p ta'sir qiladigan mezonning trayektoriyasi va chegaralarga masofa.
  - *Talabalar yashash joyi* — gorizontal bar (Uy, TTJ, Ijara, Qarindosh, Ma'lumot yo'q) + har birida qamrov %. Nima uchun: ijaradagi talabalar eng xavfli guruh; qaysi segment tashrifsiz qolganini ko'rsatadi.
  - *Risk taqsimoti* — 100% stacked bar (3 bo'lak). Bosish → `?tab=students&risk=high`.
  - *Biriktirish manbasi* `[YANGI]` — mini jadval: HEMIS PINFL / guruh bo'yicha / qo'lda — talabalar soni. Nima uchun: 260/57 anomaliyasining asosiy sababi (butun fakultet guruhlari bitta tyutorga) shu yerda ko'rinadi.
- **"Diqqat" ro'yxati** (≤ 5, og'irlik bo'yicha): chegaraviy talab xavfi (qamrov ≤ 15%), qaytarilgan dalillar, 30 kundan beri tashrif yo'q yuqori xavfli talabalar, yuklama ⚠.
- 1440: kartalar 6 bir qatorda; grafiklar 2×2. 1280: kartalar 3×2. 390: kartalar 2 ustun, grafiklar 1 ustun, "Diqqat" eng tepada.

#### Tab 2.2 Talabalar (`students`)
Filtrlar: `q`, `group`, `course`, `living`, `risk`, `notVisited=1`, `lowAttendance=1` `[YANGI]`. Ustunlar:
| Ustun | Format | Sort | Kenglik |
|---|---|---|---|
| Talaba (F.I.O, ID) sticky | 2 qator | ✓ | 240 |
| Guruh | | ✓ | 110 |
| Kurs | butun | ✓ | 64 |
| Yashash | matn (Uy/TTJ/Ijara/Qarindosh/—) | — | 110 |
| Ijtimoiy toifa | **faqat `read_sensitive`** bo'lsa ustun mavjud | — | 130 |
| Davomat | `%` zone, sur'at tooltip | ✓ | 96 |
| GPA | 2 xona zone | ✓ | 72 |
| Risk | StatusPill (+Kritik) | ✓ `riskScore` | 110 |
| Oxirgi tashrif | sana / "Tashrif yo'q" (warning) | ✓ | 120 |
Qator → `/students/[id]`. Eksport CSV.

#### Tab 2.3 Guruhlar (`groups`)
Ustunlar: Guruh · Yo'nalish · Kurs · Ta'lim shakli · Talabalar · Manba (HEMIS / Qo'lda) · Amal qilish (`01.09.2026 dan` / `… gacha`) · admin `⋯` (biriktirishni tugatish — sabab, audit). Yopilgan biriktirishlar "Tarixni ko'rsatish" toggle bilan. Bir guruh ikki tyutorga faol biriktirilgan bo'lsa — qator danger + "Ziddiyat: Rahimov A. bilan" `[YANGI]`.

#### Tab 2.4 Tashriflar (`visits`)
Yuqorida 3 karta (oynadagi tashriflar, qamrov, etilmagan) + davr filtri (`period`), `kind`; jadval P4 "Barcha tashriflar" ustunlari (tyutor ustunisiz); o'ngda yig'iladigan panel "Tashrif etilmaganlar (21)" (yashash va risk bo'yicha saralangan: avval ijara + yuqori xavf).

#### Tab 2.5 Arizalar (`applications`) `[YANGI]`
P6 tyutor drawerining to'liq sahifa versiyasi: kartalar (yuborilgan/baholangan/tasdiqlangan/kutilayotgan > 7 kun) + jadval (Talaba · Yo'nalish · Yuborilgan · Holat · Ball · Kutish kunlari). Token yo'q → bo'sh holat "Ma'lumot yo'q (HEMIS tyutor tokeni yo'q)".

#### Tab 2.6 KPI (`kpi`)
- Joriy davr: `KpiAnalysisPanel` (F3, D-35) inline (drawer emas) — aylana, bloklar, mezonlar "Hisob:", chegaraviy talablar, modifikatorlar zanjiri.
- Tarix jadvali: Davr · Model · A · B · Jami · Toifa · Holat (Oraliq/Yakuniy) · O'rin; saralash `davr DESC` (qulflangan). Qator → panel shu davr bilan.
- Grafik: davrlar bo'yicha A ball (bar, toifa ranglari, shkala chegaralari). Nima uchun: dinamika va toifa chegarasiga yaqinlik.

#### Tab 2.7 Monitoring (`monitoring`)
Jadval: Ko'rsatkich (9 tab metrikalari, `metric_defs`) · Qiymat · Sur'at/maxraj · Universitet medianasi · Fakultet medianasi · Zone · 90 kunlik sparkline. Davr `days=30|90|365`. Nima uchun jadval+sparkline: 20+ metrikani bitta ekranda solishtirish, grafiklar devori emas.

#### Tab 2.8 Tarix (`history`, admin) `[YANGI]`
Timeline (audit_log): biriktirish o'zgarishlari, me'yor, KPI qatnashuvi, rol, token holati. Filtr: tur, davr.

### 4) Interaksiyalar
Drill-down: Umumiy kartasi/grafik → tegishli tab filtr bilan → talaba. Eksport: har jadval tabi CSV; Umumiy — PDF (bosma "Tyutor profili", grafiklar SVG). Bulk: Talabalar tabida admin uchun yo'q (talaba belgilari tyutorniki). Klaviatura: `1…8` — tab almashish `[YANGI]`, `/`, `J/K`.

### 5) Holatlar
Har tab mustaqil yuklanadi (Suspense) — bitta tab xatosi sarlavhani buzmaydi. Bo'sh: guruh yo'q — "Guruh biriktirilmagan. Biriktirish HEMIS tyutor ma'lumotidan olinadi."; KPI yo'q — "Bu davr uchun KPI hisoblanmagan."; monitoring snapshot yo'q — "Ko'rsatkichlar hali yig'ilmagan (birinchi tungi hisobdan keyin)". Tyutor `active=false` — banner "Tyutor faol emas (HEMIS'da ishdan chiqqan yoki biriktirish tugagan)". 404 — scope tashqarisi.

### 6) Mikro-matnlar
| Joy | Matn |
|---|---|
| KPI tugma | KPI tahlili |
| Chegara xavfi | Qamrov 12% — chegaraviy talabga (10%) yaqin. 3 ta tashrif yetishmasa natija "qoniqarsiz" bo'ladi |
| Biriktirish ziddiyati | Bu guruh boshqa tyutorga ham biriktirilgan: {ism}. Faqat bittasi faol bo'lishi kerak |
| Biriktirishni tugatish | "{guruh} biriktirishi bugundan tugatiladi. Talabalar tyutorsiz qoladi ({n} ta). Sabab:" |
| Faol emas | Tyutor faol emas — ma'lumotlar faqat tarix uchun ko'rsatiladi |

### 7) Qabul mezonlari
1. **Given** komissiya a'zosi (Fizika scope), **When** Tarix fakulteti tyutori URL'ini ochadi, **Then** 404 "Sahifa topilmadi yoki sizda ko'rish huquqi yo'q".
2. **Given** leadership roli, **When** Talabalar tabi, **Then** "Ijtimoiy toifa" ustuni yo'q (RBAC: `read_sensitive` yo'q).
3. **Given** `?tab=kpi` va davr `closed`, **Then** "Yakuniy" nishon va tarix tartibi davr DESC.
4. **Given** qamrov 12%, **When** Umumiy tab, **Then** "Diqqat" birinchi bandi chegaraviy talab xavfi va kerakli tashriflar soni to'g'ri (`ceil(0.10·N)+1 − visited`).
5. **Given** guruh ikki tyutorga faol, **Then** Guruhlar tabida danger qator va `sync_conflicts` yozuvi.
6. **Given** noma'lum `?tab=xyz`, **Then** `overview` ga redirect (replace).
**E2E:** `tutor-card.spec.ts` — har tab ochiladi (8), URL ulashish, scope 404, KPI panel klaviatura bilan yopiladi.

### 8) Ilhom va yaxshilanish
- **Olindi:** "Tyutor KPI tahlili" paneli (nishonlar, aylana, blok kartalari, "Hisob:", chegaraviy talablar); monitoring 9 tab ko'rsatkichlari.
- **Yaxshilandi:** panel faqat dashboard'da emas — tyutor profilida va tarix bilan; biriktirish manbasi va ziddiyatlar (260/57 sababini topish); chegaraviy talabga masofa amaliy maslahat bilan; median bilan solishtirish; arizalar va audit tarixi.

### Hozirgi holat → kerak
- `kpi`, `monitoring` tablari "Sprint 2" bo'sh holat → Tab 2.6/2.7; `applications`, `history` tablari yo'q.
- Umumiy: 4 karta + ShareBar; qamrov dinamikasi, yashash bo'yicha qamrov, biriktirish manbasi, "Diqqat" yo'q.
- Talabalar tabida "Ijtimoiy toifa" barcha `students.read` rollariga ko'rinadi → RBAC buzilishi (F-03).
- Staj `hiredAt` yilidan hisoblanadi (oy hisobga olinmaydi) → to'liq oylar bilan.
- Fixture manba (F-01).

---

## P3. Talaba kartochkasi — `/students/[id]`

### 1) URL, maqsad, rollar
- **URL:** `/students/[id]?tab=overview|living|social|attendance|academic|visits|activity|ext`. Hozirgi bitta sahifali "kartalar devori" → **tablar** (mobilda o'qilishi va yuklash narxi uchun).
- **Savol:** "Bu talaba qayerda va qanday sharoitda yashaydi, unga nima xavf tug'dirmoqda va tyutor oxirgi marta qachon, qanday aralashgan?"
- **Rollar:** `students.read` (scope; tyutor — faqat o'z faol talabasi; biriktirish tugagan talaba — 404). `students.read_sensitive` (superadmin, admin, prevention S, dean S, tutor O): kontakt, manzil, **ijtimoiy toifa**, foto-dalillar. `students.profile_ext.edit`: admin, tutor O. `visits.create`: tutor O.

### 2) Ma'lumot manbalari
| Tab | Endpoint | HEMIS (sinxron) | Yangilanish |
|---|---|---|---|
| Sarlavha/Umumiy | `GET /students/:id` | `student-list` | 2 soat (07–21) |
| Kontakt | `GET /students/:id/contact` (audit) | `student-list` (`*_enc`) | 2 soat |
| Yashash | `/students/:id` + `visits.living_check` `[YANGI]` | `_student_living_status`, `_accommodation`, `current_*`, `geo_location` (2 xona), `roommate_count` | 2 soat |
| Ijtimoiy | `/students/:id` + `profile-ext` | `_social_category` | 2 soat |
| Davomat | `GET /students/:id/metrics?group=attendance` `[YANGI]` | `student-absence-count-list` (22:00), tyutor JWT `attendance/by-subject` (token bo'lsa) | tungi |
| O'zlashtirish | `GET /students/:id/metrics?group=academic` `[YANGI]` | `student-gpa-list` (04:30), `student-debt-stats` / tyutor `grade/debtors` | tungi |
| Tashriflar | `GET /visits?view=all&filter[studentId]` | Tutor API `visit-list` (token) | jonli |
| Faollik | `GET /applications?filter[studentId]`, `profile-ext`, `student-certificate-list` | | kunlik |
| Belgilar | `GET/PUT /students/:id/profile-ext` | — (ERP) | jonli |
**Ma'lumot modeli bo'shlig'i (B1):** talaba darajasidagi davomat/qarz yo'q — `monitoring_snapshots.scope_type` da `student` yo'q, `students` da faqat `gpa`. Taklif: `student_metrics(student_id, metric, period_key, value, numerator, denominator, as_of)` UNIQUE(student_id, metric, period_key). `student-subject-debts` PINFL talab qiladi, PINFL saqlanmaydi (D-11) → faqat sinxron paytida xotirada yoki tyutor JWT `grade/debtors`.

### 3) Layout
**Sarlavha:** foto (HEMIS URL; CSP `img-src` ga HEMIS host; yuklanmasa — initsiallar) · F.I.O · `HEMIS ID` · guruh · kurs · fakultet · ta'lim shakli · to'lov turi · holat nishoni · risk doirasi (0–100) + 3 sabab chipi · Tyutor (havola, ruxsat bo'lsa) · amallar: [+ Tashrif] (tyutor), [Kontaktni ko'rsatish] (sensitive), [Chop etish].
**Tab 3.1 Umumiy:** 4 karta (Davomat, GPA, Akademik qarz, Oxirgi tashrif) + "Xavf sabablari" ro'yxati (ARCH §11.1 vaznlari bilan: "Davomat 61% (<75) · +25") + "Oxirgi 3 tashrif" mini-timeline.
**Tab 3.2 Yashash joyi:** maydonlar (yashash holati, turar joy turi, viloyat/tuman, manzil — maskalangan, xonadoshlar soni, "Oxirgi tasdiq: tashrif 12.11.2026"); **xarita** — nuqta emas, **radiusi 1 km doira** (koordinata 2 xonaga yaxlitlangan, D-63 — aniqlikni halol ko'rsatish); "Yashash tarixi" timeline (HEMIS o'zgarishlari + tashrifdagi tasdiq/farqlar).
**Tab 3.3 Ijtimoiy toifa:** (faqat `read_sensitive`, aks holda tab "Ko'rish huquqi yo'q" bilan) — HEMIS toifasi, yetimlik, nogironlik guruhi/turi, ishlash (rasmiy/norasmiy), ijtimoiy himoya belgilari; har maydonda manba nishoni "HEMIS" / "Tyutor kiritgan {sana}".
**Tab 3.4 Davomat:** kartalar: semestr qoldirilgan soat (sababli / sababsiz), davomat % (**faqat rejadagi soat ma'lum bo'lsa**), guruh medianasi; grafik — haftalik qoldirilgan soatlar (bar, 16 hafta; nima uchun: keskin o'sishni ko'rish, % emas — maxraj noma'lum haftalarda ham to'g'ri); fanlar jadvali (token bo'lsa): Fan · Rejadagi soat · Qoldirilgan · % · Oxirgi qoldirish.
**Tab 3.5 O'zlashtirish:** GPA semestrlar bo'yicha (line, 2.4 va 3.5 chiziqlari; nima uchun: trend va zona chegarasi), akademik qarzlar jadvali (Fan · Semestr · Kredit · Holat) yoki faqat son (manba cheklovi yozuvi bilan).
**Tab 3.6 Tashriflar:** timeline (yangi → eski): sana/vaqt · turi · natija · tyutor · joylashuv sifati (Aniq ±18 m / Past aniqlik / Joylashuvsiz / Uzoq ~4.2 km) · foto soni (ruxsat bo'lsa thumbnail) · akt holati · manba (ERP/HEMIS) · HEMIS push holati. Bosish → tashrif drawer (`?visit=<id>`).
**Tab 3.7 Faollik:** ijtimoiy faollik arizalari (yo'nalish, holat, ball), to'garaklar, til sertifikati, iqtidor, sport razryadi (qo'lda, I-25).
**Tab 3.8 Belgilar (Excel):** `profile-ext` maydonlari formasi (BRIEF Excel): smena, turar joy (7 tur), yetimlik, nogironlik, ish, iqtidor, sport/ilmiy to'garak; `updatedAt` qulfi, 409 banner.
**1440:** sarlavha + tablar, kontent 2 ustun (asosiy 2/3, yon panel 1/3 — "Tyutor", "Oxirgi tashrif", "Tezkor amallar"). **1280:** yon panel pastga. **390:** sarlavha ixcham (foto 40, ism, guruh, risk), pastki yopishqoq [+ Tashrif]; tablar chip scroll; xarita 200 px.

### 4) Interaksiyalar
Drill-down: risk sababi → tegishli tab (Davomat/O'zlashtirish). Eksport: "Chop etish" — talaba pasporti PDF (bosma, kontaktlarsiz; sensitive bo'lsa checkbox + audit). Bulk yo'q. Klaviatura: `N` — yangi tashrif (tyutor), `1…8` tablar.
Kontakt: "Kontaktni ko'rsatish" → modal emas, inline ochiladi, 60 s dan keyin qayta maskalanadi `[YANGI]`; har ochish audit `student.contact.view`.

### 5) Holatlar
HEMIS'da faol emas — banner warning; biriktirish tugagan (admin ko'radi) — "Talaba hozir boshqa tyutorga biriktirilgan: {ism} (12.11.2026 dan)"; davomat manbasi yo'q — "Davomat ma'lumoti hali sinxronlanmagan (tungi 22:00)"; foto yuklanmadi — initsiallar; eskirgan — tab sarlavhasida "Ma'lumot: 30 soat oldin".

### 6) Mikro-matnlar
| Joy | Matn |
|---|---|
| Kontakt tugma | Kontaktni ko'rsatish |
| Kontakt izoh | Ko'rish jurnalga yoziladi |
| Ruxsat yo'q | •••• (ruxsat yo'q) |
| Xarita | Taxminiy joylashuv (±1 km). Aniq manzil faqat ruxsat bilan |
| Davomat % yo'q | Rejadagi soatlar noma'lum — foiz hisoblanmaydi, faqat qoldirilgan soatlar ko'rsatiladi |
| Belgilar saqlandi | Belgilar saqlandi |
| 409 | Bu yozuvni boshqa foydalanuvchi o'zgartirdi ({vaqt}, {ism}). [Yangisini yuklash] |
| Yashash farqi | Tashrifda yashash joyi HEMIS'dagidan farq qildi: "TTJ" → "Ijara (shartnomasiz)" |

### 7) Qabul mezonlari
1. **Given** tyutor A, **When** tyutor B talabasini ochadi, **Then** 404, audit'da urinish yozilmaydi (mavjudlik sizmaydi), log'da `scope_denied` (PII'siz).
2. **Given** leadership, **When** `?tab=social`, **Then** "Ko'rish huquqi yo'q" holati; API `/students/:id` javobida `socialCategoryCode` yo'q `[YANGI: server tomonda kesiladi]`.
3. **Given** dekan "Kontaktni ko'rsatish", **Then** bitta audit yozuvi, 60 s dan keyin maskalanadi, qayta ochish — yangi audit.
4. **Given** rejadagi soat `null`, **Then** davomat foizi ko'rsatilmaydi, qoldirilgan soatlar ko'rsatiladi.
5. **Given** tyutor belgilarni tahrirlaydi va boshqa sessiyada oldin saqlangan, **Then** 409 banner, kiritilganlar yo'qolmaydi.
6. **Given** koordinata yaxlitlangan, **Then** xaritada doira (r=1 km), nuqta emas.
**E2E:** `student-card.spec.ts` — 8 tab, kontakt audit, tyutor scope, belgilar 409, mobil [+ Tashrif] → P5.

### 8) Ilhom va yaxshilanish
- **Olindi:** "Talaba pasporti" (Ijtimoiy faollik tabi), Reyting AI talaba kartasi (telefon, ota-ona raqami, turar joy toifasi, yashash joyi turi, manzil), anketa maydonlari.
- **Yaxshilandi:** sezgir maydonlar RBAC + audit + avto-maskalash; halol aniqlik (1 km doira); davomat foizi faqat maxraj ma'lum bo'lsa (88.5/40.4 oldi olinadi); yashash ma'lumoti tashrifda tasdiqlanadi va farq tarixi saqlanadi; risk sabablari vaznlari bilan shaffof ("AI" yorlig'isiz).

### Hozirgi holat → kerak
- Bitta sahifa, 6 karta + tashriflar jadvali → 8 tab.
- "Ijtimoiy" kartasi `students.read` ga ochiq → `read_sensitive` (F-03).
- Davomat/akademik qarz fixture'dan; real modelda talaba darajasida yo'q → `student_metrics` (B1) + endpoint (B3).
- [+ Tashrif], belgilar formasi, chop etish, yashash tarixi, xarita yo'q.
- Kontakt avto-maskalash yo'q.

---

## P4. Tashriflar — `/visits`

### 1) URL, maqsad, rollar
- **URL:** `/visits?view=by-tutor|all&period&from&to&faculty&tutor&coverage&kind&source&geo&q&sort&page` · drawer `?tutor=<id>` (etilmaganlar), `?visit=<id>` (tashrif).
- **Savol:** rahbar uchun — "Qaysi tyutorlar talabalariga tashrif qilmayapti va kim e'tiborsiz qoldi?"; tyutor uchun — "Kimga hali bormadim va yozganlarim to'g'rimi?"
- **Rollar (`visits.read`):** global — superadmin, admin, leadership, chair; S — commission, prevention, dean; tyutor — O ("Tashriflarim", bitta ko'rinish + [+ Tashrif]).

### 2) Ma'lumot manbalari
`GET /visits?view=by-tutor|all&from&to`, `GET /visits/by-tutor/:tutorId/not-visited`, `GET /visits/:id` `[YANGI]`, fayllar `GET /files/:id`. Manba: `visits` (ERP jonli; `source=hemis` — Tutor API `visit-list` tungi 02:30–05:00, token bo'lsa). Qamrov maxraji — `tutor_students` (oyna oxiridagi faol biriktirish).
**Qamrov — yagona ta'rif `[YANGI, B3+F2 majburiy]`:** `qamrov = |oynada ≥1 tashrif etilgan faol biriktirilgan talabalar| / |oyna oxirida faol biriktirilgan talabalar|`. KPI 1.1 bilan bir xil bo'lishi uchun `period=kpi:<id>` oynasi davr sanalaridan. Hozir fixture "umuman tashrif bo'lganmi", API — o'quv yili oynasi: bir ekranda ikki xil son chiqadi.

### 3) Layout
**Kartalar (4):** Jami tashriflar (oyna) · Qamrov `79% (9 870/12 480)` · Tashrif etilmagan talabalar · Qizil zonadagi tyutorlar (`< 50%`) — tyutor rejimida 4-karta o'rniga "Ijaradagi etilmaganlar".
**Grafik (faqat by-tutor, admin):** qamrov taqsimoti — tyutorlar soni zonalar bo'yicha (3 ustunli bar: qizil/sariq/yashil) + haftalik tashriflar soni (line, 12 hafta). Nima uchun: "ko'pchilik qayerda" va "sur'at tushmoqdami".
**View `by-tutor` ustunlari:**
| Ustun | Format | Sort | Kenglik |
|---|---|---|---|
| Tyutor ID | HEMIS id | — | 88 |
| F.I.O (sticky) | havola → `/tutors/[id]?tab=visits` | ✓ | 240 |
| Fakultet | | ✓ | 160 |
| Talabalar | butun | ✓ | 96 |
| Tashriflar | butun | ✓ | 96 |
| Tashrif etilgan | butun | ✓ | 112 |
| Etilmagan | butun, havola → drawer | ✓ | 104 |
| Qamrov | `% ` + bar + zone nishon (matnli) | ✓ (standart ASC — eng yomoni tepada) | 140 |
| Tashrif/talaba `[YANGI]` | 1 xona | ✓ | 96 |
**View `all` ustunlari:** Sana/vaqt (`11.12.2026 14:20`, ✓ standart DESC, 140) · Tyutor (✓, 200) · Talaba (✓, 220) · Guruh (100) · Turi (Uy/TTJ/Ijara/Onlayn/Boshqa, filtr `kind`, 96) · Natija (truncate, 200) · Joylashuv (✓ Aniq / Past / Yo'q / ⚠ Uzoq — filtr `geo`, 120) · Foto (soni, 64) · Akt (Bor/Yo'q/Kutilmoqda, 88) · Manba (ERP/HEMIS, filtr `source`, 80) · HEMIS'ga (navbatda/yuborildi/xato, 112) · ⚠ anomaliya (`visit_burst`, `visit_outside_period`, 40).
**Drawer "Tashrif etilmaganlar"** (560): Talaba · Guruh · Yashash · Tuman · Oxirgi tashrif · Risk; saralash: risk DESC, yashash (ijara → TTJ → boshqa); CSV.
**Drawer "Tashrif"** (560): barcha maydonlar, xarita (aniq nuqta — `visits.geo` scope+audit, D-63), fotolar (ruxsat bo'lsa), akt, yashash tekshiruvi farqlari, tahrir tarixi.
**1440:** kartalar → grafiklar 2 ustun → toolbar → jadval. **1280:** grafiklar 1 qator ixcham (120 px). **390:** kartalar 2×2; grafiklar yashirin; ro'yxat kartalari (by-tutor: ism, qamrov doirasi, "etilmagan N ▸"; all: sana, talaba, turi, joylashuv belgisi); tyutor rejimida pastki yopishqoq [+ Tashrif].

### 4) Interaksiyalar
Drill-down: karta "Qizil zonadagi" → `?coverage=red` → qator → etilmaganlar drawer → talaba → `/students/[id]`. Eksport: CSV ikkala ko'rinish; etilmaganlar drawer CSV. Bulk: **yo'q** (tashriflar dalil — ommaviy o'chirish/tahrir anti-fraud sababli taqiq). Tyutor: qatorda `⋯` → Tahrirlash/O'chirish (24 soat, sabab bilan). Klaviatura: `N`, `/`, `J/K`, `Enter`.

### 5) Holatlar
Bo'sh (tyutor, birinchi marta): "Hali tashrif yozmadingiz. Birinchi tashrifni qo'shing" + [+ Tashrif]. Bo'sh (admin): "Bu davrda tashrif qayd etilmagan". Davr yopiq: `period=kpi:<closed>` — "Yakuniy" nishon, tyutor yangi tashrifni shu sanaga yoza olmaydi (30 kun qoidasi bilan ham). Eskirgan (HEMIS manbali tashriflar) — "HEMIS tashriflari: 3 kun oldin".

### 6) Mikro-matnlar
| Joy | Matn |
|---|---|
| Sarlavha | Tashriflar / Tashriflarim |
| Tablar | Tyutorlar kesimida · Barcha tashriflar |
| Qamrov tooltip | {visited}/{students} talabaga {from}–{to} oralig'ida kamida bir marta tashrif etilgan |
| Uzoq | Talaba manzilidan ~{km} km uzoqda qayd etilgan |
| O'chirish tasdiq | "Tashrif o'chiriladi. Bu amal KPI qamroviga ta'sir qiladi va jurnalga yoziladi. Sabab:" · [O'chirish] |
| Tahrir muddati o'tdi | Tashrifni faqat 24 soat ichida tahrirlash mumkin |
| Burst | 1 daqiqada 10+ tashrif — tekshiruv talab etiladi |

### 7) Qabul mezonlari
1. **Given** tyutorda 132 talaba, oynada 111 tasiga tashrif, **When** `/visits`, `/tutors`, `/me`, `/tutors/[id]` ochiladi, **Then** to'rttasida ham `84% (111/132)` va bir xil oyna.
2. **Given** talaba 1-oktabrda tyutor A dan B ga o'tgan, **When** B qamrovi, **Then** maxrajda bor, A ning tashrifi B ga hisoblanmaydi.
3. **Given** tyutor rejimi, **Then** "Tyutorlar kesimida" tabi yo'q, URL `?view=by-tutor` e'tiborsiz.
4. **Given** 10+ tashrif 60 s ichida, **Then** `visit_burst` anomaliyasi va ⚠ ustuni.
5. **Given** commission (S) `?visit=<boshqa fakultet>`, **Then** drawer ochilmaydi, 404 panel.
6. **Given** standart saralash by-tutor, **Then** qamrov ASC, `null` oxirida, tie `fullName`.
**E2E:** `visits-list.spec.ts` — J-L1 (dashboard karta → `/visits?coverage=red` → drawer → talaba), tyutor rejimi, CSV, scope.

### 8) Ilhom va yaxshilanish
- **Olindi:** tablar "Tyutorlar kesimida/Barcha tashriflar", ustunlar (ID, F.I.O, talabalar, tashriflar, etilgan, etilmagan, qamrov rangi), Excel(CSV), qatordan etilmaganlar.
- **Yaxshilandi:** yagona qamrov ta'rifi va oyna; joylashuv sifati va masofa belgisi; foto/akt dalil holati; anomaliyalar; tashrif/talaba ko'rsatkichi; bulk o'chirish yo'qligi (anti-fraud); etilmaganlar risk bo'yicha tartiblangan.

### Hozirgi holat → kerak
- Fixture manba; davr filtri `30|90|all` (API `from/to`) → kanonik `period` (§0.3), `kpi:<id>` preset.
- Tyutor rejimida [+ Tashrif] yo'q; tashrif drawer (`?visit=`) yo'q; foto/akt ustunlari yo'q; eksport yo'q; grafiklar yo'q.
- `coverage` filtri API'da yo'q (UI fixture'da) → B3 `filter[coverageZone]` qo'shadi.

---

## P5. Tashrif yaratish/tahrirlash — `/visits/new`, `/visits/[id]/edit` `[YANGI yo'l]`

### 1) URL, maqsad, rollar
- **URL:** `/visits/new?student=<id>` (kanonik; mobil — to'liq ekran sahifa; desktop — shu yo'l intercepting route bilan 560 px drawer, URL ulashiladi, "orqaga" yopadi). Tahrir: `/visits/[id]/edit` (24 soat).
- **Savol:** "Tashrifni 60 soniyada, ishonchli dalil bilan qanday yozaman?" (maqsad: median to'ldirish vaqti ≤ 60 s mobilda).
- **Rollar:** faqat `visits.create` (tyutor O, faqat faol biriktirilgan talaba). Boshqalar → 403.
- **Kirish nuqtalari:** `/me` [+ Tashrif], `/me/students` qator ikonkasi, `/students/[id]` sarlavhasi, `/visits` (tyutor), `⌘K`, `N`.

### 2) Ma'lumot manbalari
`POST /visits` (JSON, `Idempotency-Key` sarlavha `[YANGI]`), `POST /visits/:id/files` (multipart, `kind=photo|act`) `[YANGI]`, `PATCH /visits/:id`, `DELETE /visits/:id?version` (+ `reason` `[YANGI]`), `GET /visits/:id/act` (bosma HTML) `[YANGI]`, talaba tanlash — `GET /students?filter[tutorId]=me&q=`, natija ro'yxati — `GET /settings/visit-results` (klassifikator) `[YANGI]`.
**HEMIS:** so'rov ichida chaqirilmaydi. `visits.push_to_hemis` yoqilsa — `visits:push` navbati `POST /ver1/tutor/student/visit-create` (tyutor JWT, 1 rps): body `_student_living_status, _accommodation, _current_province, _current_district, _current_terrain, current_address, geolocation, comment`. **Muhim:** HEMIS'da "tashrif" = talaba yashash anketasini tasdiqlash/yangilash — shuning uchun formada "Yashash joyi tekshiruvi" bo'limi bor. Foto/akt HEMIS'ga yuborilmaydi.
**Ma'lumot modeli qo'shimchalari (B1/B3 taklif):** `visits` ga `result_code`, `living_check jsonb` (`{confirmed:boolean, changes:{livingStatus,accommodation,district,terrain,addressEnc,roommates}}`), `geo_quality (precise|low|none)`, `no_geo_reason`, `distance_bucket (lt1|1_3|3_10|gt10)`, `act_no` (`T-2026-000123`), `idempotency_key` UNIQUE(tutor_id, key), `delete_reason`; yangi `visit_files(visit_id, file_id, kind photo|act, taken_at NULL, created_at)`; flag `visits.act_required` (standart o'chiq), `visits.photo_required` (o'chiq).

### 3) Layout (bitta forma, bo'limlar ketma-ket; mobil birinchi)
```
┌ Yangi tashrif ─────────────────────────── ✕ ┐
│ 1 Talaba*   [Aliyev Sardor · TR-21 · Ijara ▾]│  oxirgi tashrif: 12.10 · risk: O'rta
│ 2 Turi*     (•) Ijara ( ) Uy ( ) TTJ        │  standart — talabaning yashash holatidan
│             ( ) Onlayn ( ) Boshqa            │
│ 3 Sana*     [11.12.2026 14:20]               │  ≤ 30 kun oldin, kelajak emas
│ 4 Joylashuv [📍 Joylashuvni olish]            │  ✓ ±18 m · manzildan ~0.6 km
│ 5 Yashash   (•) Ma'lumot to'g'ri ( ) O'zgargan│  → o'zgargan: holat, turar joy, tuman, manzil, xonadoshlar
│ 6 Natija*   [Sharoit qoniqarli ▾]            │
│   Izoh      [__________________]   0/1000   │
│ 7 Foto      [📷 Suratga olish] [🖼 Galereya]   │  0–5 ta, har biri ≤ 10 MB
│ 8 Akt       ( ) Keyin  (•) Hozir yuklash     │  saqlangandan keyin "Aktni chop etish"
│ ─────────────────────────────────────────── │
│ [Bekor qilish]                    [Saqlash]  │  yopishqoq, 48 px
└──────────────────────────────────────────────┘
```
- **1440/1280:** drawer 560, bo'limlar bitta ustun; o'ngda emas — forma ichida talaba qisqa kartasi. **390:** to'liq ekran, har bo'lim karta, pastki yopishqoq panel, input 48 px, teginish ≥ 44 px.
- **Geolokatsiya qoidalari:** `navigator.geolocation.getCurrentPosition({enableHighAccuracy:true, timeout:15000, maximumAge:0})`; bir marta avto-urinish yo'q — faqat tugma bosilganda (ruxsat so'rovi kontekstli). Aniqlik ≤ 100 m → "Aniq"; 100–1000 m → "Past aniqlik" (saqlanadi, `geo_quality=low`); > 1000 m → qayta urinish taklifi. Rad etilsa yoki xato → "Joylashuvsiz saqlash" + sabab majburiy (Ruxsat berilmadi / Signal yo'q / Talaba boshqa joyda uchrashdi / Boshqa). Onlayn turida bo'lim yashirin. Masofa: talabaning yaxlitlangan koordinatasidan (±1 km) — `Uy/Ijara` turida > 3 km bo'lsa ogohlantirish (bloklamaydi), `distance_bucket` saqlanadi.
- **Local cheklov:** Geolocation API faqat secure context'da ishlaydi. `http://127.0.0.1:3200` — secure context (ishlaydi). Telefondan LAN orqali `http://192.168.x.x:3200` — **ishlamaydi**. Local sinov: Playwright `context.setGeolocation` + `permissions:['geolocation']`; haqiqiy telefon sinovi prod domen/HTTPS hal bo'lgach (Q-01). UI: secure context bo'lmasa tugma o'rniga "Joylashuv faqat xavfsiz ulanishda (HTTPS) ishlaydi".
- **Foto:** `accept="image/jpeg,image/png,image/webp"`, `capture="environment"`; client'da 2048 px gacha kichraytirish, JPEG 0.85; server: magic bytes, ≤ 10 MB, EXIF tozalash (SR) — **tozalashdan oldin** `DateTimeOriginal` o'qiladi → `taken_at`; `taken_at` tashrifdan > 48 soat oldin → ⚠ "Foto tashrif sanasidan oldin olingan"; sha256 takror → `evidence_duplicate_file`. Ko'rish — `students.read_sensitive` scope + audit `visit.photo.view` (uy ichi, voyaga yetmaganlar).
- **Akt (tashrif dalolatnomasi):** saqlangandan keyin raqam `T-YYYY-NNNNNN`; [Aktni chop etish] → bosma HTML (tashkilot, raqam, sana, talaba, manzil (sensitive), natija, izoh, imzo joylari: tyutor, talaba/ota-ona; QR — `/visits/<id>` ichki havola, sirsiz); imzolangan skan (PDF/JPEG) 7 kun ichida yuklanadi (`kind=act`). `visits.act_required` yoqilsa — aktsiz tashrif qamrovga "kutilmoqda" sifatida kiradi va 7 kundan keyin tyutorga eslatma.
- **Qoralama:** `sessionStorage` (faqat talaba, turi, natija, izoh; geo va foto EMAS — PII qurilmada qolmasin); muvaffaqiyatli saqlashda o'chiriladi; `localStorage` taqiq.
- **Idempotentlik:** forma ochilganda `Idempotency-Key` (uuid v4) yaratiladi; ikki marta bosish/qayta yuborish → bitta yozuv (server 200 bilan oldingisini qaytaradi).

### 4) Interaksiyalar
Saqlash → toast "Tashrif saqlandi" + [Aktni chop etish] + (flag) "HEMIS'ga yuborish navbatda"; qaytish — kelgan sahifaga, qamrov progress yangilanadi. Foto yuklash parallel 2 ta, progress har faylda, xato faylni qayta urinish. Klaviatura: `⌘S` saqlash, `Esc` (o'zgarish bo'lsa tasdiq). Bulk yo'q.

### 5) Holatlar
Loading: talaba combobox skelet. Validatsiya: maydon ostida, birinchi xatoga fokus. Server 404 (talaba boshqaga o'tgan) — "Talaba endi sizga biriktirilmagan". 409 (tahrir) — banner. Offline — "Internet aloqasi yo'q. Qoralama saqlandi, ulanish tiklanganda [Saqlash]ni bosing" (avto-yuborish yo'q — v1). Davr yopiq sana — ogohlantirish (saqlanadi). Fayl xavfli — "Xavfli fayl — bloklandi".

### 6) Mikro-matnlar
| Joy | Matn |
|---|---|
| Sarlavha | Yangi tashrif / Tashrifni tahrirlash |
| Joylashuv tugma | Joylashuvni olish |
| Ruxsat so'rovi oldidan | Tashrif dalili uchun joriy joylashuvingiz bir marta olinadi |
| Rad etildi | Joylashuvga ruxsat berilmadi. Joylashuvsiz saqlash mumkin — sababini tanlang |
| Past aniqlik | Aniqlik past (±340 m). Ochiq joyda qayta urinib ko'ring yoki shunday saqlang |
| Yashash | Talabaning yashash ma'lumoti to'g'rimi? |
| Kelajak sana | Kelajakdagi sana bo'lishi mumkin emas |
| Eski sana | 30 kundan eski tashrifni kiritib bo'lmaydi |
| Yopiq davr | Bu sana yopilgan KPI davriga kiradi — natijani o'zgartirmaydi |
| Foto eski | Foto tashrif sanasidan oldin olingan ({sana}). Tekshiruvda belgilanadi |
| Saqlandi | Tashrif saqlandi |
| Chiqish tasdiq | Saqlanmagan o'zgarishlar bor. Chiqasizmi? · [Chiqish] [Qolish] |

### 7) Qabul mezonlari
1. **Given** tyutor mobil 390, talaba ijarada, **When** [+ Tashrif] → joylashuv → natija → Saqlash, **Then** ≤ 6 teginish, turi avtomatik "Ijara", yozuv `geo_quality=precise`.
2. **Given** joylashuv rad etilgan, **When** sababsiz saqlash, **Then** xato "Sababni tanlang"; sabab bilan — `geo=null`, `no_geo_reason` saqlanadi, ro'yxatda "Joylashuvsiz".
3. **Given** "Saqlash" 2 marta tez bosildi, **Then** bitta yozuv (idempotentlik testi: 5 parallel so'rov → 1 qator).
4. **Given** foto EXIF'da GPS bor, **Then** saqlangan faylda GPS/EXIF yo'q, `taken_at` saqlangan.
5. **Given** yashash "O'zgargan: TTJ → Ijara", **Then** `living_check.changes` saqlanadi, `students` jadvali o'zgarmaydi (HEMIS master), talaba kartasi "Yashash tarixi"da farq ko'rinadi, flag yoqilgan bo'lsa push payload'da yangi qiymatlar.
6. **Given** tashrifdan 25 soat o'tgan, **When** `/visits/[id]/edit`, **Then** 403 matni "Tashrifni faqat 24 soat ichida tahrirlash mumkin".
7. **Given** boshqa tyutor talabasi id'si `?student=` da, **Then** combobox bo'sh, server 404.
**E2E:** `visit-create.spec.ts` — geolokatsiya mock (aniq / rad / past aniqlik), foto yuklash (fixture JPEG EXIF bilan), idempotentlik, akt bosma sahifasi, 24 soat tahrir (vaqt mock), mobil viewport.

### 8) Ilhom va yaxshilanish
- **Olindi:** HEMIS `visit-create` (geolokatsiya + izoh + yashash anketasi maydonlari).
- **Yaxshilandi:** foto (EXIF vaqti bilan, GPS tozalangan) va akt (raqamli, bosma, imzolangan skan) — dalil zanjiri; aniqlik/masofa sifati; idempotentlik; qoralama PII'siz; HEMIS'ga push ixtiyoriy va navbat orqali (rate-limit qoidalari).

### Hozirgi holat → kerak
- Forma umuman yo'q (F2 ochiq masala 3); `POST /visits` bor, lekin foto/akt/yashash tekshiruvi/natija klassifikatori/idempotentlik/delete sababi yo'q.
- API izoh limiti 2000, UX 500 → yagona: UI 1000, API 1000 `[YANGI]`.
- UX §4.6 "sana davr ichida" va API "≤ 30 kun" — API qoidasi + yopiq davr ogohlantirishi.

---

## P6. Arizalar monitoringi — `/applications`

### 1) URL, maqsad, rollar
- **URL:** `/applications?view=by-tutor|all&faculty&year&direction&status&tutor&q&sort&page` · drawer `?tutor=`, `?app=`.
- **Savol:** "Talabalar ijtimoiy faollik arizalari o'z vaqtida baholanayaptimi va qaysi tyutorda tiqilib qolgan?"
- **Rollar (`applications.read`):** global — superadmin, admin, leadership, chair; dean — S; tyutor — O ("Arizalarim"). commission/prevention — yo'q (sidebar'da ham yo'q).

### 2) Ma'lumot manbalari
`GET /applications?view=by-tutor|all` (Sprint 3, B3) ← `social_applications`; HEMIS `/v1/tutor/social-activity/applications` + `directions` (tyutor JWT, tungi per tutor, Q-17). Tasdiqlash/rad — HEMIS'da (`criteria-approve/reject`, `application-approve/reject`), ERP faqat monitoring (v1). **Qamrov halolligi:** sahifa sarlavhasida "Manba: 34/214 tyutor (HEMIS tokeni bor)". Model qo'shimchasi: `education_year`, `group_id`, `direction_name`, `criteria_total`, `criteria_evaluated`.

### 3) Layout
**Kartalar (5):** Biriktirilgan talabalar (token bor tyutorlarda) · Ariza yuborgan talabalar (unique, %) · Yuborilgan arizalar · Baholangan `% ` · Kutilayotgan > 7 kun (danger). **Grafik:** 11 yo'nalish bo'yicha arizalar (gorizontal bar, yuborilgan vs tasdiqlangan juft; nima uchun: yo'nalishlar ko'p, solishtirish) + baholash vaqti medianasi (bitta raqam, sparkline 8 hafta).
**by-tutor ustunlari:** Tyutor (sticky, 240) · Fakultet (160) · Talabalar (96) · Yuborilgan (96) · Baholangan (96) · Tasdiqlangan (96) · Rad etilgan (96) · Baholash % (bar, 120) · Median kutish (kun, 104) · Manba yangilangan (nisbiy, 120). Token yo'q — qator kulrang, raqamlar `—`, standart filtr "Faqat ma'lumoti borlar" yoqilgan.
**all / tyutor ustunlari:** Talaba · Guruh · Yo'nalish · Yuborilgan sana · Holat (Qoralama/Yuborildi/Baholanmoqda/Tasdiqlandi/Rad etildi) · Ball · Kutish kunlari · [HEMIS'da ochish ↗].
**1280:** median ustuni yashirin. **390:** kartalar 2 ustun, ro'yxat kartalari (tyutor, baholash doirasi, kutilayotgan N).

### 4) Interaksiyalar
Karta "Kutilayotgan > 7 kun" → `?status=pending&waitGt=7&sort=-wait`. Qator → drawer (arizalar ro'yxati). Eksport CSV. Bulk yo'q (amal HEMIS'da). Klaviatura standart.

### 5) Holatlar
Birinchi marta: "Arizalar hali sinxronlanmagan (tyutor tokenlari orqali tungi yuklash)". Token yo'q (tyutor rejimi): "Arizalaringizni ko'rish uchun HEMIS login/parol bilan bir marta kiring" + [Login/parol bilan kirish]. Eskirgan: tyutor bo'yicha "Manba yangilangan" ustuni > 72 soat warning.

### 6) Mikro-matnlar
Sarlavha "Arizalar monitoringi" / "Arizalarim"; tavsif "Talabalar ijtimoiy faollik arizalari va ularning baholanishi"; manba nishoni "Manba: {n}/{N} tyutor (HEMIS tokeni bor)"; tugma "HEMIS'da ochish"; izoh "Tasdiqlash va rad etish HEMIS'da bajariladi".

### 7) Qabul mezonlari
1. **Given** 180 tyutorda token yo'q, **Then** ularning kataklari `—`, kartalar faqat 34 tyutor bo'yicha va buni matn bilan aytadi; jami "0 ariza" deb ko'rsatilmaydi.
2. **Given** commission roli, **When** `/applications`, **Then** 403, sidebar'da band yo'q.
3. **Given** dekan, **Then** faqat o'z fakulteti; fakultet filtri qulflangan.
4. **Given** baholash % saralash, **Then** `null` oxirida, tie `fullName`.
5. **Given** ariza 10 kun "Yuborildi", **Then** "Kutilayotgan > 7 kun" kartasida va qatorda danger.
**E2E:** `applications.spec.ts` — tokenli/tokensiz tyutorlar (HEMIS mock :3299 `social-activity`), tyutor rejimi, CSV.

### 8) Ilhom va yaxshilanish
- **Olindi:** kartalar (biriktirilgan, yuborilgan, baholangan, tasdiqlangan), tyutor bo'yicha jadval + baholash %, fakultet/yil filtri, CSV.
- **Yaxshilandi:** manba qamrovi oshkor (tokensiz = `—`, 0 emas); kutish vaqti va tiqilish; yo'nalishlar grafigi; HEMIS'ga chuqur havola.

### Hozirgi holat → kerak
- `/applications` sahifasi **yo'q**, sidebar'da havola bor → 404 (F-04). API ham yo'q. Sprint 3 gacha: sahifa "Sprint 3" EmptyState bilan bo'lishi (o'lik havola emas).

---

## P7. Tyutor shaxsiy kabineti — `/me`, `/me/students`, `/me/tasks` (+ "Tashriflarim" → `/visits`)

### 1) URL, maqsad, rollar
- **Savol:** "Bugun nima qilishim kerak va KPI'm qayerda?" — kabinet "hisobot" emas, **ish navbati**.
- **Rollar:** faqat `tutorId` bor foydalanuvchi; boshqalar → o'z bosh sahifasi. Hammasi scope `self`.

### 2) Ma'lumot manbalari
`GET /api/auth/me` → `tutorId` → `/tutors/:id`, `/tutors/:id/students`, `/visits?filter[tutorId]`, `/kpi/results/:tutorId?periodId`, `/kpi/submissions?mine` (Sprint 2), `/tutors/:id/tasks` (Sprint 3, token), `hemis_tutor_tokens` holati. HEMIS: tokenli tyutorda `task/list`, `statistics/dashboard` tungi.

### 3) Layout
**`/me` (Bosh sahifa):**
1. Salomlashish + `Tarix fak. · 4 guruh · 132 talaba` + `Ma'lumot: 09:10`.
2. **"Bugungi reja"** `[YANGI]` — 5 tagacha talaba: tashrif etilmagan, ustuvorlik = yuqori xavf → ijara → oxirgi tashrifdan eng ko'p kun; har qatorda [+ Tashrif]. Nima uchun: tyutorga "nima qilish"ni beradi, raqam emas.
3. **KPI kartasi** — aylana (KpiRing), toifa + "Oraliq/Yakuniy" (to'g'ri ton: oraliq — warning, yakuniy — success), dalillar `9/13`, qaytarilgan ⚠, muddat "25.12 (6 kun)", [Dalillarni to'ldirish] [Batafsil].
4. **Tashrif qamrovi** — `111/132 · 84%` progress, 80% (maks) va 10% (chegara) belgilari; "Maksimal ballgacha 0 ta tashrif qoldi" / "…gacha 6 ta".
5. **"E'tibor talab qiladi"** — qaytarilgan dalil, past davomat (< 75%, filtr bilan), yuqori xavf, token muddati.
6. Kichik kartalar: Davomat · GPA · Vazifalar `4/6` (token) · HEMIS ulanishi.
- **390 tartibi:** Bugungi reja → Qamrov → E'tibor → KPI → kartalar; pastki yopishqoq [+ Tashrif]. **1440:** 2 ustun (chap: Bugungi reja + E'tibor; o'ng: KPI + Qamrov), pastda kartalar. **1280:** xuddi shu, kartalar 2×2.
**`/me/students`:** tez chiplar: Tashrif etilmagan · Ijarada · Yuqori xavf · Past davomat; ustunlar P2 Tab 2.2 (tyutorga ijtimoiy toifa ko'rinadi — O) + qatorda [+] ikonka (tashrif); **bulk:** "Belgilarni tahrirlash" (smena, turar joy — `POST /students/profile-ext/bulk`, ≤ 200, oldindan ko'rish "{n} talabaga qo'llanadi", audit). Eksport CSV (o'z talabalari, kontaktlarsiz standart).
**`/me/tasks`:** Vazifa · Muddat · Holat · Manba (HEMIS System Task) · [HEMIS'da ochish ↗]; faqat o'qish; token yo'q — bo'sh holat + login taklifi.

### 4) Interaksiyalar
"Bugungi reja" qatori → P5 (`?student=`), saqlagach ro'yxat yangilanadi. KPI → `/kpi/my?tab=result`. Klaviatura: `N`, `G` keyin `S` — Talabalarim `[YANGI]`.

### 5) Holatlar
Guruh biriktirilmagan — "Sizga hali guruh biriktirilmagan. Bu HEMIS'dagi tyutor biriktirishidan olinadi." + "Xato bo'lsa fakultet mas'uliga murojaat qiling". KPI davri yo'q — "Hozir ochiq KPI davri yo'q". Davr yopiq — KPI "Yakuniy", dalil tugmasi yashirin. Token eskirgan — warning "HEMIS ulanishi muddati tugagan — vazifalar yangilanmayapti".

### 6) Mikro-matnlar
"Assalomu alaykum, {ism}" · "Bugungi reja" · "Bu hafta tashrif etilishi kerak bo'lganlar" · "Rejada hech kim yo'q — barcha talabalarga tashrif etilgan" · "Maksimal ballgacha {n} ta tashrif qoldi" · "Belgilar {n} ta talabaga qo'llandi".

### 7) Qabul mezonlari
1. **Given** tyutor kirdi, **Then** `/` → `/me`, LCP ≤ 1.8 s (local).
2. **Given** KPI `final`, **Then** nishon "Yakuniy" success tonda.
3. **Given** 21 etilmagan, 3 tasi yuqori xavf va ijarada, **Then** "Bugungi reja" birinchi 3 qatori shular.
4. **Given** bulk 30 talaba "Smena 2", **Then** bitta tasdiq, 30 audit (yoki bitta bulk audit + ro'yxat), 409 bo'lganlar alohida ko'rsatiladi.
5. **Given** "7 ta talaba past davomatda" havolasi, **Then** ro'yxat `lowAttendance=1` bilan aynan 7 qator (saralash emas, filtr).
**E2E:** `me.spec.ts` — J-T2 to'liq (kabinet → reja → tashrif → qamrov yangilandi), bo'sh holat (biriktirilmagan tyutor), mobil.

### 8) Ilhom va yaxshilanish
- **Olindi:** tyutor.hemis.uz tyutor ko'rinishidagi statistik dashboard g'oyasi, System Task.
- **Yaxshilandi:** raqamlar o'rniga ustuvorlashtirilgan ish navbati; KPI chegaralariga masofa amaliy son bilan; bulk belgilar (Excel o'rnini bosadi).

### Hozirgi holat → kerak
- KPI nishoni `tone="warning"` ham "Yakuniy" uchun → bug (F-07).
- "Past davomat" havolasi `?sort=attendance` (filtr emas) → `lowAttendance=1`.
- "Bugungi reja", [+ Tashrif], bulk belgilar, eksport yo'q; Vazifalar kartasi `—` qattiq yozilgan; `/me/tasks` Sprint 3 bo'sh holat (OK, matn saqlanadi).
- Fixture manba.

---

## P8. Bildirishnomalar — `/notifications` + qo'ng'iroq popover

### 1) URL, maqsad, rollar
- **URL:** `/notifications?filter=sla|returned|result|sync|anomaly|visit|system&unread=1&page`.
- **Savol:** "Mendan nima kutilmoqda va nima o'zgardi?"
- **Rollar:** har autentifikatsiyalangan foydalanuvchi, **faqat o'ziniki** (`user_id = session.userId` servisda).

### 2) Ma'lumot manbalari
`GET /notifications` (`meta.unread`), `POST /notifications/read` (`{ids}` yoki `{all:true, before}`), `GET /announcements`. Jadval `notifications` (ARCH #62). Yangi turlar `[YANGI]`: `visit_push_failed`, `assignment_changed` (talaba biriktirildi/olib tashlandi), `token_expiring`, `act_missing`. Yangilanish: sahifa navigatsiyasida + ko'rinib turgan tabda 60 s polling (`document.visibilityState`), WebSocket yo'q. Saqlash 90 kun.

### 3) Layout
Popover (380 px): oxirgi 10, guruhlangan "Bugun / Kecha / Avvalroq", [Hammasini o'qilgan qilish], [Barchasi]. Nishon `1…99`, ko'p bo'lsa `99+`.
Sahifa: filtr chiplari + "O'qilmaganlar" toggle; ro'yxat qatori: o'qilmagan nuqta · tur ikonka+matn · sarlavha · matn (2 qator) · nisbiy vaqt (tooltip aniq) · → havola. **1280/1440:** markaziy ustun 720 px. **390:** to'liq ekran ro'yxat, popover o'rniga sahifaga o'tadi.

### 4) Interaksiyalar
Qator → havola (drawer bilan, masalan `/kpi/my?submission=`) + o'qilgan. "Hammasini o'qilgan qilish" — tasdiqsiz, toast "{n} ta o'qilgan qilindi · [Qaytarish]" (10 s). Bulk: checkbox → o'qilgan/o'qilmagan. Eksport yo'q. Klaviatura: `J/K`, `Enter`, `E` — o'qilgan `[YANGI]`.

### 5) Holatlar
Bo'sh: "Yangi bildirishnoma yo'q". Filtr natijasiz: "Bu turdagi bildirishnoma yo'q". Havola obyekti endi scope'da emas — 404 sahifa (bildirishnoma o'zi ko'rinadi). Xato — panel + requestId.

### 6) Mikro-matnlar (domen katalogi, UX §5.5 ga qo'shimcha)
| Tur | Sarlavha | Matn |
|---|---|---|
| assignment_changed | Yangi talaba biriktirildi | {ism} ({guruh}) sizga biriktirildi. Birinchi tashrifni rejalashtiring |
| visit_push_failed | Tashrif HEMIS'ga yuborilmadi | {sana} dagi tashrif ({ism}) — xato. ERP'da saqlangan, qayta urinish avtomatik |
| token_expiring | HEMIS ulanishi tugayapti | Tokeningiz {soat} soatdan keyin tugaydi. Login/parol bilan qayta kiring |
| act_missing | Tashrif akti yuklanmagan | {ism} tashrifi akti 7 kun ichida yuklanishi kerak ({qoldi} kun qoldi) |
| anomaly (admin) | Ma'lumot anomaliyasi | Tyutor {ism}: 260 talaba / me'yor 150 |

### 7) Qabul mezonlari
1. **Given** foydalanuvchi A, **When** B bildirishnomasi id'sini `read` qiladi, **Then** 404, hech narsa o'zgarmaydi.
2. **Given** 150 o'qilmagan, **Then** nishon "99+", `aria-label` "150 ta o'qilmagan bildirishnoma".
3. **Given** "Hammasini o'qilgan qilish" → [Qaytarish] 10 s ichida, **Then** holat tiklanadi.
4. **Given** production rejimi, **Then** mock hech qachon ko'rinmaydi.
5. **Given** tab yashirin, **Then** polling to'xtaydi (tarmoq jurnalida so'rov yo'q).
**E2E:** `notifications.spec.ts` — popover, filtr, o'qilgan, deep link drawer.

### 8) Ilhom va yaxshilanish
- **Olindi:** tyutor.hemis.uz yuqori bildirishnoma banneri; kpi-nsuni bildirishnoma flaglari (email/telegram).
- **Yaxshilandi:** amalga yo'naltiruvchi chuqur havolalar, tur bo'yicha filtr, undo, polling faqat ko'rinadigan tabda.

### Hozirgi holat → kerak
- `listNotifications` dev'da mock, prod'da bo'sh; `markRead` yo'q; `session` ishlatilmaydi (TODO) → B3 `server/notify` + `POST /notifications/read`.
- Domen turlari (`assignment_changed`, `visit_push_failed`, `token_expiring`, `act_missing`) yo'q.

---

## 9. Eng muhim topilmalar (kod va hujjatlardan) — egasi bilan

| ID | Topilma | Ta'sir | Egasi | Talab |
|---|---|---|---|---|
| F-01 | Barcha F2 sahifalari (`/tutors`, `/tutors/[id]`, `/students/[id]`, `/visits`, `/me*`) `DATA_SOURCE="fixture"` — sintetik ma'lumot; `/api/v1/tutors|students|visits` servislari tayyor, lekin ulanmagan | BRIEF "demo ma'lumot" anomaliyasining aynan takrori | F2 (+B3) | loader'lar servisga; fixture faqat `/dev/*`; `(app)` da fixture import bo'lsa lint/test xatosi |
| F-02 | Qamrov uch xil hisoblanadi: fixture "umuman tashrif bo'lganmi", API o'quv yili oynasi, KPI 1.1 davr oynasi | bir ekranlarda turli raqamlar → ishonch yo'qoladi | B3, F2 | yagona ta'rif (P4 §2), `period=kpi:<id>` |
| F-03 | "Ijtimoiy toifa" `students.read` ga ko'rinadi (pasport kartasi va talabalar jadvali), RBAC §5.2 da u `read_sensitive` | PII sizishi (leadership/commission) | B3 (DTO kesish), F2 | server DTO'dan olib tashlash + UI |
| F-04 | Sidebar `/applications` va dashboard drill-down `/monitoring/*` → 404 (sahifalar yo'q) | o'lik havolalar | F2 | sahifalar yoki EmptyState "Sprint N" |
| F-05 | Tashrif formasi yo'q; tyutor rejimida [+ Tashrif] yo'q — asosiy tyutor oqimi (J-T2) ishlamaydi | KPI 1.1 ma'lumoti kiritilmaydi | F2, B3 | P5 |
| F-06 | HEMIS `visit-create` aslida yashash anketasini yangilaydi (`_student_living_status`, `_accommodation`, `current_*`) — bizning `visits` modelida bu yo'q | push mapping imkonsiz, yashash tasdig'i yo'qoladi | B1, B3 | `living_check jsonb` |
| F-07 | `/me` KPI nishoni "Yakuniy" uchun ham `warning` ton | UX §3.7 ga zid | F2 | success |
| F-08 | Talaba darajasida davomat/qarz ma'lumot modeli yo'q (`monitoring_snapshots` da `student` scope yo'q, `students` da faqat `gpa`); `student-subject-debts` PINFL talab qiladi, PINFL saqlanmaydi | talaba kartochkasi Davomat/O'zlashtirish tablari bo'sh qoladi | B1 | `student_metrics` |
| F-09 | Geolokatsiya faqat secure context'da: `127.0.0.1` ishlaydi, telefon LAN IP orqali — ishlamaydi | local mobil sinov chalg'itadi | F2, E1 | Playwright mock; UI xabari; real telefon — HTTPS (Q-01) |
| F-10 | Foto/akt, idempotentlik, o'chirish sababi yo'q; `DELETE /visits` sababsiz | dalil zanjiri va anti-fraud zaif | B1, B3 | P5 model qo'shimchalari |
| F-11 | O'rtacha yuklama (91) outlier'ni yashiradi; "qizil guruh" 15% va risk 7% chegaralari UI kodida qattiq | noto'g'ri xulosa | F2, B3 | median + `risk-rules` |
| F-12 | Bildirishnomalar `session` bo'yicha cheklanmagan (TODO), `markRead` yo'q | prod'da funksiya yo'q | B3, F1 | `server/notify` |
| F-13 | UX izoh limiti 500, API 2000 | nomuvofiq validatsiya | Q | 1000/1000 |

## 10. Q uchun qaror takliflari (standart — javobgacha shu)
1. **D-taklif-1:** qamrov yagona ta'rifi (P4 §2) — standart qabul.
2. **D-taklif-2:** `/visits/new`, `/visits/[id]/edit` yo'llari (D-33 ga qo'shimcha); tyutor profili tablari `applications`, `history`; talaba kartochkasi `?tab=`.
3. **D-taklif-3:** `visits` model qo'shimchalari + `visit_files` + `student_metrics`; flaglar `visits.act_required`, `visits.photo_required` (o'chiq).
4. **D-taklif-4:** foto ko'rish = `students.read_sensitive` + audit `visit.photo.view`.
5. **D-taklif-5:** CSV ajratgich `;` + BOM (uz-UZ Excel).
6. **D-taklif-6:** "Uzoq" chegarasi 3 km (`app_settings.visits.far_km`), aniqlik chegaralari 100/1000 m.

## 11. E2E to'plami (E1, `tests/e2e/people-visits/*`, Q bilan)
Muhit: `npm run dev` (127.0.0.1:3200, PGlite), `npm run mock:hemis` (:3299), `npm run db:seed:demo`; rollar test-sessiya orqali (favqulodda login faqat env bilan). HEMIS'ga haqiqiy so'rov yo'q.
Spec'lar: `tutors-list`, `tutor-card`, `student-card`, `visits-list`, `visit-create`, `applications`, `me`, `notifications` + umumiy `consistency.spec.ts`: bitta tyutorning qamrovi `/tutors`, `/tutors/[id]`, `/visits`, `/me` da bir xil (F-02 regressiya testi) va `(app)` sahifalarida "Demo ma'lumot" nishoni yo'q (F-01).
