# Ma'lumot manbasi xaritasi (SOURCE-MAP) — har sahifa / tab / karta / grafik / ustun

Muallif: D-MAP (Staff Data Engineer) · 2026-12-11 · holat: **v1, ijro uchun asos** (kod yozilmagan).
Asos: `docs/reference/hemis-openapi.json` (`python3 -I` bilan tahlil), BRIEF "FAQAT REAL MA'LUMOT" (D-62) va
"HEMIS rate-limit — DIREKTOR QOIDALARI", ARCH §3.1/§6/§9/§10, `docs/pages/*.md`, `src/db/schema/*`,
`src/server/sync/resources/*`, `src/server/monitoring/*`, `src/components/**`, lokal baza (`/api/dev/sync`).

**Qoida (D-62):** har raqam = lokal bazadagi HEMIS sinxroni natijasi yoki ERP'ning o'z yozuvi. Manba yo'q/sinxronlanmagan →
soxta 0 emas, `null` + "Sinxronlanmagan: <sabab>" (sabab kodlari §7). Sahifa HEMIS'ni chaqirmaydi (BRIEF 2).

Belgilar: **Hozir** — ✅ real va to'g'ri · ⚠️ real, lekin noto'g'ri semantika/qisman · ❌ manba yo'q (bo'sh/"—") ·
🧪 mock/sintetik (D-62 bo'yicha olib tashlanadi). **P0** — hozir noto'g'ri raqam ko'rsatadi yoki asosiy sahifani bloklaydi;
**P1** — Sprint 2 dashboard/monitoring to'liqligi; **P2** — keyin. Hajm: sahifalar × 0,5 s (`HEMIS_MAX_RPS=2`), `limit=200`.

---

## 0. Lokal baza tekshiruvi (2026-12-11 ~00:15 Toshkent)

- Birinchi urinishda `/api/dev/sync` → 500 "PGlite failed to initialize properly" (dev server qayta ishga tushgan payt);
  so'ng boshqa jarayon boshlagan `runSyncChain(full)` tugadi (19:15:39–19:17:07 UTC, **students full = 66 s** — §2 bahosi bilan mos).
- `GET /api/dev/sync` counts: **departments 106, groups 1913, employees 1384, tutors 58, students 17070** ✅;
  `tutor_links: success, note no_tutor_pin` → `tutor_students` / `tutor_groups` **bo'sh** (tasdiqlandi: `tutors.avgLoad=0, underloaded=58,
  visits.assignedStudents=0`). Shu sabab tyutor kesimidagi BARCHA ko'rsatkichlar (yuklama, qamrov, monitoring 9 tab, KPI) hozir manbasiz.
- `GET ?overview=1` (real): jami 17070 (♀13427 / ♂3643) ✅; to'lov: kontrakt 13878 / grant 3192 ✅; ijtimoiy toifa 8 kod ✅;
  viloyat (h_soato) ✅ (111 "Ko'rsatilmagan"); kurslar 1–6 ✅; fakultetlar ✅.
  **Xatolar (tasdiqlandi):** `living` = 100% "Ko'rsatilmagan" (17070) — §1(2); `inactive = 0` (status=11 filtri, §1(5));
  **GPA bimodal**: `<2.4` — 5410, `2.4–2.99` — 179, `3.0–3.49` — 669, `≥3.5` — 10812 → `avg_gpa = 0` (baholanmagan, asosan 1-kurs
  ≈ 4262) "past GPA" deb sanalmoqda va o'rtachani (2,83) tushirmoqda. Qoida (P0): `avg_gpa <= 0` → `gpa = null` ("Baholanmagan").
- Klassifikatorlar (97 ta) bor: `h_accommodation 5`, `h_student_living_status 3`, `h_student_status 10`, `h_social_category 9`,
  `h_poverty_level 5`, `h_expel_reason 12`, `h_contract_type 10`, `h_contract_summa_type 2`, `h_student_roommate_type 6`, `h_course 6`, `h_soato 272`.

---

## 1. Oltita asosiy aniqlash (aniq javoblar)

### (1) Tyutor ↔ talaba / guruh bog'lanishi
- Backend API'da (`/v1/data/*`) tyutor–guruh biriktirishini **qaytaradigan endpoint YO'Q**: `group-list` maydonlari —
  `id, name, educationLang, department, specilaty, _curriculum, active` (tyutor yo'q); `employee-list` (`EmployeeMeta`) —
  PINFL yo'q (`passport_pin` faqat **filtr**, `hash` — pasport ma'lumotining sha256, teskari olinmaydi); `student-list` /
  `student-info` (`StudentMeta`) javobida ham tyutor maydoni yo'q.
- HEMIS bog'lanishni talabada saqlaydi, lekin faqat **filtr** sifatida ochadi: `GET /v1/data/student-list?tutor_pin=<tyutor PINFL>`.
  Ya'ni tyutor PINFL'i ma'lum bo'lsa — 1 tyutor = ⌈talabalar/200⌉ ≈ 1 sahifa (58 tyutor ≈ 58–70 so'rov ≈ 35 s).
- Tutor API (tyutor JWT): `GET /ver1/tutor/profile/groups` → `groups[]{id,name,department,education_form,current_semester,students_count}`
  — **avtoritativ** tyutor→guruh ro'yxati; `/ver1/tutor/student/visit-list` → tyutor talabalari (id) + tashriflar.
  `GET /ver1/tutor/statistics/leaderboard` (istalgan **bitta** tyutor tokeni) → BARCHA tyutorlar uchun
  `tutor_id, tutor_name, groups_count, students_count` — biriktirish to'liqligini tekshirish (checksum) uchun, guruh id'larisiz.
- **Qaror taklifi (prioritet tartibida):**
  1. `tutor_pin` yo'li: tyutor PINFL'ini olish manbasi — (a) B2 OAuth callback'da `/oauth/api/user` javobida `pinfl`/`passport_pin`
     maydoni bormi — **faqat kalit nomini** (qiymatsiz) logga yozib tekshirish (Q-02a); bor bo'lsa — PINFL secret-box bilan
     shifrlangan holda `tutors.pinfl_enc` (yangi ustun, D-63 kabi PII qarori kerak) yoki faqat login paytida bir martalik
     `student-list?tutor_pin` → `tutor_students(source=hemis_tutor_pin)`. (b) Admin UI'da tyutor PINFL'ini kiritish (shifrlangan).
  2. Tokeni bor tyutorlar: `profile/groups` → `tutor_groups(source=hemis_tutor_api)` → mavjud `groupDerivedLinks` (B1) talabalarni yoyadi.
  3. Qolganlar: admin qo'lda guruh biriktiradi (`tutor_groups source=manual`, `/tutors/[id]?tab=groups`). Demo bog'lash YO'Q.
  4. Nazorat: `leaderboard.students_count` vs bizdagi `count(tutor_students)` farqi → `anomalies(rule=tutor_link_mismatch)`.
  UI: biriktirish yo'q tyutor → "Biriktirilmagan" pill; tyutor kesimidagi agregatlar `meta.coverage {linkedTutors, totalTutors}`.

### (2) Yashash joyi (`_student_living_status` / `_accommodation`)
- `student-list` va `student-info` (ikkalasi `StudentMeta`) qaytaradi: `accommodation{code,name}`, `socialCategory`, `povertyLevel`,
  `province/district/terrain` (doimiy manzil). **`studentLivingStatus` / `_student_living_status`, `geo_location`, `roommate_count`,
  `current_*`, `phone`, `parent_phone` — QAYTARMAYDI.** `student-info` ning `student-list` dan farqi yo'q → 17 070 × `student-info`
  so'rash **befoyda va taqiqlanadi**.
- `_student_living_status` (yashil/sariq/qizil hudud holati), `geo_location`, `roommate_count`, `current_*` — faqat Tutor API:
  `/ver1/tutor/student/view` (per-talaba) va **`/ver1/tutor/student/visit-list?expand=studentLivingStatus,accommodation,currentDistrict,tutorVisits`**
  (per-tyutor ro'yxat — afzal), agregat: `/ver1/tutor/statistics/dashboard?expand=living_status_statistics,accommodation_statistics`.
- **Hozirgi xato (P0):** `students.ts` sinxroni `livingStatusCode`/`geoLat/Lng`/`roommateCount` ni `student-list` dan o'qishga
  urinadi → doim `null`. `overview-real.ts` "Yashash joyi" donutini `living_status_code` + `h_student_living_status` bilan quradi →
  100% "Ko'rsatilmagan". To'g'risi: "Yashash joyi (turar joy turi)" = `students.accommodation_code` + `h_accommodation`
  (17 070 ning hammasi uchun manba bor); "Yashash holati (yashil/sariq/qizil)" = `living_status_code` faqat Tutor API'dan,
  qamrov belgisi bilan ("Ma'lumot k/58 tyutor talabalarida").

### (3) Davomat
- Agregat: `GET /v1/data/attendance-stat?group_by=group&date_from=&date_to=` → har guruh (va sana) uchun
  `students, lessons, absent_on (sababli), absent_off (sababsiz), on_percent, off_percent, total_percent`. `group_by=department|university` ham bor.
- Talaba darajasi: `GET /v1/data/student-absence-count-list` (joriy semestr: `absent_sababli, absent_sababsiz, total_absences`, `group_id`)
  — 86 sahifa; "past davomat" ro'yxati: `GET /v1/data/student-debt-stats?type=2&list=1&min_hours=N` (N soat va undan ko'p qoldirganlar).
- `attendance-list` (har dars × talaba) — **ishlatilmaydi** (hajm juda katta). `daily-absence` — kunlik umumiy statistika (1 so'rov) — faqat tekshiruv.
- Tyutor kesimi: guruh agregati × `tutor_groups` (yoki talaba darajasidagi qoldirishlar × `tutor_students`). Formula DQ-04 (bitta `attendancePct`).
  Ochiq: `attendance-stat` sana bo'yicha qator qaytaradimi yoki oraliq yig'indisini — **1 sahifa probe** (B1, dev route orqali) kerak.

### (4) Kontrakt to'lov darajasi
- `GET /v1/data/contract-list?_education_year=<yil>` → `items[]{id,_student,key,_education_year,_data[],…}` + `attributes` (kalit→yorliq).
  **Summa/to'langan maydon nomlari OpenAPI'da yozilmagan** (`_data` = attribute massivi) → B1 birinchi sahifadan faqat `attributes`
  kalitlarini (qiymatsiz) `sync_runs.note`/log'ga yozadi, keyin mapping (summa, to'langan, qarz, `_contract_type` 001–005).
  Hajm ≈ kontrakt talabalar / 200 ≈ 60 sahifa ≈ 30 s (kunlik 04:10).
- Muqobil (faqat tokenli tyutorlar): `/ver1/tutor/contract/list|debtors`, `statistics/dashboard?expand=contracts` (`paid_summa, debt_summa`).
- Bucketlar DQ-01 (kesishmaydigan): `0`, `(0;25)`, `[25;50)`, `[50;75)`, `[75;100)`, `100`; jami % = Σto'langan/Σsumma.

### (5) Chetlatilganlar
- `student-list` **standart filtri `_student_status=11` (o'qimoqda)** — chetlatilgan/akademik ta'tildagi/bitirgan talabalar umuman kelmaydi.
  Hozirgi `students.hemis_active=false` = "oxirgi full sinxronda ko'rilmagan" — bu chetlatilgan + ta'til + bitirgan + ko'chgan aralashmasi.
  **Overview "Chetlatilgan" kartasi (`inactive`) — noto'g'ri semantika (P0).**
- To'g'ri manba: `GET /v1/data/student-meta-log-list?_education_year=<yil>&_student_status=<h_student_status: chetlatilgan kodi>`
  (`_student, _group, _student_status, _status_change_reason, created_at`) — "o'quv yilida chetlatilganlar" sanasi va sababi bilan;
  inkremental `created_at_from`. Joriy holat uchun `student-list?_student_status=-1&updated_at_from=<kursor>` (faqat o'zgarganlar).
  Kodlar `classifiers(h_student_status)` dan (kod qattiq yozilmaydi). Buyruqlar (`/v1/student/decree`) — faqat talaba tokeni → ishlatilmaydi.

### (6) Tyutor tashriflari va vazifalari
- Ha — faqat Tutor API (tyutor JWT): tashriflar `/ver1/tutor/student/visit-list?expand=tutorVisits` (`tutorVisits[]{id,_student,current_address,geolocation,comment,created_at}`),
  vazifalar `/ver1/tutor/task/list` (`id,title,status,priority,due_at,created_at`), ijtimoiy faollik `/v1/tutor/social-activity/applications`,
  foydalanish reytingi `/ver1/tutor/statistics/rating|leaderboard`. Backend `/v1/data/*` da muqobil yo'q.
- **Nima qilamiz:** (a) ERP `visits` — asosiy manba (tyutor ERP'da yozadi, ixtiyoriy HEMIS'ga push); (b) `hemis_tutor_tokens` (B2, mavjud jadval) bor
  tyutorlar uchun tungi `tutor_api` resursi (tyutor bo'yicha 1 rps navbat, global limitator) — HEMIS tashriflari `visits(source=hemis, hemis_visit_id)`,
  vazifalar yangi `tutor_tasks` jadvali; (c) tokeni yo'q tyutor → katak `—` + "HEMIS tyutor kabineti ulanmagan", qamrov "k/58", tartibda oxirida;
  (d) `leaderboard` (bitta token bilan) — hamma tyutorlar uchun `scores.visit/task/login/coverage/consistency` — **ball**, son emas: faqat
  "HEMIS foydalanish reytingi" ustuni sifatida, KPI'ga aralashtirilmaydi (BRIEF). Token muddati 2 kun — refresh faqat faol tyutorda (BRIEF 7).

---

## 2. HEMIS endpoint katalogi (ishlatiladiganlari) va hajm byudjeti

| # | Endpoint (token) | Kerakli maydonlar | Bizdagi jadval.ustun | Resurs (mavjud/yangi) | Hajm (sahifa × 0,5 s) | Jadval |
|---|---|---|---|---|---|---|
| E1 | `department-list` (B) | id, name, structureType, parent | `departments.*` | `departments` ✅ | 1 → 0,5 s | haftalik |
| E2 | `group-list` (B) | id, name, department, specilaty, educationLang, _curriculum | `groups.*` | `groups` ✅ | 10 → 5 s | kunlik |
| E3 | `classifier-list` (B) | classifier, options{code,name} | `classifiers` | `classifiers` ✅ | 1–3 → ≤ 2 s | haftalik |
| E4 | `employee-list?type=all` (B) | id, full_name, department, staffPosition, employeeStatus, gender, image | `employees.*`, `tutors` | `employees` ✅ | 7 → 3,5 s | kunlik |
| E5 | `student-list` (B, status=11) | id, student_id_number, gender, department, group, level, semester, educationForm/Type, paymentForm, socialCategory, povertyLevel, **accommodation**, studentStatus, province, district, terrain, avg_gpa, updated_at, hash | `students.*` | `students` ✅ (kengaytirish) | full 86 → 43 s; inkr. 1–3 | 2 soat inkr., tun full |
| E6 | `student-list?_student_status=-1&updated_at_from` (B) | studentStatus | `students.student_status_code` (+ statusi o'zgarganlar) | `students` rejimi **yangi** | inkr. 1–5 → ≤ 3 s; birinchi marta ~150–300 → ≤ 150 s (tunda) | 2 soat |
| E7 | `student-meta-log-list` (B) | _student, _education_year, _semester, _level, _group, _payment_form, _student_status, _status_change_reason, created_at | yangi `student_status_events` | `student_meta_log` **yangi** | joriy o'quv yili ~35k → 175 → 90 s (bir marta), keyin `created_at_from` 1–5 | kunlik 03:20 |
| E8 | `student-gpa-list?_education_year` (B) | _student, gpa, credit_sum, subjects, **debt_subjects**, level, educationYear | `students.gpa`, yangi `student_academic(debt_subjects, gpa_year)` | `student_gpa` **yangi** | 86 → 43 s | kunlik 04:30 |
| E9 | `student-debtor-count` (B) | total_students, debtor_students, by_department[] | `monitoring_snapshots academic.*` (university/faculty) | `academic_stats` **yangi** | 1 → 0,5 s | kunlik |
| E10 | `attendance-stat?group_by=group&date_from&date_to` (B) | group, date, students, lessons, absent_on/off, *_percent | yangi `attendance_group_daily` | `attendance` **yangi** | 1 kun ≈ 10 → 5 s; semestr backfill ≈ 80 kun × 10 = 800 → 400 s (bir marta, tunda) | kunlik 22:00 |
| E11 | `student-absence-count-list` (B) | student_id, group_id, absent_sababli, absent_sababsiz, total_absences | yangi `student_absence(semester)` | `attendance` **yangi** | 86 → 43 s | kunlik 22:00 |
| E12 | `student-debt-stats?type=2&list=1&min_hours=N` (B) | talabalar ro'yxati | `student_absence.low_flag` | `attendance` **yangi** | ~5–15 → ≤ 8 s | kunlik |
| E13 | `contract-list?_education_year` (B) | _student, _data (summa/to'langan — probe), attributes | yangi `student_contracts` | `contracts` **yangi** | ~60 → 30 s | kunlik 04:10 |
| E14 | `student-certificate-list` (B) | _student, certificateType/Name/Grade, valid_until, active | `student_profile_ext.language_cert` | `certificates` **yangi** | ~5–20 → ≤ 10 s | haftalik |
| E15 | `student-stats?group_by=gender|payment_form|level|department|education_form` (B) | count, total | — (faqat **tekshiruv**: lokal agregat = HEMIS agregat) | `validate` **yangi** | 5 → 2,5 s | har full'dan keyin |
| E16 | `student-count-by-shift` (B) | morning/afternoon/unknown count, districts | `monitoring_snapshots students.shift_*` (university) | `shift_stats` **yangi** (P2) | 1 → 0,5 s | haftalik |
| T1 | `/ver1/tutor/profile/groups` (T) | groups[].id, students_count | `tutor_groups(source=hemis_tutor_api)` | `tutor_api` **yangi** | 1/tyutor | tun 02:30–05:00 |
| T2 | `/ver1/tutor/student/visit-list?expand=…` (T) | id, _student_living_status, _accommodation, currentDistrict, tutorVisits[] | `students.living_status_code, current_district_code`, `visits(source=hemis)` | `tutor_api` | 1–3/tyutor (`per_page`) | tun |
| T3 | `/ver1/tutor/task/list` (T) | id, title, status, priority, due_at, created_at | yangi `tutor_tasks` | `tutor_api` | 1–2/tyutor | tun |
| T4 | `/v1/tutor/social-activity/applications` + `/directions` (T) | ariza, yo'nalish, status, ball | `social_applications`, yangi `social_directions` | `tutor_api` | 1–3/tyutor | tun |
| T5 | `/ver1/tutor/statistics/leaderboard` (T, 1 ta token) | tutor_id, groups_count, students_count, scores.* | yangi `tutor_hemis_usage` | `tutor_api` | 1–2 | kunlik |
| — | Tutor API jami | | | | ~6–9 so'rov × tokenli tyutorlar (58 → ~450 → ~225 s) | |

**Tungi to'liq byudjet:** Backend ≈ 45+5+3+43+43+43+5+43+8+30+10+3 ≈ **~285 s (~5 daq)** + Tutor API ≤ ~4 daq; birinchi backfill'lar
(meta-log 90 s, davomat semestr 400 s, status=-1 ≤ 150 s) bir martalik, 02:00–05:00 oynasiga bemalol sig'adi. **Per-talaba
endpointlar (`student-info`, `student/view`, `student-subject-debts`, `attendance-list`) ishlatilmaydi** — barcha kerakli maydon ro'yxat
endpointlarida bor. Istisno kerak bo'lsa — faqat inkremental, `QUESTIONS.md @Direktor` orqali.

---

## 3. Mavjud `students` ustunlari: HEMIS haqiqatan beradimi

| Ustun | Sinxron manbasi (kod) | `student-list` beradimi | Holat | Harakat |
|---|---|---|---|---|
| gender_code, group_id, faculty_id, level_code, semester_code, education_form/type_code, payment_form_code, province_code, district_code, student_id_number, full_name, image_url, birth_year | `students.ts` | ha | ✅ | — |
| gpa | `avg_gpa` | ha | ⚠️ `0` = baholanmagan (≈5 ming), shkala 5 ballik ko'rinadi (≥3,5 — 10812) | **P0** `gpa()` da `<=0 → null` |
| social_category_code | `socialCategory` | ha | ✅ | — |
| accommodation_code | `_accommodation ?? accommodation` | ha (`accommodation`) | ✅ (dashboard ishlatmaydi!) | Overview "Yashash joyi" shu ustunga o'tadi (P0) |
| student_status_code | `studentStatus` | ha, lekin faqat `11` keladi | ⚠️ | E6/E7 (P0) |
| living_status_code | `_student_living_status ?? studentLivingStatus` | **yo'q** | ❌ doim null | T2 (P1); hozircha UI "Tutor API orqali — ulanmagan" |
| geo_lat/lng, roommate_count, current_district_code | `geo_location`, `roommate_count` | **yo'q** | ❌ doim null | T2 / `student/view` emas (P2) |
| phone_enc, parent_phone_enc, current_address_enc | — | **yo'q** | ❌ | faqat tyutor kiritadi yoki Tutor API (`read_sensitive`) — P2 |
| povertyLevel, terrain, citizenship, specialty | — | ha | yo'q ustun | `poverty_level_code`, `terrain_code` qo'shish (P2, ijtimoiy himoya tabi) |

---

## 4. Sahifalar bo'yicha xarita

Ustunlar: **Element** · **Manba** (HEMIS endpoint.maydon yoki ERP) · **Bizda** (jadval.ustun) · **Hozir** · **Yetishmasa** (resurs/servis) · **P**.

### 4.0 Qobiq (barcha sahifalar)
| Element | Manba | Bizda | Hozir | Yetishmasa | P |
|---|---|---|---|---|---|
| Topbar "Oxirgi sinxron: HH:MM" | ERP | `sync_runs` (oxirgi success, resurs bo'yicha) | ❌ yo'q | B3 `GET /api/v1/sync/status`; F1 indikator | P0 |
| Har ro'yxatda "ma'lumot holati" (asOf) | ERP | `max(students.synced_at)` / resurs `sync_cursors.last_success_cursor` | ⚠️ faqat overview | B3 `meta.asOf, meta.sources[]` har API'da | P0 |
| Bildirishnoma qo'ng'irog'i | ERP | jadval yo'q | 🧪 `shell/notifications/mock.ts` | B1 `notifications` jadvali (ARCH §6), B3 API; bo'sh holat | P1 |

### 4.1 `/` — rolga qarab redirect (ma'lumot yo'q) ✅

### 4.2 `/dashboard/overview` (Umumiy) — namuna: `overview-real.ts` + `data.server.ts`
| Element | Manba | Bizda | Hozir | Yetishmasa | P |
|---|---|---|---|---|---|
| K1 Jami talabalar ♀/♂ | E5 `gender` | `students.gender_code` (`hemis_active`) | ✅ | E15 bilan tekshiruv (`student-stats?group_by=gender` = lokal) | — |
| K2 Uyga tashrif qamrovi X/Y, bajarilmagan | ERP `visits` + T2 | `visits`, `tutor_students` | ⚠️ maxraj 0 (biriktirish yo'q) → "0/0" | Biriktirish (§1.1); 0 bo'lsa "Biriktirish yo'q" holati, `0%` emas | P0 |
| K3 Past davomat (< 75%, oylik) | E11/E12 | yangi `student_absence` | ❌ `null` ("—") | B1 `attendance`; B3 metrika | P1 |
| K4 O'rtacha GPA, GPA<2.4 soni | E5 `avg_gpa` | `students.gpa` | ⚠️ `avg_gpa=0` (≈5 ming baholanmagan) past GPA deb sanalmoqda, o'rtacha 2,83 buzilgan | B1: `avg_gpa<=0 → null`; B3: "Baholanmagan: n" alohida; bandlar `app_settings.rating.gpa_bands` | **P0** |
| K5 Tyutor yuklamasi (o'rtacha/median, me'yor, ortiq) | biriktirish | `tutor_students`, `tutors.norm_*` | ⚠️ `null` (biriktirish yo'q) | §1.1; median qo'shish | P0 |
| K6 Xavf guruhida (yuqori/o'rta/kritik) | hosila | `student_risk_scores` | ❌ jadval bo'sh (`risk:score` yo'q) | B3 `risk:score` (signal null → ball qo'shilmaydi) | P1 |
| (eski) "Chetlatilgan" | E7 | `hemis_active=false` | ⚠️ **noto'g'ri** | P0: kartadan olib tashlash yoki E7 asosida "O'quv yilida chetlatilgan" | P0 |
| G Yashash joyi (donut) | E5 `accommodation` | `students.accommodation_code` + `classifiers(h_accommodation)` | ⚠️ hozir `living_status_code` → 100% "Ko'rsatilmagan" | `overview-real.ts`: `livingStatusCode` → `accommodationCode`, klassifikator `h_accommodation` | **P0** |
| G Yashash holati (yashil/sariq/qizil) | T2 `_student_living_status` | `students.living_status_code` | ❌ | `tutor_api`; qamrov belgisi | P1 |
| G Ijtimoiy toifa (bar) | E5 `socialCategory` | `students.social_category_code` + `h_social_category` | ✅ | — | — |
| G GPA oraliqlari | E5 | `students.gpa` | ⚠️ 4 band (spes. 5 band) | B3 bandlar `app_settings` dan | P1 |
| G Jins | E5 | `gender_code` | ✅ | — | — |
| G Kontrakt to'lov darajasi (6 bucket) | E13 | `student_contracts` | ❌ `[]` | B1 `contracts` (probe → mapping); DQ-01 | P1 |
| G Davomat zonalari (fakultetlar) | E10 | `attendance_group_daily` → fakultet | ❌ `[]` | B1 `attendance`; B3 | P1 |
| G To'lov shakli | E5 `paymentForm` | `payment_form_code` + `h_payment_form` | ✅ | — | — |
| G Hududlar (viloyat) | E5 `province` | `province_code` + `h_soato` | ✅ (kod mosligi §9 Q4) | tumanlar top-15 (`district_code`) — B3 | P2 |
| G Fakultetlar bo'yicha | E5 `department` | `faculty_id` → `departments` | ✅ | — | — |
| T Kurslar kesimida grant/kontrakt | E5 level×paymentForm | `level_code`,`payment_form_code` | ✅ | — | — |
| G Grant↔kontrakt dinamikasi (12 oy) | E7 `_payment_form` tarixi | `student_status_events` / snapshots | ❌ | E7 orqali HEMIS tarixidan darhol (snapshot kutmasdan) | P2 |
| T Kurslar o'tishlari (grant→kontrakt, saldo) | E7 (semestrlar orasida `_payment_form` o'zgarishi) | `student_status_events` | ❌ | B1 E7; B3 agregat | P2 |
| G Ijtimoiy faollik 11 yo'nalish; Eng faol talabalar | T4 | `social_applications`, `social_directions` | ❌ | `tutor_api` (qamrov "k/58") | P2 |
| Filtrlar: fakultet, kurs | ERP | `departments(kind=faculty)`, `classifiers(h_course)` | ✅ | — | — |

### 4.3 `/dashboard/risk` | `/dashboard/social` | `/dashboard/rating` | `/dashboard/tutor-kpi`
Hozir: hammasi `EmptyState "Sprint N"` (mock yo'q, real ham yo'q).
| Tab / element | Manba | Bizda | Yetishmasa | P |
|---|---|---|---|---|
| Risk: kartalar (yuqori/o'rta/huquqbuzarlik/ijtimoiy faol emas), jadval (talaba, fakultet, kurs, tyutor, ball, sabablar, `data_completeness`) | hosila: E5 gpa + E8 debt + E11 davomat + E13 kontrakt + E7 status + socialCategory | `student_risk_scores` | B3 `risk:score` job + `GET /api/v1/dashboard/risk`; F2 jadval | P1 |
| Social: qamrov, indeks, arizalar, eng zaif yo'nalish, bullet bar | T4 | `social_applications`, `social_directions` | `tutor_api`; B3 `GET /dashboard/social` | P2 |
| Rating: o'rtacha GPA, a'lo/yaxshi/qoniqarli/past, histogramma, fakultet o'rtachasi | E5 gpa (+E8 yil GPA) | `students.gpa` | B3 `GET /dashboard/rating` — **hozirgi ma'lumot bilan darhol qilsa bo'ladi** | P1 |
| Rating: til sertifikati filtri | E14 | `student_profile_ext.language_cert` | B1 `certificates` | P2 |
| Rating: sport razryadi | ERP (tyutor/Excel kiritadi) | `student_profile_ext.sport_club` | — (HEMIS'da yo'q) | P2 |
| Tutor KPI: kartalar, shkala, reyting jadvali, drawer | ERP KPI dvigateli + `kpi_input_snapshots` | **KPI jadvallari hali yo'q** (`src/db/schema` da kpi.ts yo'q) | B1 KPI sxemasi; B3 `kpi:nightly-recalc`; mock `kpi/mock.ts` 🧪 olib tashlanadi | P1 |

### 4.4 `/monitoring/[tab]` (9 tab) — sahifa **yo'q** (faqat `GET /api/v1/monitoring/:tab`, `monitoring_snapshots` bo'sh, `metrics:build` yo'q)
Umumiy: tyutor qatorlari = `tutors` (58) × fakultet; har katak = `monitoring_snapshots(scope_type=tutor)`; snapshot quruvchi B3 `metrics:build`.
| Tab · ustun | Manba | Bizda (snapshot metrikasi ← jadval) | Yetishmasa | P |
|---|---|---|---|---|
| Talabalar: Jami, O'g'il, Qiz | E5 + biriktirish | `students.*` × `tutor_students` | biriktirish §1.1 | P0 |
| Talabalar: Uyda / TTJ / Ijarada / Boshqa | E5 `accommodation` (+ ERP `student_profile_ext.housing`) | `accommodation_code` → semantik kalit mapping (`app_settings.housing_map`, h_accommodation kodlari) | B1 mapping seed; B3 | P1 |
| Talabalar: Guruhlar soni | biriktirish | `tutor_groups` | §1.1 | P0 |
| Tizimga kirish: ERP oxirgi/oylik/semestr | ERP | `sessions.created_at` × `tutors.user_id` | B3 metrika | P1 |
| Tizimga kirish: HEMIS | T5 `scores.login` (ball) yoki `system-log-list?action=login` (probe — tyutor `_admin` id'si bormi) | `tutor_hemis_usage` | B1 probe; tokensiz → `—` | P2 |
| System Task: jami/bajarilgan/bajarilmagan/% | T3 | `tutor_tasks` | `tutor_api`; tokensiz → `—` + "k/58" | P2 |
| O'zlashtirish: o'zlashtirganlar, %, qarzdorlar, o'rtacha GPA, GPA<2.4 | E8 `debt_subjects`, E5 `avg_gpa`, E9 (tekshiruv) | `student_academic`, `students.gpa` | B1 `student_gpa`; B3 | P1 |
| Davomat: kunlik %, oylik %, past davomatli, 7 kunlik o'zgarish | E10, E11/E12 | `attendance_group_daily`, `student_absence` | B1 `attendance`; DQ-04 | P1 |
| Talaba holati: chetlatilgan, qoldirilgan, akademik ta'til, mobillik | E7 (+E6) | `student_status_events` (kod → `h_student_status`) | B1 `student_meta_log` | P1 |
| Talaba holati: intizomiy chora | HEMIS'da yo'q (decree faqat talaba tokeni) | ERP profilaktika (`kpi_flags`) | ustun ⓘ "Manba: ERP profilaktika qaydlari" | P2 |
| Ijtimoiy himoya: yetim, nogiron, ota-ona qaramog'isiz, harbiy farzandi, reyestr | E5 `socialCategory` (+`povertyLevel`) + ERP `student_profile_ext.orphan_status/disability_*` | `social_category_code` (+ yangi `poverty_level_code`) | kod→ustun mapping (`h_social_category`) seed; B3 | P1 |
| Kontrakt: kontraktdagilar, 0%, bucketlar, % | E13 | `student_contracts` | B1 `contracts` | P1 |
| Home Visit: oylik tashrif, talabaga o'rtacha, qamrov, etilmagan, oxirgi | ERP `visits` (+T2 `source=hemis`) | `visits`, `tutor_students` | biriktirish §1.1; `tutor_api` import | P0/P1 |
| AI xulosa | faqat agregatlar | `ai_summaries` | flag `ai.summary`; ma'lumot yo'q bo'lsa — "Asosiy signallar" ro'yxati (soxta matn yo'q) | P2 |

### 4.5 `/tutors` (P1 spes.) — hozir 🧪 `tutors/__fixtures__/synthetic.ts`
| Element | Manba | Bizda | Hozir | Yetishmasa | P |
|---|---|---|---|---|---|
| Kartalar: jami tyutorlar / fakultetlar | E4 | `tutors` × `employees.department_id` → fakultet | 🧪 | B3 `listTutors` (mavjud `src/server/org/tutors.ts`) → F2 `data.server.ts` | **P0** |
| Kartalar: biriktirilgan talabalar, qizil guruh, o'rtacha yuklama, ortiqcha | biriktirish + risk | `tutor_students`, `student_risk_scores` | 🧪 | §1.1; risk P1 | P0 |
| Ustun F.I.O, avatar, fakultet | E4 | `employees.full_name, image_url`, `tutors.faculty_id` | 🧪 | B3/F2 | P0 |
| Ustun Guruhlar, Talabalar | biriktirish | `tutor_groups`, `tutor_students` | 🧪 | §1.1; 0 → "Biriktirilmagan" | P0 |
| Ustun Risk Q·S·Y | hosila | `student_risk_scores` | 🧪 | `—` gacha "Risk hisoblanmagan" | P1 |
| Ustun Qamrov | ERP `visits` | DQ-09 funksiya | 🧪 | B3 | P0 |
| Ustun KPI | KPI | `kpi_results` | 🧪 | KPI sxemasi | P1 |
| Ustun Oxirgi kirish | ERP | `sessions` × `users` | 🧪 | B3 | P1 |
| HEMIS tokeni | ERP | `hemis_tutor_tokens` | 🧪 | B3 (`hasHemisToken`) | P1 |

### 4.6 `/tutors/[id]` (8 tab) — hozir 🧪
| Tab | Manba | Bizda | Yetishmasa | P |
|---|---|---|---|---|
| Umumiy (profil, fakultet, lavozim, staj) | E4 | `employees.*` (`hired_at` — `year_of_enter`/`contract_date`) | B3 `getTutor` | P0 |
| Talabalar (ro'yxat: F.I.O, guruh, kurs, yashash, ijtimoiy, GPA, davomat, kontrakt %) | E5 + E11 + E13 + biriktirish | `students`, `student_absence`, `student_contracts` | davomat/kontrakt `—` gacha | P0 (ro'yxat) / P1 |
| Guruhlar (nom, mutaxassislik, kurs, soni, manba, sana) | E2 + biriktirish | `groups`, `tutor_groups(source)` | §1.1 + qo'lda biriktirish UI | P0 |
| Tashriflar | ERP + T2 | `visits` | — | P0 |
| Arizalar | T4 | `social_applications` | `tutor_api` | P2 |
| KPI | KPI | `kpi_results` | KPI sxemasi | P1 |
| Monitoring (trend) | snapshots | `monitoring_snapshots` | `metrics:build` | P1 |
| Tarix (admin) | ERP | `audit_log`, `tutor_groups/students` tarixi | B3 | P2 |

### 4.7 `/students/[id]` (talaba pasporti) — hozir 🧪
| Element | Manba | Bizda | Hozir | Yetishmasa | P |
|---|---|---|---|---|---|
| F.I.O, ID, rasm, guruh, fakultet, kurs, ta'lim shakli, to'lov shakli, holat, hudud, tug'ilgan yil | E5 | `students.*` | 🧪 | B3 `getStudent` (mavjud `src/server/students`) → F2 | P0 |
| Turar joy turi | E5 `accommodation` | `accommodation_code` | 🧪 | — | P0 |
| Yashash holati, xonadoshlar, joriy manzil, geo | T2 / `student/view` | `living_status_code`, `roommate_count`, `current_*_enc` | ❌ | `tutor_api`; yo'q → "Tutor API orqali olinadi — ulanmagan" | P2 |
| Telefon, ota-ona telefoni | Tutor API / tyutor kiritadi | `phone_enc`, `parent_phone_enc` (`read_sensitive` + audit) | ❌ | — | P2 |
| GPA, akademik qarz fanlari | E5, E8 | GPA — §4.14 yagona manba; qarz — `student_academic.debt_subjects` oxirgi yopilgan yil | ✅ (B3, I-QW03/05) | E8 | P1 |
| Davomat, kontrakt % | E11, E13 | yangi jadvallar | 🧪 | P1 resurslar | P1 |
| Til sertifikati | E14 | `student_profile_ext.language_cert` | 🧪 | E14 | P2 |
| Excel belgilari (smena, ijara turi, yetim, nogironlik, ish, iqtidor, to'garak) | ERP (tyutor kiritadi) | `student_profile_ext.*` | 🧪 | mavjud `PATCH profile-ext` | P0 (o'qish) |
| Risk sabablari | hosila | `student_risk_scores.reasons` | 🧪 | P1 | P1 |
| Faollik indeksi | T4 | hosila | 🧪 | P2 | P2 |
| Tashriflar tarixi | ERP + T2 | `visits` | 🧪 | — | P0 |

### 4.8 `/visits` (Tyutorlar kesimida / Barcha tashriflar) — hozir 🧪 (`visits/data.server.ts` → synthetic)
| Element | Manba | Bizda | Yetishmasa | P |
|---|---|---|---|---|
| Kesim: Tyutor ID | E4/T5 | `tutors.hemis_tutor_id` (Tutor API id, Q-03) yoki `employees.employee_id_number` | B3 | P0 |
| Kesim: talabalar, tashriflar, etilgan, etilmagan, qamrov zonasi | ERP `visits` + biriktirish | DQ-09 | B3 `GET /visits?view=by-tutor` (mavjud API) → F2 | P0 |
| Barcha: sana, talaba, guruh, tyutor, turi, natija, joylashuv, manba, HEMIS push | ERP | `visits.*` | F2 real API'ga ulash | P0 |
| Etilmaganlar drawer | ERP | `GET /visits/by-tutor/:id/not-visited` (mavjud) | F2 | P0 |

### 4.9 `/me`, `/me/students`, `/me/tasks` (tyutor) — hozir 🧪
| Element | Manba | Bizda | Yetishmasa | P |
|---|---|---|---|---|
| Mening kabinetim: talabalar soni, qamrov, risk, KPI | biriktirish + ERP | `tutor_students`, `visits`, `kpi_results` | §1.1 (tyutor o'z tokeni bilan kirsa — T1 darhol) | P0 |
| Talabalarim | E5 × biriktirish | `students` | B3 `GET /tutors/:id/students` (mavjud) | P0 |
| Vazifalar | T3 | `tutor_tasks` | tokensiz → "HEMIS tyutor kabineti ulanmagan" (soxta ro'yxat yo'q) | P2 |

### 4.10 `/applications` (Arizalar monitoringi) — sahifa yo'q
Kartalar (biriktirilgan/yuborilgan/baholangan/tasdiqlangan), tyutor jadvali → T4 `social_applications` × `tutor_students`; P2.

### 4.11 `/settings/*`
| Sahifa · element | Manba | Bizda | Hozir | Yetishmasa | P |
|---|---|---|---|---|---|
| sync: resurs kartalari (oxirgi run, vaqt, davomiylik, qo'shildi/yangilandi/xato, keyingi reja) | ERP | `sync_runs`, `sync_cursors`, `app_settings.sync.schedule` | 🧪 `MOCK_SYNC` | B3 `GET /api/v1/sync/status`; F3 | **P0** |
| sync: xatolar ro'yxati, konfliktlar | ERP | `sync_errors`, `sync_conflicts` | 🧪 | B3 | P0 |
| sync: HEMIS so'rovlari/daq, oxirgi 429 | ERP | `hemis_request_log`, `hemis_rate_state` | 🧪 `MOCK_HEMIS_REQUESTS` (API mavjud: `/api/v1/settings/hemis-requests`) | F3 ulash | P0 |
| sync: "Hozir sinxronlash" | ERP | `POST /api/v1/sync/run` (mavjud) | — | F3 | P0 |
| sync: ma'lumot to'liqligi (yangi blok) | ERP | §9 so'rovlari (non-null ulushlari, Tutor API qamrovi k/58) | ❌ | B3 `GET /sync/coverage` | P1 |
| integrations | ERP | `integration_secrets` (qiymatsiz), `hemis_tutor_tokens` soni | 🧪 `MOCK_INTEGRATIONS` | B3/F3 | P0 |
| features | ERP | `feature_flags` | 🧪 `MOCK_FLAGS` | B3/F3 | P0 |
| users | ERP | `users`, `user_roles`, `user_identities` | API mavjud | F3 tekshirish | P0 |
| fakultetlar ro'yxatlari (filtrlar) | E1 | `departments` | 🧪 `MOCK_FACULTIES` | `facultyOptions` (mavjud) | P0 |

### 4.12 `/kpi/*`, `/s/[token]` — ERP ichki manba
Hammasi ERP (`kpi_*`, `kpi_input_snapshots`, `surveys`); avtomatik mezonlar (656: 1.1 tashrif qamrovi ← `visits`; 2.1 davomat ← E10/E11;
2.2 o'zlashtirish ← E8; 2.3 ijtimoiy faollik ← T4; 5.2 tizimdan foydalanish ← `sessions` + T5) — **monitoring bilan bitta funksiya** (DQ-09).
KPI jadvallari hali yo'q → sahifalar mock'siz "KPI moduli hali sozlanmagan" holati. 🧪 `kpi/mock.ts`, `/dev/kpi-panel` olib tashlanadi.

### 4.13 `/dev/*`, `/help`, `/notifications`, `/login`, `/pending`, `/maintenance`
`/dev/*` — D-62: prod build'ga kirmaydi; real komponent + real ma'lumot yoki o'chiriladi (`Gallery/Kit2/DrawerDemo`, `/dev/f2`, `/dev/settings/*`).
`/notifications` — 🧪 mock → `notifications` jadvali (yo'q) → bo'sh holat. Qolganlari ma'lumotsiz.

---

### 4.14 Akademik ko'rsatkichlarning YAGONA manbasi (B3, I-QW02/03/05, 2026-12-11)

- **GPA** (barcha sahifalar: dashboard overview/rating, `/students`, `/api/v1/students`, pasport/kartochka, `/me`, `/me/students`,
  `/monitoring/academic`, `/tutors/[id]`): `effectiveGpaSql` (`src/server/monitoring/academic.ts`) — talabaning GPA'li
  eng so'nggi `student_academic` (E8) yili, bo'lmasa `students.gpa` (E5 `avg_gpa`); `<= 0`/null → "hisoblanmagan" (D-65d/D-113).
  Boshqa joyda `students.gpa` ni to'g'ridan-to'g'ri o'rtachalash/sanash TAQIQLANADI.
- **Akademik qarz / o'zlashtirish**: `academicYears().closedYear` — GPA'li qatorlari eng ko'p yilning ≥ 50% bo'lgan eng so'nggi yil
  (joriy ochiq yil siyrak: semestr yopilmagan). Yopilgan yil qatori yo'q → `semester_not_closed` (soxta 0 emas).
- **Davomat soatlari** (E11 faqat qoldirganlarni beradi): ro'yxatda yo'q = 0 faqat talabaning semestri shu yil sinxronlangan bo'lsa; aks holda `not_synced`.
- **Holat hodisalari** (E7) tyutorga: hodisa guruhi (`group_hemis_id` → `tutor_groups`) + `tutor_students` tarixi (u faqat faol talabalarni saqlaydi).

## 5. Mock/sintetik inventari → almashtirish (D-62)
| Fayl | Iste'molchi | Real manba | Egasi |
|---|---|---|---|
| `src/components/tutors/__fixtures__/synthetic.ts` | `tutors/data.server.ts`, `visits/data.server.ts` | `src/server/org/tutors.ts`, `src/server/students`, `src/server/visits` (B3 mavjud) | F2 (B3 DTO) |
| `src/components/settings/mock.ts` | `settings/api.server.ts` | `sync_runs/…`, `feature_flags`, `integration_secrets`, `hemis_request_log`, `departments` | F3 + B3 |
| `src/components/shell/notifications/mock.ts` | `notifications/api.server.ts` | `notifications` (B1 yangi) | F1 + B1/B3 |
| `src/components/kpi/mock.ts` | `kpi/api.server.ts` | KPI jadvallari (B1) + B3 | F3 + B3 |
| `src/db/seed/demo.ts` | `seed/index.ts` | o'chiriladi (faqat `tests/**` fiksturasi) | B1 |
| `src/app/dev/**` | — | D-62 / D-75 | F1/F2/F3 |

---

## 6. Ma'lumot to'g'riligi invariantlari (har sinxrondan keyin, `anomalies`)
1. `count(students where hemis_active and status=11)` = `student-stats.total` (E15) ± 0 → aks holda `sync_total_mismatch` (high).
2. Har `group_by` (gender/payment_form/level/department) bo'yicha lokal = HEMIS (E15).
3. Tyutor: `count(tutor_students)` vs T5 `students_count` → `tutor_link_mismatch`; yuklama > 150 yoki guruhlar > 15 → `tutor_overload` (BRIEF 260/57).
4. Kontrakt: Σbucket = kontraktdagilar (DQ-01) → `sum_mismatch`.
5. Davomat: kunlik vs oylik farqi > 30 p.p. va maxrajlar ≥ 30 → `attendance_gap` (BRIEF 88,5/40,4).
6. Ustun to'liqligi: `accommodation_code`, `social_category_code`, `gpa`, `province_code` non-null ulushi < 50% → `low_completeness` (UI "Qisman").

## 7. "Sinxronlanmagan" sabab kodlari (UI matni F1 `strings.ts`)
`not_synced` (resurs hech qachon ishlamagan) · `no_tutor_links` (biriktirish yo'q) · `tutor_api_not_connected` (tokenli tyutor 0) ·
`partial_tutor_api` (k/n) · `hemis_field_absent` (HEMIS bu maydonni bermaydi, masalan intizomiy chora) · `stale` (> 2× jadval oralig'i) ·
`module_not_configured` (KPI). API: har blokda `{ value: null, reason: "<kod>", asOf }`.

## 8. Ochiq savollar (QUESTIONS.md ga yozildi)
- Q-02a (@Direktor/@B2): OAuth `/oauth/api/user` xodim javobida PINFL kaliti bormi (faqat kalit nomi tekshiriladi)? Bor bo'lsa tyutor PINFL'ini shifrlab saqlashga ruxsat (PII qarori)?
- Q-02b (@Direktor): `contract-list` `_data` maydonlari va `attendance-stat` sana semantikasi uchun B1 dev route orqali 1 sahifalik probe (faqat kalit nomlari loglanadi) — ruxsat.
- GPA shkalasi: taqsimot 5 ballikka mos (≥3,5 — 10812); `max(gpa)` §9 so'rovi bilan yakuniy tasdiq (B1).
- `province_code` ↔ `h_soato`: mos (overview nomlari chiqdi, 111 ta kodsiz).

## 9. Tekshiruv so'rovlari (B1, sinxron tugagach; dev route `?overview=1` / yangi `?coverage=1`)
```
select count(*), count(accommodation_code), count(living_status_code), count(social_category_code),
       count(gpa), max(gpa), count(province_code), count(geo_lat), count(roommate_count)
from students where hemis_active;                                  -- living/geo/roommate = 0 kutiladi
select student_status_code, count(*) from students group by 1;     -- faqat '11' kutiladi
select count(*) from tutor_students where valid_to is null;        -- 0 kutiladi (no_tutor_pin)
select count(*) from students s left join classifiers c on c.classifier='h_soato' and c.code=s.province_code where c.code is null;
```

---

## 10. Ijro rejasi

### B1 — sinxron resurslari (egasi B1; har biri `forEachPage` + limitator + `sync_runs`, inkremental kursor, testlar `tests/unit/sync/*`)
0. **P0** `students.ts` `gpa()`: `avg_gpa <= 0` → `null` (baholanmagan), test bilan.
1. **P0** `students` kengaytirish: (a) `living_status_code/geo/roommate` ni `student-list` dan yozishni to'xtatish (null bilan ustidan yozmaslik — T2 yozadi);
   (b) yangi ustunlar `poverty_level_code`, `terrain_code`; (c) `status` rejimi: `_student_status=-1&updated_at_from` (E6) — `student_status_code` real.
2. **P0** `student_meta_log` (E7) → `student_status_events(student_id, education_year, semester, level, group_hemis_id, payment_form, status, reason, at)`; inkremental `created_at_from`.
3. **P0** `tutor_links`: T1 manbasi (`hemis_tutor_api`) + qo'lda biriktirish oqimi; Q-02a javobiga qarab PINFL yo'li; T5 checksum.
4. **P1** `student_gpa` (E8) → `student_academic(student_id, education_year, gpa, debt_subjects, subjects)`; `academic_stats` (E9) → snapshot.
5. **P1** `attendance` (E10 + E11 + E12) → `attendance_group_daily`, `student_absence`; avval 1 sahifalik probe (Q-02b).
6. **P1** `contracts` (E13) → `student_contracts(student_id, education_year, contract_type, amount, paid, debt)`; probe → mapping.
7. **P1** `tutor_api` (T1–T5) — `hemis_tutor_tokens` bo'yicha, tyutorga 1 rps, tun oynasi; `tutor_tasks`, `social_directions`, `tutor_hemis_usage` jadvallari; `visits(source=hemis)` upsert `hemis_visit_id`.
8. **P1** `validate` (E15) — invariantlar §6 → `anomalies`.
9. **P2** `certificates` (E14), `shift_stats` (E16).
10. Seed: `app_settings.housing_map` (h_accommodation kodi → uy/TTJ/ijara/boshqa), `social_map` (h_social_category → yetim/nogiron/…), `metric_defs.sort_order`.
11. `src/db/seed/demo.ts` olib tashlash; `notifications` va KPI jadvallari (ARCH §6).

### B3 — servis/API (egasi B3)
1. **P0** `overview-real.ts`: yashash joyi → `accommodation_code`/`h_accommodation`; `inactive` → `status.expelled_year` (E7) yoki olib tashlash;
   yuklama/qamrov maxraji 0 → `{value:null, reason:"no_tutor_links"}`; GPA bandlari `app_settings`.
2. **P0** `GET /api/v1/sync/status` (runs, cursors, errors, conflicts, req/min, 429, keyingi reja) + `meta.asOf/sources/reasons` har dashboard API'da.
3. **P0** F2 uchun real DTO'lar: `listTutors/getTutor/getTutorStudents/getTutorGroups/getStudent/listVisits/visitsByTutor` (mavjud servislar) — `TutorRow` qo'shimchalari (risk, coverage, lastLoginAt, hasHemisToken) real so'rovlar bilan; yo'q bo'lsa `null` + reason.
4. **P1** `metrics:build` (kunlik): 9 monitoring tab metrikalari `monitoring_snapshots` (tutor/faculty/university), DQ-09 `coverage()`, DQ-04 `attendancePct()`, DQ-01 `contractBuckets()` — KPI bilan umumiy funksiyalar.
5. **P1** `risk:score` (signal null → ball yo'q, `reasons` "ma'lumot yo'q"), `GET /dashboard/{risk,rating}`; `GET /sync/coverage` (§9).
6. **P2** `GET /dashboard/social`, `/applications`, `/tutors/:id/tasks`, AI xulosa (faqat agregat).

### F1 — qobiq (egasi F1)
1. **P0** topbar "Oxirgi sinxron" indikatori (`/sync/status`), `DataFreshness` + "Sinxronlanmagan: <sabab>" umumiy komponenti (§7 kodlar), `strings.ts` matnlari.
2. **P1** bildirishnomalar mock'ini olib tashlash → real API / bo'sh holat; `/dev/ui` real komponentlar yoki o'chirish.

### F2 — dashboard, tyutorlar, talabalar, tashriflar, monitoring (egasi F2)
1. **P0** `tutors/data.server.ts`, `visits/data.server.ts` → B3 API (synthetic import yo'q); `__fixtures__/synthetic.ts` → `tests/**` ga ko'chirish.
2. **P0** Overview: "Yashash joyi" (accommodation), "Chetlatilgan" kartasini spes. bo'yicha "Xavf guruhida"ga almashtirish (null → "Risk hisoblanmagan"), yuklama/qamrov "Biriktirish yo'q" holati, kontrakt/davomat "Sinxronlanmagan".
3. **P1** `/monitoring/[tab]` sahifasi (9 tab) `GET /api/v1/monitoring/:tab` ustida, qamrov `k/n`, `—` qatorlari oxirida; Risk va Rating tablari.
4. **P2** Social tab, `/applications`, talaba pasportidagi Tutor API bloklari.

### F3 — sozlamalar, KPI (egasi F3)
1. **P0** `/settings/sync` real (`sync_runs`, `sync_errors`, `sync_conflicts`, `hemis_request_log`, "Hozir sinxronlash"), `integrations`, `features` — `settings/mock.ts` olib tashlanadi; "Ma'lumot to'liqligi" bloki (P1).
2. **P1** KPI sahifalari: `kpi/mock.ts` olib tashlanadi → KPI jadvallari tayyor bo'lguncha "KPI moduli hali sozlanmagan"; `/dev/kpi-panel`, `/dev/settings/*` — D-62.
3. **P1** Tyutor–guruh qo'lda biriktirish UI (`/tutors/[id]?tab=groups`, admin; `tutor_groups source=manual`, audit) — §1.1 zaxira yo'li.
