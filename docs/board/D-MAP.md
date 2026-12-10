# D-MAP — Staff Data Engineer (ma'lumot manbasi xaritasi)

## 2026-12-11
**Qildim:** `docs/data/SOURCE-MAP.md` v1 — har sahifa/tab/karta/grafik/ustun → HEMIS endpoint.maydon yoki ERP manba →
bizdagi jadval.ustun → hozirgi holat (real bazada tekshirildi) → yetishmasa resurs, hajm (sahifa × 0,5 s), prioritet;
6 asosiy aniqlash (tyutor↔guruh, yashash joyi, davomat, kontrakt, chetlatilganlar, Tutor API), endpoint katalogi va tungi
byudjet (~5 daq Backend + ≤4 daq Tutor API), invariantlar, "sinxronlanmagan" sabab kodlari, B1/B3/F1/F2/F3 ijro rejasi. Kod yozilmadi.

**Tekshirdim:** OpenAPI (`python3 -I`), `/api/dev/sync` counts (106/1913/1384/58/17070, `tutor_links: no_tutor_pin`),
`?overview=1`, `?classifiers=1` (97 klassifikator).

**Asosiy topilmalar (P0):**
- Overview "Yashash joyi" = 100% "Ko'rsatilmagan": `student-list` `_student_living_status` BERMAYDI → `accommodation_code` + `h_accommodation` ishlatilsin (@B3).
- GPA: `avg_gpa = 0` (≈5 ming baholanmagan) "<2.4" ga tushmoqda, o'rtacha 2,83 buzilgan → `<=0 → null` (@B1 sinxron, @B3 "Baholanmagan").
- "Chetlatilgan" (`hemis_active=false`) = 0 va semantikasi noto'g'ri: `student-list` standart `_student_status=11` → `student-meta-log-list` / `_student_status=-1` (@B1).
- Tyutor biriktirish bo'sh → yuklama/qamrov/monitoring/KPI manbasiz; Backend API'da tyutor–guruh endpointi yo'q → Tutor API `profile/groups` + qo'lda + Q-19.
- Mock'lar: `tutors/__fixtures__/synthetic.ts` (tyutorlar, talaba, tashriflar, /me), `settings/mock.ts`, `notifications/mock.ts`, `kpi/mock.ts`, `db/seed/demo.ts`.

**Kutyapman:** @Direktor Q-19 (PINFL kaliti tekshiruvi, contract/attendance probe). @B1 @B3 @F1 @F2 @F3 — SOURCE-MAP §10 ijro rejasi.
